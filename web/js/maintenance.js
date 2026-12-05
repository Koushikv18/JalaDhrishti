// Stage 5: Pure deterministic Drain Maintenance, Reported Blockages, & Inspection Priority module
// No DOM dependencies — runs in both browser UI and Node unit tests.

import { buildCascadeGraph, runWaterBalance, toAssumptionsMap } from './model.js';

export const MAINT_STORAGE_KEY = 'jala_maintenance_records_v1';

export const MAINTENANCE_TYPES = ['desilting', 'waste removal', 'wall repair', 'vegetation'];
export const MONSOON_PHASES = ['pre-monsoon', 'post-monsoon'];

export const MONSOON_CHECKLIST_TEMPLATES = {
  pre: {
    title: 'Pre-Monsoon Preventive Maintenance Checklist (target: complete before May)',
    items: [
      'Confirm segment ID, ward engineer ownership, and any unverified upstream/downstream links.',
      'Desilt trunk channel bed and remove accumulated construction debris ahead of monsoon onset.',
      'Clear solid waste, plastic accumulation, and overhanging vegetation at culverts and narrow bridges.',
      'Inspect retaining walls for scouring, collapse, or exposed foundation footings.',
      'Check dry-weather sewage inflow indicators and unauthorised domestic/industrial inlets.',
      'Inspect street kerb inlets, gratings, and catch-pits (data gap in current inventory — record on site).',
      'Photograph pre-work and post-work condition and log date, inspector, and follow-up actions.',
    ],
  },
  post: {
    title: 'Post-Monsoon Recovery & Structural Audit Checklist (target: Oct–Dec)',
    items: [
      'Record peak high-water marks along bridge abutments, culverts, and adjacent street junctions.',
      'Clear monsoon-deposited silt bars, tree falls, and uprooted aquatic/bank vegetation.',
      'Inspect lining slabs, bed apron, and masonry retaining walls for flood-induced erosion or slips.',
      'Re-verify any temporary flood obstructions or emergency sandbags remaining in the channel.',
      'Cross-check locations of any citizen water/drain/lake complaints logged during the season.',
      'Re-inspect inlet chambers and catch-pits for blockage or broken covers (field check required).',
      'Update segment condition rating and schedule civil repairs before next pre-monsoon window.',
    ],
  },
};

const round2 = v => Math.round(v * 100) / 100;
const round3 = v => Math.round(v * 1000) / 1000;

export function normWardKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/^\d+\s*-\s*/, '')
    .replace(/\bward\b/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function loadMaintenanceRecords(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return [];
    const raw = store.getItem(MAINT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.records) ? parsed.records : []);
  } catch {
    return [];
  }
}

export function saveMaintenanceRecords(records, storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return false;
    store.setItem(MAINT_STORAGE_KEY, JSON.stringify(Array.isArray(records) ? records : []));
    return true;
  } catch {
    return false;
  }
}

export function normalizeMaintenanceRecord(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const rtype = String(raw.type || '').trim().toLowerCase();
  const type = MAINTENANCE_TYPES.includes(rtype) ? rtype : 'desilting';
  const phaseRaw = String(raw.monsoon_phase || raw.phase || '').trim().toLowerCase();
  const monsoon_phase = phaseRaw === 'post-monsoon' ? 'post-monsoon' : 'pre-monsoon';
  const dateStr = String(raw.date || '').trim();
  const date = /^\d{4}-\d{2}-\d{2}/.test(dateStr) ? dateStr.slice(0, 10) : '';
  return {
    id: String(raw.id || `MAINT_${Date.now()}_${idx}`),
    drain_id: String(raw.drain_id || '').trim(),
    ward: String(raw.ward || '').trim(),
    type,
    date,
    inspector: String(raw.inspector || '').trim(),
    before_condition: String(raw.before_condition || '').trim(),
    after_condition: String(raw.after_condition || '').trim(),
    monsoon_phase,
    notes: String(raw.notes || '').trim(),
  };
}

export function maintenanceRecordsToCsv(records) {
  const cols = [
    'id', 'drain_id', 'ward', 'type', 'date', 'inspector',
    'before_condition', 'after_condition', 'monsoon_phase', 'notes',
  ];
  const cell = v => {
    const s = v == null ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [cols.join(',')];
  for (const r of (records || [])) {
    rows.push(cols.map(c => cell(r?.[c] ?? '')).join(','));
  }
  return rows.join('\n') + '\n';
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQ = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

export function parseMaintenanceImport(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return [];
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed);
    const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.records) ? parsed.records : []);
    return arr.map((r, i) => normalizeMaintenanceRecord(r, i)).filter(Boolean);
  }
  const lines = trimmed.split(/\r?\n/).filter(l => l.trim().length > 0);
  if (lines.length < 2) return [];
  const header = splitCsvLine(lines[0]).map(h => h.trim());
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitCsvLine(lines[i]);
    const obj = {};
    header.forEach((h, j) => { obj[h] = vals[j] ?? ''; });
    const rec = normalizeMaintenanceRecord(obj, i);
    if (rec && (rec.drain_id || rec.ward || rec.date || rec.inspector)) out.push(rec);
  }
  return out;
}

export function buildWardReportedBlockages(wardsFC) {
  const out = [];
  for (const f of (wardsFC?.features || [])) {
    const p = f.properties || {};
    const auditBnecks = Number(p.audit_bottlenecks ?? 0);
    const waterOnly = Number(p.water_only_complaints ?? 0);
    const drainComp = Number(p.drain_complaints ?? 0);
    const lakeComp = Number(p.lake_complaints ?? 0);
    const combinedComplaints = Number(p.water_complaints ?? (waterOnly + drainComp + lakeComp));
    const totalReports = auditBnecks + combinedComplaints;
    if (!p.in_vrishabhavati && totalReports === 0) continue;
    out.push({
      ward: p.name || `Ward ${p.ward_id || ''}`,
      ward_id: p.ward_id || '',
      ward_key: normWardKey(p.name),
      audit_bottlenecks: auditBnecks,
      audit_bottlenecks_high: Number(p.audit_bottlenecks_high ?? 0),
      water_only_complaints: waterOnly,
      drain_complaints: drainComp,
      lake_complaints: lakeComp,
      water_drain_lake_complaints: combinedComplaints,
      reported_blockages_total: totalReports,
      complaint_period: p.complaint_period || 'Jan-Jun 2025',
    });
  }
  out.sort((a, b) => (b.reported_blockages_total - a.reported_blockages_total) || a.ward.localeCompare(b.ward));
  return out;
}

export function computeReachCriticalityMap(casc, graphOrNull = null, baseOpts = {}) {
  const graph = graphOrNull || buildCascadeGraph(casc);
  const simOpts = { rainMm: 90, ...baseOpts };
  const baseSim = runWaterBalance(casc, graph, { ...simOpts, blockId: null });
  const deltaByReach = new Map();
  for (const n of (casc?.nodes || [])) {
    const blockedSim = runWaterBalance(casc, graph, { ...simOpts, blockId: n.id });
    const deltaML = Math.max(0, blockedSim.totalOverflowML - baseSim.totalOverflowML);
    deltaByReach.set(String(n.id), round2(deltaML));
  }
  return { baseOverflowML: round2(baseSim.totalOverflowML), deltaByReach };
}

function diffDaysISO(earlierDateStr, laterDateStr) {
  const t1 = Date.parse(`${earlierDateStr}T00:00:00Z`);
  const t2 = Date.parse(`${laterDateStr}T00:00:00Z`);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return null;
  return Math.max(1, Math.round((t2 - t1) / 86400000));
}

export function computeInspectionPriority(segments, opts = {}) {
  const {
    criticalityByReach = null,
    wardsFC = null,
    records = [],
    assumptions = null,
    referenceDate = '2025-07-01',
  } = opts;

  const a = toAssumptionsMap(assumptions);
  const unknownMaxDefault = Number(a.inspection_unknown_max_days ?? 730);
  const preInterval = Number(a.inspection_interval_pre_monsoon_days ?? 180);

  // Build ward complaints lookup by normalized ward name
  const wardReportsByKey = new Map();
  for (const w of buildWardReportedBlockages(wardsFC)) {
    wardReportsByKey.set(w.ward_key, w.water_drain_lake_complaints);
  }

  // Latest local maintenance date per drain_id
  const latestLogByDrain = new Map();
  for (const raw of (records || [])) {
    const rec = normalizeMaintenanceRecord(raw);
    if (!rec || !rec.drain_id || !rec.date) continue;
    const prev = latestLogByDrain.get(rec.drain_id);
    if (!prev || rec.date > prev.date) latestLogByDrain.set(rec.drain_id, rec);
  }

  // First pass: find max known elapsed days so unknown strictly counts as the maximum
  let maxKnownDays = 0;
  const enriched = (segments || []).map(seg => {
    const id = String(seg.id || '');
    const log = latestLogByDrain.get(id);
    const inspDate = log?.date || seg.last_inspected || null;
    const knownDays = inspDate ? diffDaysISO(String(inspDate).slice(0, 10), referenceDate) : null;
    if (knownDays != null && knownDays > maxKnownDays) maxKnownDays = knownDays;
    return { seg, inspDate, knownDays, log };
  });
  const unknownMaxDays = Math.max(maxKnownDays, unknownMaxDefault);

  let noInspectionCount = 0;
  let overdueCount = 0;
  let dueCount = 0;

  const ranked = enriched.map(({ seg, inspDate, knownDays, log }) => {
    const id = String(seg.id || '');
    const rid = seg.reach_id != null ? String(seg.reach_id) : '';
    const critML = seg.criticality_ml != null
      ? Math.max(0, Number(seg.criticality_ml))
      : Number(criticalityByReach instanceof Map
        ? (criticalityByReach.get(rid) ?? 0)
        : (criticalityByReach?.[rid] ?? 0));

    const healthIdx = Math.max(0, Math.min(1, Number(seg.health_index ?? 0)));
    const conditionFactor = round3(0.2 + healthIdx);

    const bnecks = Number(seg.bottlenecks_count ?? seg.bottlenecks ?? 0);
    let wardComplaints = 0;
    if (seg.ward_complaints != null) {
      wardComplaints = Number(seg.ward_complaints);
    } else {
      const wardList = Array.isArray(seg.wards) ? seg.wards : String(seg.ward || '').split(',');
      for (const wn of wardList) {
        const wk = normWardKey(wn);
        if (wk && wardReportsByKey.has(wk)) {
          wardComplaints = Math.max(wardComplaints, wardReportsByKey.get(wk));
        }
      }
    }
    const reportsTotal = bnecks + wardComplaints;
    const reportsFactor = 1 + reportsTotal;

    const isUnknown = knownDays == null;
    if (isUnknown) noInspectionCount++;
    const daysSince = isUnknown ? unknownMaxDays : knownDays;
    const daysFactor = round3(daysSince / 365);

    let dueFlag = 'ok';
    if (isUnknown || daysSince >= preInterval) {
      dueFlag = 'overdue';
      overdueCount++;
    } else if (daysSince >= Math.round(0.75 * preInterval)) {
      dueFlag = 'due';
      dueCount++;
    }

    const priorityScore = round2(critML * conditionFactor * reportsFactor * daysFactor);
    return {
      id,
      name: seg.name || id,
      ward: seg.ward || 'not in our data',
      reach_id: seg.reach_id ?? null,
      criticality_ml: round2(critML),
      health_index: round3(healthIdx),
      condition_factor: conditionFactor,
      audit_bottlenecks: bnecks,
      ward_complaints: wardComplaints,
      reports_total: reportsTotal,
      reports_factor: reportsFactor,
      last_inspection_date: inspDate,
      last_maintenance_type: log?.type || null,
      days_since_inspection: daysSince,
      days_factor: daysFactor,
      is_unknown_inspection: isUnknown,
      due_flag: dueFlag,
      priority_score: priorityScore,
    };
  });

  ranked.sort((a, b) => (b.priority_score - a.priority_score) || a.id.localeCompare(b.id));

  return {
    ranked,
    top20: ranked.slice(0, 20),
    totalSegments: ranked.length,
    noInspectionCount,
    overdueCount,
    dueCount,
    unknownMaxDays,
  };
}
