// AQUA CASCADE pure water-balance simulation model (no DOM dependencies; runs in browser and Node)

export const DEFAULT_ASSUMPTIONS = {
  lake_cost_base_lakh: 25.0,
  lake_cost_per_ha_lakh: 18.0,
  lake_crew_days_base: 12.0,
  lake_crew_days_per_ha: 3.0,
  lake_lead_days: 28.0,
  bottleneck_cost_high_lakh: 8.0,
  bottleneck_cost_other_lakh: 3.5,
  bottleneck_cost_civil_lakh: 14.0,
  bottleneck_crew_days_high: 6.0,
  bottleneck_crew_days_other: 3.0,
  bottleneck_crew_days_civil: 10.0,
  bottleneck_lead_days_desilt: 3.0,
  bottleneck_lead_days_civil: 12.0,
  encroach_cost_base_lakh: 6.0,
  encroach_cost_per_km_lakh: 12.0,
  encroach_crew_days_base: 10.0,
  encroach_crew_days_per_km: 8.0,
  encroach_lead_days: 20.0,
  reach_base_capacity_ml_per_km2: 22.0,
  reach_order_capacity_ml: 120.0,
  bottleneck_capacity_penalty_pct: 5.0,
  encroachment_capacity_penalty_pct: 18.0,
  blockage_capacity_factor: 0.35,
  street_ponding_fraction: 0.35,
  lake_max_retention_fraction: 0.85,
  desilt_capacity_bonus_pct: 12.0,
  default_budget_lakh: 400.0,
  default_deadline_days: 60.0,
  default_work_days_per_week: 6.0,
  default_weather_loss_pct: 15.0,
  default_crews_desilting: 2.0,
  default_crews_civil: 2.0,
  default_crews_enforcement: 2.0,
  default_crews_lake: 2.0,
  default_priority_weight: 0.0,
  storm_duration_h: 3.0,
  storm_peaking_factor: 1.6,
  manning_n_lined: 0.015,
  manning_n_mixed: 0.024,
  manning_n_natural: 0.035,
  min_slope_floor: 0.001,
  sewage_share_pct: 0.0,
  confirmed_obstruction_penalty_pct: 12.0,
  inspection_unknown_max_days: 730.0,
  inspection_interval_pre_monsoon_days: 180.0,
  inspection_interval_post_monsoon_days: 365.0,
  retention_cost_base_lakh: 8.0,
  retention_cost_per_ha_lakh: 14.0,
  retention_crew_days_base: 6.0,
  retention_crew_days_per_ha: 4.0,
  retention_lead_days: 15.0,
  corridor_storage_m3_per_km: 1500.0,
  drain_desilt_bonus_ml: 12.0,
  width_restore_bonus_ml: 25.0,
  deline_retention_m3: 3500.0,
  buffer_restore_retention_m3: 4500.0,
  link_reconnect_bonus_ml: 18.0,
  obstruction_remove_bonus_ml: 15.0,
  drain_intervention_cost_lakh: 9.5,
  drain_intervention_crew_days: 6.0,
  drain_intervention_lead_days: 10.0,
};

export function toAssumptionsMap(assumptionsJson) {
  if (!assumptionsJson) return { ...DEFAULT_ASSUMPTIONS };
  if (assumptionsJson.__resolved) return assumptionsJson;
  const out = { ...DEFAULT_ASSUMPTIONS };
  if (Array.isArray(assumptionsJson.items)) {
    for (const it of assumptionsJson.items) {
      if (it?.id && Number.isFinite(Number(it.value))) out[it.id] = Number(it.value);
    }
  } else if (typeof assumptionsJson === 'object') {
    for (const [k, v] of Object.entries(assumptionsJson)) {
      if (k !== 'items' && k !== 'note' && Number.isFinite(Number(v))) out[k] = Number(v);
    }
  }
  return out;
}

export function scsRunoffMm(rainMm, cn) {
  if (rainMm <= 0 || !cn || cn <= 0) return 0;
  const s = (25400 / cn) - 254;
  const ia = 0.2 * s;
  return rainMm <= ia ? 0 : ((rainMm - ia) ** 2) / (rainMm + 0.8 * s);
}

// Stage 3 hydraulics: trapezoidal channel geometry, Manning carrying capacity, and Rational peak demand
export function trapezoidalGeometry(widthM, depthM, sideSlopeZ = 0) {
  const b = Math.max(0, Number(widthM) || 0);
  const y = Math.max(0, Number(depthM) || 0);
  const z = Math.max(0, Number(sideSlopeZ) || 0);
  const area = (b + z * y) * y;
  const wettedPerimeter = b + 2 * y * Math.sqrt(1 + z * z);
  const hydraulicRadius = wettedPerimeter > 0 ? area / wettedPerimeter : 0;
  return { area, wettedPerimeter, hydraulicRadius };
}

export function manningCapacityM3s({
  widthM,
  depthM,
  sideSlopeZ = 0,
  n = 0.024,
  slope = 0.001,
  siltFactor = 1.0,
  sewageSharePct = 0,
}) {
  if (n <= 0 || slope <= 0) return 0;
  const { area, hydraulicRadius } = trapezoidalGeometry(widthM, depthM, sideSlopeZ);
  if (area <= 0 || hydraulicRadius <= 0) return 0;
  const qClean = (1 / n) * area * (hydraulicRadius ** (2 / 3)) * Math.sqrt(slope);
  const sewMult = Math.max(0, 1 - Math.min(80, Math.max(0, Number(sewageSharePct) || 0)) / 100);
  return qClean * Math.max(0.05, Number(siltFactor) || 1.0) * sewMult;
}

export function rationalPeakFlowM3s({
  caHa,
  rainMm = 90,
  stormDurationH = 3.0,
  peakingFactor = 1.6,
}) {
  if (rainMm <= 0 || caHa <= 0) return 0;
  const dur = Math.max(0.25, Number(stormDurationH) || 3.0);
  const pf = Math.max(0.5, Number(peakingFactor) || 1.6);
  const intensityMmH = (rainMm / dur) * pf;
  return 0.00278 * caHa * intensityMmH;
}

export function evaluateDrainDeficits(drainCapacityGeojson, { rainMm = 90, sewageSharePct = null, assumptions = null } = {}) {
  const feats = drainCapacityGeojson?.features || [];
  const a = toAssumptionsMap(assumptions);
  const sewPct = sewageSharePct != null ? Math.max(0, Math.min(80, Number(sewageSharePct))) : a.sewage_share_pct;
  const stormH = a.storm_duration_h;
  const peakF = a.storm_peaking_factor;
  const sewMult = Math.max(0, 1 - sewPct / 100);

  const reachMaxCleanM3s = new Map();
  const segments = feats.map(f => {
    const p = f.properties;
    const baseCap = Number(p.capacity_m3s) || 0;
    const cap = baseCap * sewMult;
    const capLow = (Number(p.capacity_low_m3s) || baseCap * 0.5) * sewMult;
    const capHigh = (Number(p.capacity_high_m3s) || baseCap * 1.5) * sewMult;
    const dem = rationalPeakFlowM3s({
      caHa: Number(p.cum_ca_ha) || 0,
      rainMm,
      stormDurationH: stormH,
      peakingFactor: peakF,
    });
    const ratio = cap > 0 ? Math.round((dem / cap) * 100) / 100 : (dem > 0 ? 99 : 0);
    const exceeds = dem > cap;
    const deficitLabel = dem > capHigh ? 'robust' : dem > capLow ? 'possible' : 'none';
    const deficitColor = deficitLabel === 'robust' ? '#8b0000' : deficitLabel === 'possible' ? '#d97706' : '#1f6a3a';

    const cleanQ = baseCap / Math.max(0.05, Number(p.silt_factor) || 1.0);
    if (p.reach_id != null) {
      reachMaxCleanM3s.set(p.reach_id, Math.max(reachMaxCleanM3s.get(p.reach_id) || 0, cleanQ));
    }

    return {
      ...p,
      demand_m3s: Math.round(dem * 100) / 100,
      capacity_m3s: Math.round(cap * 100) / 100,
      capacity_low_m3s: Math.round(capLow * 100) / 100,
      capacity_high_m3s: Math.round(capHigh * 100) / 100,
      deficit_ratio: ratio,
      exceeds,
      deficit_label: deficitLabel,
      deficit_color: deficitColor,
    };
  });

  const reachAggCapML = computeReachAggCapML(drainCapacityData, stormH);
  return { segments, reachAggCapML, sewageSharePct: sewPct };
}

export function computeReachAggCapML(drainCapacityData, assumptions = null) {
  const feats = drainCapacityData?.features || [];
  if (!feats.length) return null;
  const a = toAssumptionsMap(assumptions);
  const reachMaxCleanM3s = new Map();
  for (const f of feats) {
    const p = f.properties;
    if (p?.reach_id == null) continue;
    const baseCap = Number(p.capacity_m3s) || 0;
    const cleanQ = baseCap / Math.max(0.05, Number(p.silt_factor) || 1.0);
    const prev = reachMaxCleanM3s.get(p.reach_id) || 0;
    if (cleanQ > prev) reachMaxCleanM3s.set(p.reach_id, cleanQ);
  }
  const reachAggCapML = new Map();
  const volFactorML = Math.max(0.25, a.storm_duration_h) * 3.6;
  for (const [rid, cleanQ] of reachMaxCleanM3s.entries()) {
    if (cleanQ > 0) reachAggCapML.set(rid, cleanQ * volFactorML);
  }
  return reachAggCapML;
}

export function buildCascadeGraph(casc) {
  const byId = new Map(casc.nodes.map(n => [n.id, n]));
  const kids = new Map(casc.nodes.map(n => [n.id, []]));
  for (const n of casc.nodes) if (n.next && kids.has(n.next)) kids.get(n.next).push(n.id);
  const indeg = new Map(casc.nodes.map(n => [n.id, kids.get(n.id).length]));
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const topoOrder = [];
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    topoOrder.push(u);
    const nxt = byId.get(u)?.next;
    if (nxt && indeg.has(nxt)) {
      const rem = indeg.get(nxt) - 1;
      indeg.set(nxt, rem);
      if (rem === 0) queue.push(nxt);
    }
  }
  return { byId, kids, topoOrder };
}

export function aggregateInterventions(items, assumptions = null) {
  const a = toAssumptionsMap(assumptions);
  const restoredHaByReach = new Map();
  const extraRetentionM3ByReach = new Map();
  const extraCapacityMLByReach = new Map();
  const delinedIds = new Set();
  const clearedHighByReach = new Map();
  const clearedOtherByReach = new Map();
  const encroachClearedIds = new Set();
  for (const it of items || []) {
    if (!it) continue;
    const rid = it.reach;
    if (it.type === 'lake_restoration') {
      restoredHaByReach.set(rid, (restoredHaByReach.get(rid) || 0) + (it.area_ha || 0));
    } else if (it.type === 'retention_detention' || it.type === 'recharge_structure' || it.type === 'bioswale_strip') {
      const m3 = Number(it.storage_m3 || ((it.area_ha || 0) * 10000 * (it.depth_m || 1.0)));
      extraRetentionM3ByReach.set(rid, (extraRetentionM3ByReach.get(rid) || 0) + m3);
    } else if (it.type === 'drain_desilting') {
      extraCapacityMLByReach.set(rid, (extraCapacityMLByReach.get(rid) || 0) + Number(it.bonus_ml ?? a.drain_desilt_bonus_ml));
    } else if (it.type === 'width_restoration') {
      extraCapacityMLByReach.set(rid, (extraCapacityMLByReach.get(rid) || 0) + Number(it.bonus_ml ?? a.width_restore_bonus_ml));
    } else if (it.type === 'link_reconnection') {
      extraCapacityMLByReach.set(rid, (extraCapacityMLByReach.get(rid) || 0) + Number(it.bonus_ml ?? a.link_reconnect_bonus_ml));
    } else if (it.type === 'obstruction_removal') {
      extraCapacityMLByReach.set(rid, (extraCapacityMLByReach.get(rid) || 0) + Number(it.bonus_ml ?? a.obstruction_remove_bonus_ml));
    } else if (it.type === 'drain_delining') {
      delinedIds.add(rid);
      extraRetentionM3ByReach.set(rid, (extraRetentionM3ByReach.get(rid) || 0) + Number(it.storage_m3 ?? a.deline_retention_m3));
    } else if (it.type === 'buffer_restoration') {
      encroachClearedIds.add(rid);
      extraRetentionM3ByReach.set(rid, (extraRetentionM3ByReach.get(rid) || 0) + Number(it.storage_m3 ?? a.buffer_restore_retention_m3));
    } else if (it.type === 'bottleneck_clearing') {
      if (it.severity === 'High') {
        clearedHighByReach.set(rid, (clearedHighByReach.get(rid) || 0) + 1);
      } else {
        clearedOtherByReach.set(rid, (clearedOtherByReach.get(rid) || 0) + 1);
      }
    } else if (it.type === 'encroachment_removal') {
      encroachClearedIds.add(rid);
    }
  }
  return {
    restoredHaByReach, extraRetentionM3ByReach, extraCapacityMLByReach, delinedIds,
    clearedHighByReach, clearedOtherByReach, encroachClearedIds,
  };
}

export function runWaterBalance(casc, graph, opts = {}) {
  const {
    rainMm = 90,
    blockId = null,
    depthM = 1.0,
    assumptions = null,
    encroachedReaches = null,
    drainCapacityData = null,
    precomputedReachCapML = null,
    sewageSharePct = null,
    confirmedObstructionsByReach = null,
    corridorMode = null,
    roughnessOverride = null,
    restoredIds = new Set(),
    clearedIds = new Set(),
    desiltedIds = new Set(),
    delinedIds = new Set(),
    encroachClearedIds = new Set(),
    restoredHaByReach = null,
    extraRetentionM3ByReach = null,
    extraCapacityMLByReach = null,
    clearedHighByReach = null,
    clearedOtherByReach = null,
  } = opts;

  const a = toAssumptionsMap(assumptions);
  const sewPct = sewageSharePct != null ? Math.max(0, Math.min(80, Number(sewageSharePct))) : a.sewage_share_pct;
  const sewMult = Math.max(0, 1 - sewPct / 100);
  const reachAggCapML = precomputedReachCapML
    || (drainCapacityData ? computeReachAggCapML(drainCapacityData, a) : null);
  const { byId, kids, topoOrder } = graph;
  const downHops = new Map();
  if (blockId && byId.has(blockId)) {
    let cur = byId.get(blockId).next, hop = 1;
    while (cur && byId.has(cur) && !downHops.has(cur)) {
      downHops.set(cur, hop++);
      cur = byId.get(cur).next;
    }
  }

  const routedM3 = new Map();
  const localM3 = new Map();
  const runoffMm = new Map();
  const storedM3 = new Map();
  const capacityM3 = new Map();
  const overflowM3 = new Map();
  const reachTravelHours = new Map();
  const arrivalHoursMap = new Map();
  const scores = new Map();

  let totalRunoffML = 0;
  let totalStoredML = 0;
  let totalOverflowML = 0;
  let totalPondedML = 0;
  let totalOutletML = 0;

  const baseN = roughnessOverride != null
    ? Math.max(0.005, Number(roughnessOverride))
    : corridorMode === 'pipe'
      ? Math.max(0.005, a.manning_n_lined)
      : corridorMode === 'corridor'
        ? Math.max(0.005, a.manning_n_natural)
        : 0.025;

  for (const nid of topoOrder) {
    const n = byId.get(nid);
    const qMm = scsRunoffMm(rainMm, n.cn);
    const locM3 = qMm * (n.catch_km2 || 0) * 1000;
    const upM3 = (kids.get(nid) || []).reduce((acc, k) => acc + (routedM3.get(k) || 0), 0);
    const grossM3 = locM3 + upM3;

    // Existing lakes retain up to 20% + restored lost-lake storage
    const exRetFrac = Math.min(0.20, 0.02 * (n.existing_lakes || 0));
    const reqRestoreHa = restoredHaByReach?.has(nid)
      ? Math.min(n.lost_lake_ha || 0, restoredHaByReach.get(nid))
      : (restoredIds.has(nid) ? (n.lost_lake_ha || 0) : 0);
    const restoreCapM3 = reqRestoreHa * 10000 * depthM;
    const extraSiteM3 = extraRetentionM3ByReach instanceof Map
      ? (extraRetentionM3ByReach.get(nid) || 0)
      : Number(extraRetentionM3ByReach?.[nid] || 0);
    const corridorBufferM3 = corridorMode === 'corridor'
      ? Math.max(0, Number(n.len_km || 2.0)) * Math.max(0, a.corridor_storage_m3_per_km)
      : 0;
    const maxRetFrac = Math.min(0.95, Math.max(0.05, a.lake_max_retention_fraction));
    const retM3 = Math.min(grossM3 * maxRetFrac, grossM3 * exRetFrac + restoreCapM3 + extraSiteM3 + corridorBufferM3);
    const netM3 = Math.max(0, grossM3 - retM3);

    // Channel conveyance capacity (placeholder hydraulic formula in m3/day)
    const clearedHigh = clearedHighByReach?.get(nid) ?? (clearedIds.has(nid) ? (n.bottlenecks || 0) : 0);
    const remHigh = Math.max(0, (n.bottlenecks || 0) - clearedHigh);
    const otherAudit = Math.max(0, (n.audit_points || 0) - (n.bottlenecks || 0));
    const clearedOther = clearedOtherByReach?.get(nid) ?? (clearedIds.has(nid) ? otherAudit : 0);
    const remOther = Math.max(0, otherAudit - clearedOther);

    const bLoad = remHigh + 0.35 * remOther;
    const bScale = Math.max(0.2, (a.bottleneck_capacity_penalty_pct || 5.0) / 5.0);
    const bPenaltyPct = Math.min(60, 60 * (bLoad / (bLoad + (6 / bScale))));
    const isEncroached = encroachedReaches ? encroachedReaches.has(nid) : ((n.typology_segments || 0) >= 8);
    const encCleared = encroachClearedIds.has(nid);
    const encPenaltyPct = (isEncroached && !encCleared) ? Math.min(45, a.encroachment_capacity_penalty_pct) : 0;

    const extraCapML = extraCapacityMLByReach instanceof Map
      ? (extraCapacityMLByReach.get(nid) || 0)
      : Number(extraCapacityMLByReach?.[nid] || 0);
    const fallbackCapML = (n.up_km2 || n.catch_km2 || 1) * a.reach_base_capacity_ml_per_km2
      + (n.ord || 1) * a.reach_order_capacity_ml;
    const baseCapML = ((reachAggCapML && reachAggCapML.has(nid)) ? reachAggCapML.get(nid) : fallbackCapML) + extraCapML;
    const capPenaltyMult = Math.max(0.2, (1 - bPenaltyPct / 100) * (1 - encPenaltyPct / 100));
    const desiltMult = desiltedIds.has(nid) ? (1 + a.desilt_capacity_bonus_pct / 100) : 1.0;
    const blockMult = nid === blockId ? Math.max(0.05, Math.min(1, a.blockage_capacity_factor)) : 1.0;
    const obsCount = confirmedObstructionsByReach instanceof Map
      ? (confirmedObstructionsByReach.get(nid) || 0)
      : Number(confirmedObstructionsByReach?.[nid] || 0);
    const obsPenaltyPct = obsCount > 0 ? Math.min(65, obsCount * Math.max(0, a.confirmed_obstruction_penalty_pct)) : 0;
    const obsMult = Math.max(0.25, 1 - obsPenaltyPct / 100);
    const capM3 = Math.max(1000, baseCapML * 1000 * capPenaltyMult * desiltMult * blockMult * sewMult * obsMult);

    const ovM3 = Math.max(0, netM3 - capM3);
    // Overflow split: part stays ponded off-channel locally, remainder propagates downstream
    const pondFrac = Math.min(0.85, Math.max(0.05, a.street_ponding_fraction));
    const transmittedM3 = Math.min(netM3, capM3) + (1 - pondFrac) * ovM3;

    // Roughness-based Manning travel time (higher n => lower velocity => higher travel time)
    const reachN = delinedIds.has(nid) ? Math.max(baseN, a.manning_n_natural) : baseN;
    const reachSlope = Math.max(a.min_slope_floor, (n.slope_mpkm ?? 5.0) / 1000);
    const hydRadiusM = 1.0 + 0.15 * Math.max(0, (n.ord || 1) - 1);
    const velMs = (1.0 / reachN) * (hydRadiusM ** (2 / 3)) * Math.sqrt(reachSlope);
    const reachLenM = Math.max(100, Number(n.len_km || 2.0) * 1000);
    const segTravelH = reachLenM / (3600 * Math.max(0.05, velMs));
    const maxUpArrH = (kids.get(nid) || []).reduce((mx, k) => Math.max(mx, arrivalHoursMap.get(k) || 0), 0);
    reachTravelHours.set(nid, segTravelH);
    arrivalHoursMap.set(nid, maxUpArrH + segTravelH);

    totalPondedML += (pondFrac * ovM3) / 1000;
    if (!n.next || !byId.has(n.next)) totalOutletML += transmittedM3 / 1000;

    // Secondary 0-99 prioritisation index (compatible with existing CASCADE map legend)
    const q24M3s = netM3 / 86400;
    const desiltFactor = desiltedIds.has(nid) ? 0.65 : 1.0;
    const volStress = 26.0 * Math.log1p(q24M3s / 4.0) * desiltFactor;
    const flatBonus = 5.0 / (1.0 + (n.slope_mpkm ?? 5.0) / 5.0);
    const bEff = remHigh + 0.2 * remOther;
    const encFactor = (isEncroached && !encCleared) ? 1.0 : 0.4;
    const localStress = (
      11.0 * Math.log1p(bEff / 3.0)
      + 8.0 * Math.log1p(((n.flood_spots || 0) + 0.3 * (n.vulnerable_spots || 0)) / 3.0)
      + 5.0 * Math.log1p(((n.typology_segments || 0) * encFactor) / 40.0)
    ) * Math.min(1.5, Math.max(0, rainMm) / 100);
    const blockSurge = nid === blockId ? 30.0 : downHops.has(nid) ? 18.0 * (0.72 ** (downHops.get(nid) - 1)) : 0.0;

    const raw = volStress + flatBonus + localStress + blockSurge;
    const score = rainMm <= 0 ? 0 : Math.min(99, Math.round(100.0 * (1.0 - Math.exp(-raw / 55.0))));

    runoffMm.set(nid, qMm);
    localM3.set(nid, locM3);
    routedM3.set(nid, transmittedM3);
    storedM3.set(nid, retM3);
    capacityM3.set(nid, capM3);
    overflowM3.set(nid, ovM3);
    scores.set(nid, score);

    totalRunoffML += locM3 / 1000;
    totalStoredML += retM3 / 1000;
    totalOverflowML += ovM3 / 1000;
  }

  const outletNodes = casc.nodes.filter(n => !n.next || !byId.has(n.next));
  const primaryOutlet = outletNodes.reduce((best, cur) => (
    !best || (routedM3.get(cur.id) || 0) > (routedM3.get(best.id) || 0) ? cur : best
  ), null);
  const arrivalTimeHours = primaryOutlet
    ? Math.round((arrivalHoursMap.get(primaryOutlet.id) || 0) * 100) / 100
    : 0;
  const outletTransM3 = outletNodes.reduce((s, n) => s + (routedM3.get(n.id) || 0), 0);
  const effHydroHours = Math.max(0.5, Number(a.storm_duration_h || 3.0) + 0.6 * arrivalTimeHours);
  const downstreamPeakM3s = Math.round((outletTransM3 / (effHydroHours * 3600)) * 100) / 100;
  const accountedML = totalStoredML + totalPondedML + totalOutletML;
  const massBalance = {
    totalRunoffML,
    totalStoredML,
    totalPondedML,
    totalOutletML,
    accountedML,
    balanceErrorML: Math.abs(totalRunoffML - accountedML),
  };

  return {
    runoffMm,
    localM3,
    routedM3,
    storedM3,
    capacityM3,
    overflowM3,
    reachTravelHours,
    arrivalHoursMap,
    scores,
    totalRunoffML,
    totalStoredML,
    totalOverflowML,
    totalPondedML,
    totalOutletML,
    arrivalTimeHours,
    downstreamPeakM3s,
    corridorMode: corridorMode || 'default',
    massBalance,
  };
}

export function comparePipeVsCorridor(casc, graph, opts = {}) {
  const pipe = runWaterBalance(casc, graph, { ...opts, corridorMode: 'pipe' });
  const corridor = runWaterBalance(casc, graph, { ...opts, corridorMode: 'corridor' });
  return {
    pipe: {
      totalOverflowML: Math.round(pipe.totalOverflowML * 100) / 100,
      downstreamPeakM3s: pipe.downstreamPeakM3s,
      arrivalTimeHours: pipe.arrivalTimeHours,
      massBalanceErrorML: pipe.massBalance.balanceErrorML,
      sim: pipe,
    },
    corridor: {
      totalOverflowML: Math.round(corridor.totalOverflowML * 100) / 100,
      downstreamPeakM3s: corridor.downstreamPeakM3s,
      arrivalTimeHours: corridor.arrivalTimeHours,
      massBalanceErrorML: corridor.massBalance.balanceErrorML,
      sim: corridor,
    },
  };
}

// Backwards-compatible wrapper used by Cascade Simulator "Fix first" view
export function simulateCascade(casc, graph, opts = {}) {
  return runWaterBalance(casc, graph, opts);
}
