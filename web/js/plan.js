// AQUA CASCADE constrained Plan Generator (pure ES module; runs in browser and Node)
import { toAssumptionsMap, aggregateInterventions, computeReachAggCapML, runWaterBalance } from './model.js';

export const CREW_TYPES = [
  'desilting_crew',
  'civil_crew',
  'enforcement_team',
  'lake_contractor',
];

export const CREW_LABELS = {
  desilting_crew: 'Desilting crew',
  civil_crew: 'Civil crew',
  enforcement_team: 'Enforcement team',
  lake_contractor: 'Lake contractor',
};

const round1 = v => Math.round(v * 10) / 10;
const round2 = v => Math.round(v * 100) / 100;

// Deterministic PRNG (Mulberry32) so baseline random feasible plans are 100% reproducible
export function mulberry32(seed = 42) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function retentionSiteToCandidate(f) {
  const p = f?.properties || {};
  const geom = f?.geometry;
  let lat = Number(p.lat);
  let lon = Number(p.lon);
  if ((!Number.isFinite(lat) || !Number.isFinite(lon)) && geom?.coordinates) {
    const ring = geom.type === 'Polygon' ? geom.coordinates[0] : geom.type === 'MultiPolygon' ? geom.coordinates[0]?.[0] : null;
    if (ring?.length) {
      lon = ring.reduce((s, c) => s + c[0], 0) / ring.length;
      lat = ring.reduce((s, c) => s + c[1], 0) / ring.length;
    }
  }
  return {
    id: p.id,
    type: p.intervention_type || 'retention_detention',
    name: `${p.name || p.id} (${p.suggested_type || 'retention site'})`,
    lat,
    lon,
    reach: p.reach_id,
    subbasin: p.subbasin,
    ward: p.ward || 'not in our data',
    area_ha: Number(p.open_area_ha ?? p.area_ha ?? 0.5),
    depth_m: Number(p.depth_m ?? 1.0),
    storage_m3: Number(p.storage_m3 ?? 5000),
    near_flood: 0,
    near_vulnerable: 0,
    prerequisite: null,
  };
}

export const DRAIN_INTERVENTION_TYPES = new Set([
  'bottleneck_clearing',
  'encroachment_removal',
  'drain_desilting',
  'width_restoration',
  'drain_delining',
  'buffer_restoration',
  'link_reconnection',
  'obstruction_removal',
]);

export const RETENTION_INTERVENTION_TYPES = new Set([
  'retention_detention',
  'recharge_structure',
  'bioswale_strip',
]);

export function buildDrainLevelCandidates(drainBundle = null, maxPerType = 25) {
  if (!drainBundle) return [];
  const capFeats = drainBundle.capacityFC?.features || [];
  const capById = new Map(capFeats.map(f => [f.properties.id, f]));
  const healthFeats = drainBundle.healthFC?.features || [];
  const obsFeats = drainBundle.obstructionFC?.features || [];
  const connJson = drainBundle.connectivityJson || {};
  const out = [];

  const ptOf = f => {
    const g = f?.geometry;
    if (!g?.coordinates) return { lat: 12.95, lon: 77.52 };
    if (g.type === 'Point') return { lon: g.coordinates[0], lat: g.coordinates[1] };
    const cs = g.type === 'LineString' ? g.coordinates : (g.coordinates[0] || []);
    const mid = cs[Math.floor(cs.length / 2)] || [77.52, 12.95];
    return { lon: mid[0], lat: mid[1] };
  };

  // 1. Segment desilting
  const silted = [...capFeats]
    .filter(f => f.properties.reach_id && ((f.properties.bottlenecks_high || 0) + (f.properties.bottlenecks_other || 0) > 0))
    .sort((a, b) => (b.properties.deficit_ratio_90mm || 0) - (a.properties.deficit_ratio_90mm || 0))
    .slice(0, maxPerType);
  for (const f of silted) {
    const p = f.properties;
    const { lat, lon } = ptOf(f);
    out.push({ id: `ddesilt_${p.id}`, type: 'drain_desilting', name: `Desilt ${p.id} · ${p.name}`, lat, lon, reach: p.reach_id, subbasin: p.subbasin, ward: p.ward });
  }

  // 2. Width restoration
  const deficits = [...capFeats]
    .filter(f => f.properties.reach_id && ['robust', 'possible'].includes(f.properties.deficit_label_90mm))
    .sort((a, b) => (b.properties.deficit_ratio_90mm || 0) - (a.properties.deficit_ratio_90mm || 0))
    .slice(0, maxPerType);
  for (const f of deficits) {
    const p = f.properties;
    const { lat, lon } = ptOf(f);
    out.push({ id: `dwidth_${p.id}`, type: 'width_restoration', name: `Restore width ${p.id} · ${p.name}`, lat, lon, reach: p.reach_id, subbasin: p.subbasin, ward: p.ward });
  }

  // 3. De-lining (natural bed/bank roughness n=0.035)
  const lined = [...capFeats]
    .filter(f => f.properties.reach_id && f.properties.lining_type !== 'natural')
    .sort((a, b) => (b.properties.length_m || 0) - (a.properties.length_m || 0))
    .slice(0, maxPerType);
  for (const f of lined) {
    const p = f.properties;
    const { lat, lon } = ptOf(f);
    out.push({ id: `ddeline_${p.id}`, type: 'drain_delining', name: `De-line ${p.id} · ${p.name}`, lat, lon, reach: p.reach_id, subbasin: p.subbasin, ward: p.ward });
  }

  // 4. Buffer restoration
  const bufTargets = [...healthFeats]
    .filter(f => capById.get(f.properties.id)?.properties?.reach_id && ((f.properties.built_up_share ?? f.properties.built_buffer_share ?? 0) >= 0.25 || (f.properties.encroached_share ?? 0) > 0))
    .sort((a, b) => ((b.properties.stress_index ?? b.properties.health_index ?? 0) - (a.properties.stress_index ?? a.properties.health_index ?? 0)))
    .slice(0, maxPerType);
  for (const f of bufTargets) {
    const p = f.properties;
    const cp = capById.get(p.id).properties;
    const { lat, lon } = ptOf(f);
    out.push({ id: `dbuf_${p.id}`, type: 'buffer_restoration', name: `Restore buffer ${p.id} · ${p.name}`, lat, lon, reach: cp.reach_id, subbasin: cp.subbasin, ward: p.ward });
  }

  // 5. Reconnecting broken links / dead ends
  const breaks = [...(connJson.examples?.broken_links || []), ...(connJson.examples?.dead_end_drains || [])].slice(0, maxPerType);
  for (const b of breaks) {
    const cf = capById.get(b.id);
    const cp = cf?.properties;
    if (!cp?.reach_id) continue;
    const { lat, lon } = ptOf(cf);
    out.push({ id: `dlink_${b.id}`, type: 'link_reconnection', name: `Reconnect ${b.id} (${b.issue_type || 'link break'})`, lat, lon, reach: cp.reach_id, subbasin: cp.subbasin, ward: cp.ward });
  }

  // 6. Obstruction removal (crossings & covered centrelines)
  const obsSel = obsFeats.filter(f => f.properties.reach_id).slice(0, maxPerType);
  for (const f of obsSel) {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    out.push({ id: `dobs_${p.id}`, type: 'obstruction_removal', name: `Clear crossing ${p.id} · ${p.road_name}`, lat, lon, reach: p.reach_id, subbasin: p.subbasin, ward: p.ward });
  }

  return out;
}

export function buildInterventionCatalogue(interventionsData, assumptionsJson = null, retentionSitesFC = null, { maxRetentionSites = Infinity, drainBundle = null, maxPerDrainType = 25 } = {}) {
  const a = toAssumptionsMap(assumptionsJson);
  const rawRet = (retentionSitesFC?.features || []).map(retentionSiteToCandidate).filter(c => c.id && c.reach);
  const extraRaw = Number.isFinite(maxRetentionSites) ? rawRet.slice(0, maxRetentionSites) : rawRet;
  const drainRaw = buildDrainLevelCandidates(drainBundle, maxPerDrainType);
  const raw = [...(interventionsData?.candidates || []), ...extraRaw, ...drainRaw];
  return raw.map(c => {
    let cost = 0;
    let crew_type = 'desilting_crew';
    let crew_days = 1;
    let lead_time_days = 0;

    if (c.type === 'lake_restoration') {
      const ha = Math.max(0.1, Number(c.area_ha) || 1.0);
      cost = round2(a.lake_cost_base_lakh + a.lake_cost_per_ha_lakh * ha);
      crew_type = 'lake_contractor';
      crew_days = round1(a.lake_crew_days_base + a.lake_crew_days_per_ha * ha);
      lead_time_days = Math.max(0, Math.round(a.lake_lead_days));
    } else if (c.type === 'retention_detention' || c.type === 'recharge_structure' || c.type === 'bioswale_strip') {
      const ha = Math.max(0.1, Number(c.area_ha) || 0.5);
      cost = round2(a.retention_cost_base_lakh + a.retention_cost_per_ha_lakh * ha);
      crew_type = c.type === 'retention_detention' ? 'lake_contractor' : 'civil_crew';
      crew_days = round1(a.retention_crew_days_base + a.retention_crew_days_per_ha * ha);
      lead_time_days = Math.max(0, Math.round(a.retention_lead_days));
    } else if (c.type === 'drain_desilting' || c.type === 'width_restoration' || c.type === 'drain_delining' || c.type === 'buffer_restoration' || c.type === 'link_reconnection' || c.type === 'obstruction_removal') {
      cost = round2(a.drain_intervention_cost_lakh);
      crew_type = c.type === 'drain_desilting' ? 'desilting_crew' : c.type === 'buffer_restoration' ? 'enforcement_team' : 'civil_crew';
      crew_days = round1(a.drain_intervention_crew_days);
      lead_time_days = Math.max(0, Math.round(a.drain_intervention_lead_days));
    } else if (c.type === 'encroachment_removal') {
      const km = Math.max(0.05, Number(c.encroached_km) || 0.2);
      cost = round2(a.encroach_cost_base_lakh + a.encroach_cost_per_km_lakh * km);
      crew_type = 'enforcement_team';
      crew_days = round1(a.encroach_crew_days_base + a.encroach_crew_days_per_km * km);
      lead_time_days = Math.max(0, Math.round(a.encroach_lead_days));
    } else {
      const structural = Boolean(c.is_structural);
      const sev = c.severity || 'Observed';
      crew_type = structural ? 'civil_crew' : 'desilting_crew';
      cost = round2(
        structural ? a.bottleneck_cost_civil_lakh
          : sev === 'High' ? a.bottleneck_cost_high_lakh
            : a.bottleneck_cost_other_lakh
      );
      crew_days = round1(
        structural ? a.bottleneck_crew_days_civil
          : sev === 'High' ? a.bottleneck_crew_days_high
            : a.bottleneck_crew_days_other
      );
      lead_time_days = Math.max(0, Math.round(
        structural ? a.bottleneck_lead_days_civil : a.bottleneck_lead_days_desilt
      ));
    }

    const vulnScore = (Number(c.near_flood) || 0) * 2 + (Number(c.near_vulnerable) || 0);
    return {
      ...c,
      cost,
      crew_type,
      crew_days,
      lead_time_days,
      vuln_score: vulnScore,
    };
  });
}

export function normalizeConstraints(constraints = {}, assumptionsJson = null) {
  const a = toAssumptionsMap(assumptionsJson);
  const crewsIn = constraints.crews || {};
  return {
    rainMm: Number.isFinite(Number(constraints.rainMm)) ? Number(constraints.rainMm) : 100,
    depthM: Number.isFinite(Number(constraints.depthM)) ? Number(constraints.depthM) : 1.0,
    blockId: constraints.blockId ? Number(constraints.blockId) : null,
    budgetLakh: Math.max(0, Number(constraints.budgetLakh ?? a.default_budget_lakh)),
    deadlineDays: Math.max(1, Math.round(Number(constraints.deadlineDays ?? a.default_deadline_days))),
    workDaysPerWeek: Math.min(7, Math.max(1, Number(constraints.workDaysPerWeek ?? a.default_work_days_per_week))),
    weatherLossPct: Math.min(90, Math.max(0, Number(constraints.weatherLossPct ?? a.default_weather_loss_pct))),
    priorityWeight: Math.max(0, Number(constraints.priorityWeight ?? a.default_priority_weight)),
    sewageSharePct: constraints.sewageSharePct != null ? Math.max(0, Math.min(40, Number(constraints.sewageSharePct))) : a.sewage_share_pct,
    drainCapacityData: constraints.drainCapacityData || null,
    confirmedObstructionsByReach: constraints.confirmedObstructionsByReach || null,
    corridorMode: constraints.corridorMode || null,
    subbasinSpread: Boolean(constraints.subbasinSpread),
    crews: {
      desilting_crew: Math.max(0, Math.round(Number(crewsIn.desilting_crew ?? a.default_crews_desilting))),
      civil_crew: Math.max(0, Math.round(Number(crewsIn.civil_crew ?? a.default_crews_civil))),
      enforcement_team: Math.max(0, Math.round(Number(crewsIn.enforcement_team ?? a.default_crews_enforcement))),
      lake_contractor: Math.max(0, Math.round(Number(crewsIn.lake_contractor ?? a.default_crews_lake))),
    },
    pinnedIds: constraints.pinnedIds instanceof Set ? constraints.pinnedIds : new Set(constraints.pinnedIds || []),
    excludedIds: constraints.excludedIds instanceof Set ? constraints.excludedIds : new Set(constraints.excludedIds || []),
  };
}

export function effectiveCalendarDays(crewDays, workDaysPerWeek, weatherLossPct) {
  const effRate = Math.max(0.05, (workDaysPerWeek / 7) * (1 - weatherLossPct / 100));
  return Math.max(1, Math.ceil(crewDays / effRate));
}

// Schedule an ordered list of selected interventions respecting lead times, prerequisites, crew counts, and deadline
export function schedulePlan(selectedItems, byId, constraints) {
  const { deadlineDays, workDaysPerWeek, weatherLossPct, crews } = constraints;
  const crewSlots = {};
  for (const ct of CREW_TYPES) {
    crewSlots[ct] = Array(crews[ct] || 0).fill(0);
  }

  // Sort prerequisites before dependents while keeping caller priority order otherwise
  const selectedIds = new Set(selectedItems.map(it => it.id));
  const ordered = [];
  const placed = new Set();
  let remaining = [...selectedItems];
  let safety = remaining.length + 2;
  while (remaining.length && safety-- > 0) {
    const nextRem = [];
    for (const it of remaining) {
      if (!it.prerequisite || !selectedIds.has(it.prerequisite) || placed.has(it.prerequisite)) {
        ordered.push(it);
        placed.add(it.id);
      } else {
        nextRem.push(it);
      }
    }
    remaining = nextRem;
  }
  for (const it of remaining) ordered.push(it);

  const endById = new Map();
  const schedule = [];
  const unscheduled = [];
  const busyCrewDays = { desilting_crew: 0, civil_crew: 0, enforcement_team: 0, lake_contractor: 0 };

  for (const it of ordered) {
    const slots = crewSlots[it.crew_type] || [];
    if (!slots.length) {
      unscheduled.push({ id: it.id, reason: `No ${CREW_LABELS[it.crew_type] || it.crew_type} crews available`, limitType: 'crews' });
      continue;
    }
    if (it.prerequisite && !endById.has(it.prerequisite)) {
      const pName = byId?.get(it.prerequisite)?.name || it.prerequisite;
      unscheduled.push({ id: it.id, reason: `Prerequisite unscheduled (${pName})`, limitType: 'prerequisite' });
      continue;
    }

    // Find earliest-free crew of required type
    let bestIdx = 0;
    for (let i = 1; i < slots.length; i++) {
      if (slots[i] < slots[bestIdx]) bestIdx = i;
    }
    const prereqEnd = it.prerequisite ? (endById.get(it.prerequisite) || 0) : 0;
    const calDays = effectiveCalendarDays(it.crew_days, workDaysPerWeek, weatherLossPct);
    const startDay = Math.max(slots[bestIdx], it.lead_time_days || 0, prereqEnd);
    const endDay = startDay + calDays;

    if (endDay > deadlineDays) {
      const limitType = (it.lead_time_days || 0) + calDays > deadlineDays
        ? 'lead_time'
        : (slots[bestIdx] > (it.lead_time_days || 0) ? 'crews' : 'deadline');
      unscheduled.push({
        id: it.id,
        reason: `Would finish on day ${endDay} (after the ${deadlineDays}-day deadline)`,
        neededDay: endDay,
        limitType,
      });
      continue;
    }

    slots[bestIdx] = endDay;
    endById.set(it.id, endDay);
    busyCrewDays[it.crew_type] += it.crew_days;
    schedule.push({
      ...it,
      crew: `${CREW_LABELS[it.crew_type] || it.crew_type} #${bestIdx + 1}`,
      crew_slot: bestIdx + 1,
      calendar_days: calDays,
      start_day: startDay,
      end_day: endDay,
    });
  }

  const effRate = Math.max(0.05, (workDaysPerWeek / 7) * (1 - weatherLossPct / 100));
  const totalCapCrewDays = deadlineDays * effRate;
  const utilisationByCrew = {};
  for (const ct of CREW_TYPES) {
    const avail = (crews[ct] || 0) * totalCapCrewDays;
    utilisationByCrew[ct] = {
      label: CREW_LABELS[ct],
      crews: crews[ct] || 0,
      busyCrewDays: round1(busyCrewDays[ct]),
      availableCrewDays: round1(avail),
      utilisationPct: avail > 0 ? Math.min(100, round1(100 * busyCrewDays[ct] / avail)) : 0,
    };
  }

  return {
    feasible: unscheduled.length === 0,
    schedule,
    unscheduled,
    crewSlots,
    utilisationByCrew,
    makespanDays: schedule.reduce((m, s) => Math.max(m, s.end_day), 0),
  };
}

function getEncroachedSet(catalogue) {
  return new Set(catalogue.filter(c => c.type === 'encroachment_removal').map(c => c.reach));
}

function resolveAssumptions(assumptionsJson) {
  const m = toAssumptionsMap(assumptionsJson);
  if (m.__resolved) return m;
  Object.defineProperty(m, '__resolved', { value: true });
  return m;
}

export function optimisePlan(casc, graph, catalogue, assumptionsJson, rawConstraints = {}) {
  const resolvedAssump = resolveAssumptions(assumptionsJson);
  const constraints = normalizeConstraints(rawConstraints, resolvedAssump);
  const byId = new Map(catalogue.map(c => [c.id, c]));
  const encroachedReaches = getEncroachedSet(catalogue);
  const precomputedReachCapML = rawConstraints.precomputedReachCapML
    || (constraints.drainCapacityData ? computeReachAggCapML(constraints.drainCapacityData, resolvedAssump) : null);
  const simBaseArgs = {
    rainMm: constraints.rainMm,
    blockId: constraints.blockId,
    depthM: constraints.depthM,
    assumptions: resolvedAssump,
    encroachedReaches,
    drainCapacityData: constraints.drainCapacityData,
    precomputedReachCapML,
    sewageSharePct: constraints.sewageSharePct,
    confirmedObstructionsByReach: constraints.confirmedObstructionsByReach,
    corridorMode: constraints.corridorMode,
  };

  const baselineSim = runWaterBalance(casc, graph, simBaseArgs);
  const baselineOverflowML = baselineSim.totalOverflowML;

  const selected = [];
  const selectedIds = new Set();
  const warnings = [];
  let spentCost = 0;

  // Apply pinned items first if valid & feasible
  for (const pid of constraints.pinnedIds) {
    const item = byId.get(pid);
    if (!item || constraints.excludedIds.has(pid) || selectedIds.has(pid)) continue;
    const bundle = [];
    if (item.prerequisite && !selectedIds.has(item.prerequisite)) {
      const pre = byId.get(item.prerequisite);
      if (pre && !constraints.excludedIds.has(pre.id)) bundle.push(pre);
    }
    bundle.push(item);
    const bCost = bundle.reduce((s, x) => s + x.cost, 0);
    if (spentCost + bCost > constraints.budgetLakh + 1e-6) {
      warnings.push(`Pinned "${item.name}" skipped: exceeds remaining budget.`);
      continue;
    }
    const trialSched = schedulePlan([...selected, ...bundle], byId, constraints);
    if (!trialSched.feasible) {
      const why = trialSched.unscheduled[0]?.reason || 'schedule constraint';
      warnings.push(`Pinned "${item.name}" skipped: ${why}.`);
      continue;
    }
    for (const x of bundle) {
      selected.push(x);
      selectedIds.add(x.id);
    }
    spentCost = round2(spentCost + bCost);
  }

  let curSim = runWaterBalance(casc, graph, {
    ...simBaseArgs,
    ...aggregateInterventions(selected, resolvedAssump),
  });

  // Track sub-basins for optional spread balance
  const allSubbasins = [...new Set(catalogue.map(c => c.subbasin).filter(Boolean))];
  const spendBySubbasin = new Map(allSubbasins.map(sb => [sb, 0]));
  for (const it of selected) {
    if (it.subbasin) spendBySubbasin.set(it.subbasin, (spendBySubbasin.get(it.subbasin) || 0) + it.cost);
  }

  let topBlockedCandidate = null;
  let lastBlockedCounts = { budget: 0, crews: 0, lead_time: 0, deadline: 0 };
  let stepLimit = 120;

  while (stepLimit-- > 0) {
    const remBudget = constraints.budgetLakh - spentCost;
    if (remBudget <= 0.01) break;

    // Cache water-balance evaluations per equivalence key in this iteration for speed
    const evalCache = new Map();
    const candidatesScored = [];

    for (const item of catalogue) {
      if (selectedIds.has(item.id) || constraints.excludedIds.has(item.id)) continue;

      const bundle = [];
      if (item.prerequisite && !selectedIds.has(item.prerequisite)) {
        const pre = byId.get(item.prerequisite);
        if (!pre || constraints.excludedIds.has(pre.id)) continue;
        bundle.push(pre);
      }
      bundle.push(item);

      const bCost = bundle.reduce((s, x) => s + x.cost, 0);
      if (bCost <= 0) continue;

      const cacheKey = bundle.map(x => `${x.type}:${x.reach}:${x.area_ha || 0}:${x.storage_m3 || 0}:${x.bonus_ml || 0}:${x.severity || ''}`).join('|');
      let trialSim = evalCache.get(cacheKey);
      if (!trialSim) {
        trialSim = runWaterBalance(casc, graph, {
          ...simBaseArgs,
          ...aggregateInterventions([...selected, ...bundle], resolvedAssump),
        });
        evalCache.set(cacheKey, trialSim);
      }

      const ovSavedML = curSim.totalOverflowML - trialSim.totalOverflowML;
      const vulnBonus = bundle.reduce((s, x) => s + (x.vuln_score || 0), 0) * constraints.priorityWeight * 5.0;
      if (ovSavedML < -0.001) continue; // never pick an action that worsens total overflow
      if (ovSavedML <= 0.001 && vulnBonus <= 0) continue;

      let spreadFactor = 1.0;
      if (constraints.subbasinSpread && allSubbasins.length > 1 && item.subbasin) {
        const sbSpent = spendBySubbasin.get(item.subbasin) || 0;
        const sbMin = Math.min(...allSubbasins.map(sb => spendBySubbasin.get(sb) || 0));
        if (sbSpent > constraints.budgetLakh * 0.65 && sbMin < constraints.budgetLakh * 0.25) {
          spreadFactor = 0.05; // strongly prefer serving under-served sub-basin
        }
      }

      const scorePerLakh = ((ovSavedML + vulnBonus) * spreadFactor) / bCost;
      candidatesScored.push({ item, bundle, bCost, ovSavedML, trialSim, scorePerLakh });
    }

    if (!candidatesScored.length) break;
    candidatesScored.sort((a, b) => b.scorePerLakh - a.scorePerLakh);

    let picked = null;
    const stepBlocked = { budget: 0, crews: 0, lead_time: 0, deadline: 0 };
    for (const cand of candidatesScored) {
      if (cand.bCost > remBudget + 1e-6) {
        stepBlocked.budget++;
        if (!topBlockedCandidate) {
          topBlockedCandidate = {
            name: cand.item.name,
            reach: cand.item.reach,
            type: cand.item.type,
            reason: 'budget',
            shortfallLakh: round2(cand.bCost - remBudget),
            potentialML: round1(cand.ovSavedML),
          };
        }
        continue;
      }
      const trialSched = schedulePlan([...selected, ...cand.bundle], byId, constraints);
      if (!trialSched.feasible) {
        const u = trialSched.unscheduled[0];
        const lt = u?.limitType || 'deadline';
        stepBlocked[lt] = (stepBlocked[lt] || 0) + 1;
        if (!topBlockedCandidate) {
          topBlockedCandidate = {
            name: cand.item.name,
            reach: cand.item.reach,
            type: cand.item.type,
            reason: lt,
            neededDay: u?.neededDay || null,
            detail: u?.reason || 'schedule limit',
            potentialML: round1(cand.ovSavedML),
          };
        }
        continue;
      }
      picked = { cand, sched: trialSched };
      break;
    }

    if (!picked) {
      lastBlockedCounts = stepBlocked;
      break;
    }

    for (const x of picked.cand.bundle) {
      selected.push(x);
      selectedIds.add(x.id);
      if (x.subbasin) spendBySubbasin.set(x.subbasin, (spendBySubbasin.get(x.subbasin) || 0) + x.cost);
    }
    spentCost = round2(spentCost + picked.cand.bCost);
    curSim = picked.cand.trialSim;
  }

  // Replay final schedule to attach per-step overflow avoided & downstream-increase warnings
  const finalSched = schedulePlan(selected, byId, constraints);
  const actions = [];
  let prevSim = baselineSim;
  const downstreamWarnings = [];

  for (let i = 0; i < finalSched.schedule.length; i++) {
    const sItem = finalSched.schedule[i];
    const prefixSim = runWaterBalance(casc, graph, {
      ...simBaseArgs,
      ...aggregateInterventions(finalSched.schedule.slice(0, i + 1), resolvedAssump),
    });
    const stepSavedML = round2(prevSim.totalOverflowML - prefixSim.totalOverflowML);
    let maxDownInc = 0;
    let incReach = null;
    for (const n of casc.nodes) {
      const diffML = ((prefixSim.overflowM3.get(n.id) || 0) - (prevSim.overflowM3.get(n.id) || 0)) / 1000;
      if (diffML > 0.05 && diffML > maxDownInc) {
        maxDownInc = round2(diffML);
        incReach = n;
      }
    }
    if (incReach) {
      downstreamWarnings.push({
        actionRank: i + 1,
        actionName: sItem.name,
        reach: incReach.id,
        reachName: incReach.name,
        increaseML: maxDownInc,
      });
    }
    actions.push({
      rank: i + 1,
      id: sItem.id,
      type: sItem.type,
      name: sItem.name,
      lat: sItem.lat,
      lon: sItem.lon,
      reach: sItem.reach,
      subbasin: sItem.subbasin,
      ward: sItem.ward || '',
      cost: sItem.cost,
      crew_type: sItem.crew_type,
      crew: sItem.crew,
      crew_days: sItem.crew_days,
      lead_time_days: sItem.lead_time_days,
      start_day: sItem.start_day,
      end_day: sItem.end_day,
      overflow_avoided_ML: stepSavedML,
      downstream_increase_ML: maxDownInc,
    });
    prevSim = prefixSim;
  }

  // End-to-end vs baseline downstream check too (catches net residual downstream rise)
  for (const n of casc.nodes) {
    const netDiffML = ((curSim.overflowM3.get(n.id) || 0) - (baselineSim.overflowM3.get(n.id) || 0)) / 1000;
    if (netDiffML > 0.05 && !downstreamWarnings.some(w => w.reach === n.id)) {
      downstreamWarnings.push({
        actionRank: null,
        actionName: 'Combined plan net effect',
        reach: n.id,
        reachName: n.name,
        increaseML: round2(netDiffML),
      });
    }
  }

  // Plain-language binding constraint message (non-contradictory; raw details kept separate)
  const blockedTotal = Object.values(lastBlockedCounts).reduce((a, b) => a + b, 0);
  const jobWord = n => (n === 1 ? 'job' : 'jobs');
  let bindingConstraint = {
    factor: 'none',
    blockedCount: 0,
    technicalDetail: '',
    message: actions.length
      ? 'All helpful jobs under current limits fit inside your schedule.'
      : 'No overflow-reducing job fits the current rainfall, budget, crew, or deadline limits.',
  };
  if (baselineOverflowML <= 0.01) {
    bindingConstraint = {
      factor: 'rainfall',
      blockedCount: 0,
      technicalDetail: '',
      message: `No channel overflow occurs at ${constraints.rainMm} mm/day under current capacity assumptions.`,
    };
  } else if (topBlockedCandidate) {
    const rsn = topBlockedCandidate.reason;
    const cnt = Math.max(1, lastBlockedCounts[rsn] || blockedTotal || 1);
    if (rsn === 'budget') {
      bindingConstraint = {
        factor: 'budget',
        blockedCount: cnt,
        technicalDetail: `${topBlockedCandidate.name} needs ₹${topBlockedCandidate.shortfallLakh} lakh more (+${topBlockedCandidate.potentialML} ML avoided).`,
        message: `Budget limit reached (₹${round1(spentCost)} of ₹${constraints.budgetLakh} lakh used). Adding ₹${topBlockedCandidate.shortfallLakh} lakh more unlocks another job.`,
      };
    } else if (rsn === 'crews') {
      bindingConstraint = {
        factor: 'crews',
        blockedCount: cnt,
        technicalDetail: `Next candidate (${topBlockedCandidate.name}) ${topBlockedCandidate.detail} (+${topBlockedCandidate.potentialML} ML).`,
        message: `Not enough crews to finish everything in ${constraints.deadlineDays} days. ${cnt} additional ${jobWord(cnt)} would finish after the deadline.`,
      };
    } else if (rsn === 'lead_time') {
      bindingConstraint = {
        factor: 'lead_time',
        blockedCount: cnt,
        technicalDetail: `${topBlockedCandidate.name}: ${topBlockedCandidate.detail}.`,
        message: `Start notice / preparation time exceeds the ${constraints.deadlineDays}-day deadline for ${cnt} additional ${jobWord(cnt)}.`,
      };
    } else {
      bindingConstraint = {
        factor: 'deadline',
        blockedCount: cnt,
        technicalDetail: `${topBlockedCandidate.name}: ${topBlockedCandidate.detail}.`,
        message: `Not enough days before the ${constraints.deadlineDays}-day deadline. ${cnt} additional ${jobWord(cnt)} would finish after the deadline.`,
      };
    }
  } else if (spentCost >= constraints.budgetLakh * 0.95 && constraints.budgetLakh > 0) {
    bindingConstraint = {
      factor: 'budget',
      blockedCount: 0,
      technicalDetail: '',
      message: `Budget is nearly full (₹${round1(spentCost)} of ₹${constraints.budgetLakh} lakh used).`,
    };
  }

  const totalCostLakh = round2(actions.reduce((s, a) => s + a.cost, 0));
  const afterOverflowML = round2(curSim.totalOverflowML);
  const overflowAvoidedML = round2(Math.max(0, baselineOverflowML - afterOverflowML));

  let lakesML = 0;
  let drainsML = 0;
  let retentionML = 0;
  for (const a of actions) {
    if (a.type === 'lake_restoration') lakesML += Math.max(0, a.overflow_avoided_ML || 0);
    else if (RETENTION_INTERVENTION_TYPES.has(a.type)) retentionML += Math.max(0, a.overflow_avoided_ML || 0);
    else drainsML += Math.max(0, a.overflow_avoided_ML || 0);
  }
  const sumAttr = lakesML + drainsML + retentionML;
  const avoidedShare = {
    lakesML: round2(lakesML),
    drainsML: round2(drainsML),
    retentionML: round2(retentionML),
    lakesPct: sumAttr > 0 ? round1((100 * lakesML) / sumAttr) : 0,
    drainsPct: sumAttr > 0 ? round1((100 * drainsML) / sumAttr) : 0,
    retentionPct: sumAttr > 0 ? round1((100 * retentionML) / sumAttr) : 0,
  };

  return {
    constraints,
    baselineSim,
    afterSim: curSim,
    baselineOverflowML: round2(baselineOverflowML),
    afterOverflowML,
    overflowAvoidedML,
    avoidedShare,
    totalCostLakh,
    budgetUtilisationPct: constraints.budgetLakh > 0 ? round1(100 * totalCostLakh / constraints.budgetLakh) : 0,
    actions,
    schedule: finalSched,
    crewUtilisation: finalSched.utilisationByCrew,
    bindingConstraint,
    downstreamWarnings,
    warnings,
    spendBySubbasin: Object.fromEntries(spendBySubbasin),
  };
}

export function runBaselines(casc, graph, catalogue, assumptionsJson, rawConstraints = {}, { randomRuns = 200, seed = 42 } = {}) {
  const resolvedAssump = resolveAssumptions(assumptionsJson);
  const constraints = normalizeConstraints(rawConstraints, resolvedAssump);
  const byId = new Map(catalogue.map(c => [c.id, c]));
  const encroachedReaches = getEncroachedSet(catalogue);
  const precomputedReachCapML = rawConstraints.precomputedReachCapML
    || (constraints.drainCapacityData ? computeReachAggCapML(constraints.drainCapacityData, resolvedAssump) : null);
  const simBaseArgs = {
    rainMm: constraints.rainMm,
    blockId: constraints.blockId,
    depthM: constraints.depthM,
    assumptions: resolvedAssump,
    encroachedReaches,
    drainCapacityData: constraints.drainCapacityData,
    precomputedReachCapML,
    sewageSharePct: constraints.sewageSharePct,
    confirmedObstructionsByReach: constraints.confirmedObstructionsByReach,
    corridorMode: constraints.corridorMode,
  };
  const baseSim = runWaterBalance(casc, graph, simBaseArgs);

  // Baseline 1: "Most bottlenecks first" (naive severity-first ignoring hydraulic position/cost ratio)
  const sevRank = c => (c.type === 'bottleneck_clearing' ? (c.severity === 'High' ? 3 : 2) : c.type === 'encroachment_removal' ? 1 : 0);
  const naiveOrder = [...catalogue]
    .filter(c => !constraints.excludedIds.has(c.id))
    .sort((a, b) => sevRank(b) - sevRank(a) || a.cost - b.cost);
  const naiveSel = [];
  let naiveCost = 0;
  for (const item of naiveOrder) {
    if (naiveCost + item.cost > constraints.budgetLakh + 1e-6) continue;
    const trial = schedulePlan([...naiveSel, item], byId, constraints);
    if (trial.feasible) {
      naiveSel.push(item);
      naiveCost += item.cost;
    }
  }
  const naiveSim = runWaterBalance(casc, graph, { ...simBaseArgs, ...aggregateInterventions(naiveSel, resolvedAssump) });
  const bottlenecksFirstAvoidedML = round2(Math.max(0, baseSim.totalOverflowML - naiveSim.totalOverflowML));

  // Baseline 2: Average of 200 deterministic seeded random feasible plans
  const rand = mulberry32(seed);
  const eligible = catalogue.filter(c => !constraints.excludedIds.has(c.id) && c.cost <= constraints.budgetLakh);
  let randSumML = 0;
  let randBestML = 0;

  for (let r = 0; r < randomRuns; r++) {
    const arr = [...eligible];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    // Fast incremental slot packing (identical constraints to schedulePlan)
    const picked = [];
    const pickedIds = new Set();
    let cost = 0;
    const effRate = Math.max(0.05, (constraints.workDaysPerWeek / 7) * (1 - constraints.weatherLossPct / 100));
    const slots = {
      desilting_crew: Array(constraints.crews.desilting_crew).fill(0),
      civil_crew: Array(constraints.crews.civil_crew).fill(0),
      enforcement_team: Array(constraints.crews.enforcement_team).fill(0),
      lake_contractor: Array(constraints.crews.lake_contractor).fill(0),
    };
    const endMap = new Map();

    for (const item of arr) {
      if (cost + item.cost > constraints.budgetLakh + 1e-6) continue;
      if (item.prerequisite && !pickedIds.has(item.prerequisite)) continue;
      const cSlots = slots[item.crew_type];
      if (!cSlots || !cSlots.length) continue;
      let bIdx = 0;
      for (let k = 1; k < cSlots.length; k++) if (cSlots[k] < cSlots[bIdx]) bIdx = k;
      const calDays = Math.max(1, Math.ceil(item.crew_days / effRate));
      const pEnd = item.prerequisite ? (endMap.get(item.prerequisite) || 0) : 0;
      const startD = Math.max(cSlots[bIdx], item.lead_time_days || 0, pEnd);
      const endD = startD + calDays;
      if (endD > constraints.deadlineDays) continue;

      cSlots[bIdx] = endD;
      endMap.set(item.id, endD);
      picked.push(item);
      pickedIds.add(item.id);
      cost += item.cost;
    }

    const rSim = runWaterBalance(casc, graph, { ...simBaseArgs, ...aggregateInterventions(picked, resolvedAssump) });
    const saved = Math.max(0, baseSim.totalOverflowML - rSim.totalOverflowML);
    randSumML += saved;
    if (saved > randBestML) randBestML = saved;
  }

  return {
    bottlenecksFirstAvoidedML,
    bottlenecksFirstCount: naiveSel.length,
    randomMeanAvoidedML: round2(randSumML / Math.max(1, randomRuns)),
    randomBestAvoidedML: round2(randBestML),
    randomRuns,
    seed,
  };
}

export function runBudgetSweep(casc, graph, catalogue, assumptionsJson, rawConstraints = {}, points = 10) {
  const resolvedAssump = resolveAssumptions(assumptionsJson);
  const constraints = normalizeConstraints(rawConstraints, resolvedAssump);
  const precomputedReachCapML = rawConstraints.precomputedReachCapML
    || (constraints.drainCapacityData ? computeReachAggCapML(constraints.drainCapacityData, resolvedAssump) : null);
  const maxBudget = Math.max(20, constraints.budgetLakh * 2);
  const sweep = [];
  for (let i = 0; i < points; i++) {
    const b = round1((i * maxBudget) / Math.max(1, points - 1));
    const res = optimisePlan(casc, graph, catalogue, resolvedAssump, { ...rawConstraints, budgetLakh: b, precomputedReachCapML });
    sweep.push({
      budgetLakh: b,
      overflowAvoidedML: res.overflowAvoidedML,
      afterOverflowML: res.afterOverflowML,
      costUsedLakh: res.totalCostLakh,
      actionCount: res.actions.length,
    });
  }
  return sweep;
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function planToCsv(planResult) {
  const header = ['rank', 'type', 'name', 'lat', 'lon', 'reach', 'cost', 'crew', 'start_day', 'end_day', 'overflow_avoided_ML'];
  const rows = [header.join(',')];
  for (const a of (planResult?.actions || [])) {
    rows.push([
      a.rank,
      a.type,
      a.name,
      a.lat,
      a.lon,
      a.reach,
      a.cost,
      a.crew,
      a.start_day,
      a.end_day,
      a.overflow_avoided_ML,
    ].map(csvCell).join(','));
  }
  return rows.join('\n') + '\n';
}
