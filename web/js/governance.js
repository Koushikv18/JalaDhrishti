// Stage 8: Pure deterministic Sub-Basin Accountability Scorecard, Stormwater as a Resource,
// & Stormwater Governance Brief builder (computed strictly from observed/modelled files).

const r1 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : 0);
const r2 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : 0);

const SUBBASIN_NAMES = {
  4121591230: 'Upper Vrishabhavati (4121591230)',
  4121591400: 'Lower Vrishabhavati (4121591400)',
};

function isWithinLast12Months(dateStr, refDateStr) {
  if (!dateStr) return false;
  const d = Date.parse(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  const r = Date.parse(`${String(refDateStr).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(d) || !Number.isFinite(r)) return false;
  const days = (r - d) / 86400000;
  return days >= 0 && days <= 365;
}

export function buildAccountabilityScorecard({
  registryFC = null,
  missingDrainsFC = null,
  connectivityJson = null,
  maintenanceRecords = [],
  referenceDate = new Date().toISOString().slice(0, 10),
} = {}) {
  const feats = registryFC?.features || [];
  const missFeats = missingDrainsFC?.features || [];

  // Index latest local maintenance log date per drain_id
  const latestLogByDrain = new Map();
  for (const rec of (maintenanceRecords || [])) {
    if (!rec?.drain_id || !rec?.date) continue;
    const prev = latestLogByDrain.get(rec.drain_id);
    if (!prev || rec.date > prev) latestLogByDrain.set(rec.drain_id, rec.date);
  }

  const buckets = new Map();
  const ensure = sb => {
    const key = sb != null ? String(sb) : 'unknown';
    if (!buckets.has(key)) {
      buckets.set(key, {
        subbasin: sb ?? 'unknown',
        label: SUBBASIN_NAMES[sb] || `Sub-basin ${key}`,
        segments: 0,
        length_km: 0,
        primary_count: 0,
        secondary_count: 0,
        tertiary_count: 0,
        owner_assigned: 0,
        owner_unknown: 0,
        inspected_12m: 0,
        inspection_unknown: 0,
        missing_roadside_gaps: 0,
      });
    }
    return buckets.get(key);
  };

  for (const f of feats) {
    const p = f.properties || {};
    const b = ensure(p.subbasin);
    b.segments++;
    b.length_km += Number(p.length_m || 0) / 1000;
    if (p.class === 'primary') b.primary_count++;
    else if (p.class === 'secondary') b.secondary_count++;
    else b.tertiary_count++;

    const owner = String(p.owner_agency || '').trim();
    if (owner && !owner.toLowerCase().includes('unknown')) b.owner_assigned++;
    else b.owner_unknown++;

    const inspDate = latestLogByDrain.get(p.id) || p.last_inspected || null;
    if (!inspDate) b.inspection_unknown++;
    if (isWithinLast12Months(inspDate, referenceDate)) b.inspected_12m++;
  }

  for (const mf of missFeats) {
    const sb = mf?.properties?.subbasin;
    if (sb != null && buckets.has(String(sb))) buckets.get(String(sb)).missing_roadside_gaps++;
  }

  const finalizeRow = b => {
    const n = Math.max(1, b.segments);
    const ownerPct = r1((100 * b.owner_assigned) / n);
    const inspPct = r1((100 * b.inspected_12m) / n);
    const mappedKnownClsPct = r1((100 * (b.primary_count + b.secondary_count)) / n);
    return {
      ...b,
      length_km: r2(b.length_km),
      owner_assigned_pct: ownerPct,
      owner_status: b.owner_assigned === 0 ? 'unknown' : `${ownerPct}% assigned (${b.owner_unknown} unknown)`,
      inspected_12m_pct: inspPct,
      inspection_status: b.inspected_12m === 0 && b.inspection_unknown === b.segments
        ? 'unknown (no record)'
        : `${inspPct}% (${b.inspection_unknown} unknown)`,
      mapped_tertiary_status: b.tertiary_count > 0
        ? `${b.tertiary_count} tertiary/roadside segments`
        : (missFeats.length > 0 ? `0 mapped · ${b.missing_roadside_gaps} road gap segments` : '0 tertiary/roadside mapped (data gap)'),
      mapped_known_pct: mappedKnownClsPct,
    };
  };

  const rows = [...buckets.values()].map(finalizeRow).sort((a, b) => String(a.subbasin).localeCompare(String(b.subbasin)));

  const tot = finalizeRow({
    subbasin: 'total',
    label: 'All Vrishabhavati Valley',
    segments: feats.length,
    length_km: rows.reduce((s, x) => s + x.length_km, 0),
    primary_count: rows.reduce((s, x) => s + x.primary_count, 0),
    secondary_count: rows.reduce((s, x) => s + x.secondary_count, 0),
    tertiary_count: rows.reduce((s, x) => s + x.tertiary_count, 0),
    owner_assigned: rows.reduce((s, x) => s + x.owner_assigned, 0),
    owner_unknown: rows.reduce((s, x) => s + x.owner_unknown, 0),
    inspected_12m: rows.reduce((s, x) => s + x.inspected_12m, 0),
    inspection_unknown: rows.reduce((s, x) => s + x.inspection_unknown, 0),
    missing_roadside_gaps: missFeats.length,
  });

  const connCounts = connectivityJson?.counts || {};
  return {
    rows,
    total: tot,
    connectivity_gaps: {
      orphan_lakes: connCounts.orphan_lakes ?? connCounts.orphan_existing_lakes ?? 0,
      dead_end_drains: connCounts.dead_end_drains ?? 0,
      broken_links: connCounts.broken_links ?? 0,
    },
  };
}

export function buildGovernanceBrief({
  registryFC = null,
  missingDrainsFC = null,
  connectivityJson = null,
  capacityFC = null,
  obstructionsFC = null,
  bufferFC = null,
  retentionFC = null,
  bottlenecksFC = null,
  wardsFC = null,
  maintenanceRecords = [],
  referenceDate = new Date().toISOString().slice(0, 10),
} = {}) {
  const scorecard = buildAccountabilityScorecard({
    registryFC,
    missingDrainsFC,
    connectivityJson,
    maintenanceRecords,
    referenceDate,
  });

  const capFeats = capacityFC?.features || [];
  const capRobust = capFeats.filter(f => f.properties?.deficit_label_90mm === 'robust').length;
  const capPossible = capFeats.filter(f => f.properties?.deficit_label_90mm === 'possible').length;
  const capOk = capFeats.filter(f => ['none', 'ok'].includes(f.properties?.deficit_label_90mm)).length;
  const sumDemandM3s = r1(capFeats.reduce((s, f) => s + Number(f.properties?.demand_90mm_m3s || 0), 0));
  const sumCapM3s = r1(capFeats.reduce((s, f) => s + Number(f.properties?.capacity_m3s || 0), 0));

  const obsFeats = obstructionsFC?.features || [];
  const obsMeta = obstructionsFC?.metadata || {};
  const obsUnknownStruct = obsFeats.filter(f => f.properties?.structure_type === 'crossing, structure unknown').length;
  const obsAudit30m = obsMeta.candidates_within_30m_audit
    ?? obsFeats.filter(f => (f.properties?.flags || []).includes('within_30m_audited_culvert')).length;
  const obsBuiltCentreline = obsMeta.candidates_built_up_centreline
    ?? obsFeats.filter(f => (f.properties?.flags || []).includes('built_up_on_centreline')).length;

  const bufFeats = bufferFC?.features || [];
  const bufBuiltHigh = bufFeats.filter(f => (f.properties?.built_share_50m ?? f.properties?.built_up_share ?? 0) >= 0.5).length;

  const bneckCount = (bottlenecksFC?.features || []).length;
  const vrishWards = (wardsFC?.features || []).filter(f => f.properties?.in_vrishabhavati);
  const wardWaterComplaints = vrishWards.reduce((s, f) => s + Number(f.properties?.water_complaints || 0), 0);

  const retFeats = retentionFC?.features || [];
  const retMeta = retentionFC?.metadata || {};
  const retStorageML = r2(retMeta.total_storage_ml ?? retFeats.reduce((s, f) => s + Number(f.properties?.storage_ml || 0), 0));
  const retRechargeMLYr = r2(retMeta.total_indicative_recharge_ml_yr ?? retFeats.reduce((s, f) => s + Number(f.properties?.indicative_recharge_ml_yr || 0), 0));
  const retOpenHa = r2(retMeta.total_open_area_ha ?? retFeats.reduce((s, f) => s + Number(f.properties?.open_area_ha || 0), 0));
  const retByType = retMeta.by_suggested_type || {
    'detention or retention pond': retFeats.filter(f => f.properties?.suggested_type === 'detention or retention pond').length,
    'recharge well or trench': retFeats.filter(f => f.properties?.suggested_type === 'recharge well or trench').length,
    'bioswale or porous strip': retFeats.filter(f => f.properties?.suggested_type === 'bioswale or porous strip').length,
  };
  const retByLand = retMeta.by_land_type || {
    lost_lake_bed: retFeats.filter(f => f.properties?.land_type === 'lost_lake_bed').length,
    park: retFeats.filter(f => f.properties?.land_type === 'park').length,
    wc_grassland: retFeats.filter(f => f.properties?.land_type === 'wc_grassland').length,
    wc_bare: retFeats.filter(f => f.properties?.land_type === 'wc_bare').length,
    wc_shrub: retFeats.filter(f => f.properties?.land_type === 'wc_shrub').length,
  };

  const findings = {
    registry_coverage: {
      total_segments: scorecard.total.segments,
      length_km: scorecard.total.length_km,
      primary: scorecard.total.primary_count,
      secondary: scorecard.total.secondary_count,
      tertiary_or_roadside: scorecard.total.tertiary_count,
      orphan_lakes: scorecard.connectivity_gaps.orphan_lakes,
      dead_end_drains: scorecard.connectivity_gaps.dead_end_drains,
      broken_links: scorecard.connectivity_gaps.broken_links,
    },
    capacity_deficits: {
      segments_evaluated: capFeats.length,
      robust_deficits_90mm: capRobust,
      possible_deficits_90mm: capPossible,
      no_deficit_90mm: capOk,
      sum_demand_90mm_m3s: sumDemandM3s,
      sum_capacity_m3s: sumCapM3s,
    },
    obstruction_candidates: {
      total_candidates: obsFeats.length,
      deduplicated_crossings: obsMeta.deduplicated_crossings ?? obsFeats.length,
      structure_unknown: obsUnknownStruct,
      within_30m_audit: obsAudit30m,
      built_up_centreline: obsBuiltCentreline,
    },
    maintenance_gaps: {
      owner_assigned_pct: scorecard.total.owner_assigned_pct,
      owner_unknown_count: scorecard.total.owner_unknown,
      inspected_12m_pct: scorecard.total.inspected_12m_pct,
      no_inspection_count: scorecard.total.inspection_unknown,
      audit_bottlenecks: bneckCount,
      ward_water_complaints_jan_jun_2025: wardWaterComplaints,
    },
    buffer_pressure: {
      evaluated_segments: bufFeats.length,
      high_pressure_50pct_built: bufBuiltHigh,
    },
    retention_potential: {
      candidates_total: retFeats.length,
      open_area_ha: retOpenHa,
      total_storage_ml_placeholder: retStorageML,
      indicative_recharge_ml_yr_placeholder: retRechargeMLYr,
      in_ecosensitive_zone: retMeta.in_ecosensitive_zone ?? retFeats.filter(f => f.properties?.in_ecosensitive_zone).length,
      by_suggested_type: retByType,
      by_land_type: retByLand,
    },
  };

  const recommendedActions = [
    {
      key: 'stormwater_as_resource',
      title: 'Stormwater as a resource',
      work_type: 'lake_rejuvenation',
      finding_link: `${retFeats.length} non-built candidate sites (${retOpenHa} ha) offer ${retStorageML} ML indicative detention storage and ${retRechargeMLYr} ML/yr indicative recharge (placeholders; test water quality & hydrogeology first).`,
      action: 'Prioritise off-channel detention ponds, recharge trenches, and bioswales near deficit reaches while gating recharge strictly to verified clean stormwater.',
    },
    {
      key: 'one_asset_database',
      title: 'One asset database',
      work_type: 'connectivity_repair',
      finding_link: `${scorecard.total.segments} municipal primary/secondary segments (${scorecard.total.length_km} km) mapped, ${scorecard.total.tertiary_count} tertiary/roadside segments mapped, and ${scorecard.connectivity_gaps.orphan_lakes} orphan lakes / ${scorecard.connectivity_gaps.dead_end_drains} dead-ends / ${scorecard.connectivity_gaps.broken_links} link breaks detected.`,
      action: 'Unify BBMP SWD, feeder road drains, lake inlets/outlets, and surveyed cross-sections into a single continuously maintained drainage asset registry.',
    },
    {
      key: 'accountability',
      title: 'Accountability',
      work_type: 'monitoring',
      finding_link: `${scorecard.total.owner_unknown} / ${scorecard.total.segments} segments (${100 - scorecard.total.owner_assigned_pct}%) have owner agency marked "unknown - verify".`,
      action: 'Assign an explicit custodian agency and named ward/zone engineer to every primary, secondary, and feeder drain ID in both sub-basins.',
    },
    {
      key: 'inspection_cadence',
      title: 'Inspection cadence',
      work_type: 'maintenance',
      finding_link: `${scorecard.total.inspection_unknown} / ${scorecard.total.segments} segments have no inspection record in the last 12 months, alongside ${bneckCount} audit bottlenecks and ${wardWaterComplaints} Jan–Jun 2025 water/drain/lake ward complaints.`,
      action: 'Mandate pre-monsoon and post-monsoon inspection logs per ward before releasing monsoon works, tracking before/after condition publicly.',
    },
    {
      key: 'crossing_design_standards',
      title: 'Crossing design standards',
      work_type: 'capacity_restoration',
      finding_link: `${obsFeats.length} obstruction candidates (${obsUnknownStruct} tagged "crossing, structure unknown", ${obsAudit30m} within 30 m of audited obstructions, ${obsBuiltCentreline} with built-up centreline overlap) alongside ${capRobust} robust and ${capPossible} possible capacity deficits at 90 mm/day.`,
      action: 'Field-verify unknown road crossings and covered drains, survey cross-sections and inlet adequacy, and enforce clear hydraulic spans for culverts/bridges.',
    },
    {
      key: 'buffer_enforcement',
      title: 'Buffer enforcement',
      work_type: 'encroachment_removal',
      finding_link: `${bufBuiltHigh} / ${bufFeats.length} segments show >=50% built-up share within the 50 m placeholder buffer (buffer rules remain under legal challenge and may change).`,
      action: 'Protect unbuilt rajakaluve corridors and clear physical channel obstructions using neutral GIS boundaries rather than ad-hoc clearances.',
    },
  ];

  return {
    generated_at: referenceDate,
    scorecard,
    findings,
    recommended_actions: recommendedActions,
  };
}
