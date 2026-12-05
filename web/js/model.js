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
};

export function toAssumptionsMap(assumptionsJson) {
  const out = { ...DEFAULT_ASSUMPTIONS };
  if (!assumptionsJson) return out;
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

export function aggregateInterventions(items) {
  const restoredHaByReach = new Map();
  const clearedHighByReach = new Map();
  const clearedOtherByReach = new Map();
  const encroachClearedIds = new Set();
  for (const it of items || []) {
    if (!it) continue;
    const rid = it.reach;
    if (it.type === 'lake_restoration') {
      restoredHaByReach.set(rid, (restoredHaByReach.get(rid) || 0) + (it.area_ha || 0));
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
  return { restoredHaByReach, clearedHighByReach, clearedOtherByReach, encroachClearedIds };
}

export function runWaterBalance(casc, graph, opts = {}) {
  const {
    rainMm = 90,
    blockId = null,
    depthM = 1.0,
    assumptions = null,
    encroachedReaches = null,
    restoredIds = new Set(),
    clearedIds = new Set(),
    desiltedIds = new Set(),
    encroachClearedIds = new Set(),
    restoredHaByReach = null,
    clearedHighByReach = null,
    clearedOtherByReach = null,
  } = opts;

  const a = toAssumptionsMap(assumptions);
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
  const scores = new Map();

  let totalRunoffML = 0;
  let totalStoredML = 0;
  let totalOverflowML = 0;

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
    const maxRetFrac = Math.min(0.95, Math.max(0.05, a.lake_max_retention_fraction));
    const retM3 = Math.min(grossM3 * maxRetFrac, grossM3 * exRetFrac + restoreCapM3);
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

    const baseCapML = (n.up_km2 || n.catch_km2 || 1) * a.reach_base_capacity_ml_per_km2
      + (n.ord || 1) * a.reach_order_capacity_ml;
    const capPenaltyMult = Math.max(0.2, (1 - bPenaltyPct / 100) * (1 - encPenaltyPct / 100));
    const desiltMult = desiltedIds.has(nid) ? (1 + a.desilt_capacity_bonus_pct / 100) : 1.0;
    const blockMult = nid === blockId ? Math.max(0.05, Math.min(1, a.blockage_capacity_factor)) : 1.0;
    const capM3 = Math.max(1000, baseCapML * 1000 * capPenaltyMult * desiltMult * blockMult);

    const ovM3 = Math.max(0, netM3 - capM3);
    // Overflow split: part stays ponded off-channel locally, remainder propagates downstream
    const pondFrac = Math.min(0.85, Math.max(0.05, a.street_ponding_fraction));
    const transmittedM3 = Math.min(netM3, capM3) + (1 - pondFrac) * ovM3;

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

  return {
    runoffMm,
    localM3,
    routedM3,
    storedM3,
    capacityM3,
    overflowM3,
    scores,
    totalRunoffML,
    totalStoredML,
    totalOverflowML,
  };
}

// Backwards-compatible wrapper used by Cascade Simulator "Fix first" view
export function simulateCascade(casc, graph, opts = {}) {
  return runWaterBalance(casc, graph, opts);
}
