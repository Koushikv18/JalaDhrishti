// Grounded context builder, deterministic work_type classifier, and proxy client for the JalaDrishti AI advisor.
// Zero API keys or secret strings live anywhere in this file or under web/.
import { buildOfflineFallback, FALLBACK_BANNER } from './advisor_fallback.js';

export const MAX_CONTEXT_BYTES = 6000;
export const MAX_CHAT_HISTORY = 6;

let staticHostOffline = false;

export function resetAdvisorTransportCache() {
  staticHostOffline = false;
}

export function classifyWorkType(pt = {}) {
  if ((pt.encroached_edge_share ?? 0) > 0.3 || pt.type === 'encroachment_removal') {
    return 'encroachment_removal';
  }
  if (pt.type === 'lake_restoration' || ((pt.lost_lake_ha ?? 0) > 0 && (pt.bottlenecks ?? 0) === 0)) {
    return 'lake_rejuvenation';
  }
  if (pt.type === 'bottleneck_clearing' || (pt.bottlenecks ?? 0) > 0) {
    return 'maintenance';
  }
  if (pt.connectivity_gap || pt.blocked) {
    return 'connectivity_repair';
  }
  if ((pt.overflow_ml ?? 0) > 0 && (pt.bottlenecks ?? 0) === 0 && pt.data_confidence !== 'low' && pt.has_audit_data !== false) {
    return 'capacity_restoration';
  }
  if (pt.data_confidence === 'low' || pt.has_audit_data === false) {
    return 'monitoring';
  }
  return 'monitoring';
}

export function fitContextUnderBudget(ctx, maxBytes = MAX_CONTEXT_BYTES) {
  const clone = JSON.parse(JSON.stringify(ctx));
  const size = obj => new TextEncoder().encode(JSON.stringify(obj)).length;
  if (size(clone) <= maxBytes) return clone;

  if (Array.isArray(clone.problem_points)) {
    while (clone.problem_points.length > 1 && size(clone) > maxBytes) {
      clone.problem_points.pop();
    }
  }
  if (Array.isArray(clone.reasons) && clone.reasons.length > 2 && size(clone) > maxBytes) {
    clone.reasons = clone.reasons.slice(0, 2);
  }
  if (clone.description && clone.description.length > 120 && size(clone) > maxBytes) {
    clone.description = clone.description.slice(0, 120);
  }
  return clone;
}

const r1 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null);
const r2 = v => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null);

export function buildAuthorityContext({
  rainMm = 90,
  depthM = 1.0,
  blockId = null,
  forecastMeta = null,
  sim = null,
  nodes = [],
  plan = null,
  ranked = [],
  encroachShareByReach = new Map(),
  labelFn = null,
} = {}) {
  const nodeById = new Map(nodes.map(n => [n.id, n]));
  const nameOf = n => (labelFn ? labelFn(n) : `${n.name || 'Reach'} (${n.id})`);

  const makePointFromReach = (nid, overrides = {}) => {
    const n = nodeById.get(nid) || {};
    const locM3 = sim?.localM3?.get(nid) || 0;
    const storM3 = sim?.storedM3?.get(nid) || 0;
    const capM3 = sim?.capacityM3?.get(nid) || 0;
    const ovM3 = sim?.overflowM3?.get(nid) || 0;
    const routedM3 = sim?.routedM3?.get(nid) || 0;
    const encShare = r2(encroachShareByReach?.get?.(nid) ?? n.encroached_edge_share ?? 0) ?? 0;
    const dataConf = n.has_audit_data === false ? 'low' : 'audited';

    const rawPt = {
      id: overrides.id || `reach_${nid}`,
      reach: nid,
      reach_or_location: overrides.reach_or_location || nameOf(n),
      ward: (n.wards && n.wards[0]) || 'not in our data',
      type: overrides.type || null,
      inflow_ml: r1((routedM3 + storM3) / 1000) ?? r1(locM3 / 1000),
      storage_used_ml: r1(storM3 / 1000),
      capacity_ml: r1(capM3 / 1000),
      overflow_ml: r1(ovM3 / 1000),
      bottlenecks: n.bottlenecks ?? 0,
      lost_lake_ha: r2(n.lost_lake_ha ?? 0),
      encroached_edge_share: encShare,
      data_confidence: dataConf,
      has_audit_data: n.has_audit_data !== false,
      blocked: blockId != null && Number(blockId) === Number(nid),
      plan_avoided_ml: overrides.plan_avoided_ml ?? null,
      downstream_increase_ml: overrides.downstream_increase_ml ?? null,
      prerequisite: overrides.prerequisite ?? null,
    };

    rawPt.work_type = classifyWorkType(rawPt);
    return rawPt;
  };

  const points = [];
  const seenKeys = new Set();

  for (const a of (plan?.actions || []).slice(0, 4)) {
    const key = `${a.type}:${a.reach}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    points.push(makePointFromReach(a.reach, {
      id: a.id,
      reach_or_location: `${a.name}`,
      type: a.type,
      plan_avoided_ml: r1(a.overflow_avoided_ML),
      downstream_increase_ml: r1(a.downstream_increase_ML),
      prerequisite: a.downstream_increase_ML > 0 ? 'Downstream pinches need widening alongside this fix' : null,
    }));
  }

  if (points.length < 4 && ranked?.length) {
    for (const r of ranked.slice(0, 4)) {
      const t = r.kind === 'restore' ? 'lake_restoration' : r.kind === 'clear' ? 'bottleneck_clearing' : null;
      const key = `${t || 'reach'}:${r.nodeId}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      points.push(makePointFromReach(r.nodeId, {
        id: r.key,
        reach_or_location: r.label,
        type: t,
        plan_avoided_ml: r.storedML > 0 ? r1(r.storedML) : null,
      }));
      if (points.length >= 5) break;
    }
  }

  if (points.length < 4 && sim?.overflowM3) {
    const byOv = [...nodes].sort((a, b) => (sim.overflowM3.get(b.id) || 0) - (sim.overflowM3.get(a.id) || 0));
    for (const n of byOv) {
      if (points.length >= 5) break;
      if (seenKeys.has(`reach:${n.id}`)) continue;
      seenKeys.add(`reach:${n.id}`);
      points.push(makePointFromReach(n.id));
    }
  }

  if (points.length < 4 && nodes.length) {
    const byStress = [...nodes].sort((a, b) => ((b.bottlenecks || 0) + (b.lost_lakes || 0)) - ((a.bottlenecks || 0) + (a.lost_lakes || 0)));
    for (const n of byStress) {
      if (points.length >= 5) break;
      if (seenKeys.has(`reach:${n.id}`) || seenKeys.has(`bottleneck_clearing:${n.id}`) || seenKeys.has(`lake_restoration:${n.id}`)) continue;
      seenKeys.add(`reach:${n.id}`);
      points.push(makePointFromReach(n.id));
    }
  }

  const focusNode = blockId ? nodeById.get(Number(blockId)) : (points[0] ? nodeById.get(points[0].reach) : nodes[0]);
  const selected_reach = focusNode ? makePointFromReach(focusNode.id) : null;

  const ctx = {
    scenario: {
      rain_mm: r1(rainMm),
      forecast_used: Boolean(forecastMeta && !forecastMeta.error),
      forecast_tomorrow_mm: forecastMeta && !forecastMeta.error ? r1(rainMm) : null,
      lake_depth_m: r1(depthM),
      total_overflow_ml: r1(sim?.totalOverflowML),
      plan_avoided_ml: plan ? r1(plan.overflowAvoidedML) : null,
    },
    selected_reach,
    problem_points: points.slice(0, 5),
  };

  return fitContextUnderBudget(ctx);
}

export function buildCitizenContext({
  lat = null,
  lon = null,
  issueType = 'Blocked drain',
  description = '',
  floodingNow = false,
  nearest = {},
  rainMm = null,
  directoryEntries = [],
} = {}) {
  const ctx = {
    issue_type: String(issueType || 'Blocked drain'),
    flooding_now: Boolean(floodingNow || String(issueType).toLowerCase().includes('flooding now')),
    description: String(description || '').slice(0, 300),
    rainfall_mm_day: rainMm != null ? r1(rainMm) : null,
    location: {
      lat: lat != null ? Math.round(lat * 10000) / 10000 : null,
      lon: lon != null ? Math.round(lon * 10000) / 10000 : null,
      ward: nearest.ward || 'not in our data',
      subbasin: nearest.subbasin || 'not in our data',
      nearest_drain: nearest.drain || 'not in our data',
      nearest_drain_m: nearest.drainM ?? null,
      nearest_lake: nearest.lake || 'not in our data',
      nearest_lake_m: nearest.lakeM ?? null,
      nearest_flood_spot: nearest.floodSpot || 'not in our data',
      nearest_flood_m: nearest.floodM ?? null,
    },
    escalation_directory: (directoryEntries || []).map(e => ({
      id: e.id,
      name: e.name,
      channel: e.channel,
      number: e.number,
      last_verified: e.last_verified ?? null,
    })),
  };
  return fitContextUnderBudget(ctx);
}

export function buildGovernanceContext(brief) {
  const f = brief?.findings || {};
  const sc = brief?.scorecard || {};
  const points = (brief?.recommended_actions || []).slice(0, 6).map(act => ({
    id: `gov_${act.key}`,
    reach_or_location: act.title,
    ward: 'Vrishabhavati valley',
    work_type: act.work_type || 'monitoring',
    summary_fact: act.finding_link,
    bottlenecks: f.maintenance_gaps?.audit_bottlenecks ?? 0,
    lost_lake_ha: f.retention_potential?.open_area_ha ?? 0,
    overflow_ml: f.retention_potential?.total_storage_ml_placeholder ?? 0,
    data_confidence: 'audited',
  }));
  const ctx = {
    scope: 'stormwater_governance_brief',
    generated_at: brief?.generated_at || null,
    subbasin_scorecard: (sc.rows || []).map(r => ({
      subbasin: r.subbasin,
      segments: r.segments,
      length_km: r.length_km,
      owner_assigned_pct: r.owner_assigned_pct,
      inspected_12m_pct: r.inspected_12m_pct,
    })),
    findings: f,
    problem_points: points,
  };
  return fitContextUnderBudget(ctx);
}

// Strict resident chat context: NEVER sends GPS lat/lon or personal data.
export function buildChatContext({
  wardName = 'Vrishabhavati valley',
  riskTier = 'med',
  riskScore = null,
  reasons = [],
  complaints = null,
  isOutside = false,
  directoryEntries = [],
} = {}) {
  const ctx = {
    ward_name: String(wardName || 'Vrishabhavati valley'),
    is_outside: Boolean(isOutside),
    risk_tier: String(riskTier || 'med'),
    risk_score: riskScore != null && Number.isFinite(Number(riskScore)) ? Number(riskScore) : null,
    reasons: (Array.isArray(reasons) ? reasons : []).slice(0, 4).map(r => String(r).slice(0, 220)),
    complaints_2025: complaints != null && Number.isFinite(Number(complaints)) ? Number(complaints) : null,
    escalation_directory: (directoryEntries || []).map(e => ({
      id: e.id,
      name: e.name,
      channel: e.channel,
      number: e.number,
      last_verified: e.last_verified ?? null,
    })),
  };
  return fitContextUnderBudget(ctx);
}

function defaultEndpoints(kind = 'advise') {
  const fnPath = `/.netlify/functions/${kind}`;
  if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    const localPortUrl = `${window.location.protocol}//${window.location.hostname}:8788/${kind}`;
    return window.location.port === '8788' ? [`/${kind}`, fnPath] : [fnPath, localPortUrl];
  }
  return [fnPath];
}

export async function fetchHealth({ timeoutMs = 2500 } = {}) {
  const endpoints = defaultEndpoints('health');
  for (let i = 0; i < endpoints.length; i++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(endpoints[i], { signal: ctrl.signal });
      clearTimeout(timer);
      if (resp.status === 404 && i < endpoints.length - 1) continue;
      if (!resp.ok) return null;
      const data = await resp.json().catch(() => null);
      if (data && data.ok) return data;
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}
export async function requestAdvice({
  mode,
  context,
  question = '',
  history = [],
  language = 'en',
  endpointOverride = null,
  timeoutMs = 15000,
  signal = null,
  forceRetry = false,
} = {}) {
  if (staticHostOffline && !forceRetry && !endpointOverride) {
    return {
      ...buildOfflineFallback({ mode, context, question, language }),
      staticOfflineNotice: true,
    };
  }

  const endpoints = endpointOverride ? [endpointOverride] : defaultEndpoints('advise');
  const trimmedHistory = Array.isArray(history) ? history.slice(-MAX_CHAT_HISTORY) : [];
  const body = JSON.stringify({ mode, context, question, history: trimmedHistory, language });
  let lastErr = null;
  let allMissingOrUnreachable = true;

  for (let i = 0; i < endpoints.length; i++) {
    if (signal?.aborted) {
      const abortErr = new Error('Request cancelled');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    const url = endpoints[i];
    const ctrl = new AbortController();
    const onParentAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);

      if (resp.status === 404 && i < endpoints.length - 1) {
        continue;
      }
      if (resp.status !== 404) {
        allMissingOrUnreachable = false;
      }

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.advice) {
        throw new Error(data?.error || `Proxy error (HTTP ${resp.status})`);
      }

      staticHostOffline = false;
      if (data.provider === 'offline') {
        return {
          source: 'fallback',
          provider: 'offline',
          model: data.model || 'offline-template',
          banner: data.banner || FALLBACK_BANNER[language === 'kn' ? 'kn' : 'en'],
          advice: data.advice,
        };
      }
      return {
        source: 'ai',
        provider: data.provider || 'gemini',
        model: data.model || 'gemini',
        advice: data.advice,
      };
    } catch (err) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
      if (signal?.aborted) {
        const abortErr = new Error('Request cancelled');
        abortErr.name = 'AbortError';
        throw abortErr;
      }
      lastErr = err;
      const isTransportMiss = err?.name === 'TypeError' || err?.name === 'AbortError';
      if (!isTransportMiss) {
        allMissingOrUnreachable = false;
      }
      if (i < endpoints.length - 1 && (isTransportMiss || lastErr === err)) {
        continue;
      }
      if (allMissingOrUnreachable && !endpointOverride) {
        staticHostOffline = true;
        return {
          ...buildOfflineFallback({ mode, context, question, language }),
          staticOfflineNotice: true,
        };
      }
      throw err;
    }
  }

  if (allMissingOrUnreachable && !endpointOverride) {
    staticHostOffline = true;
    return {
      ...buildOfflineFallback({ mode, context, question, language }),
      staticOfflineNotice: true,
    };
  }
  throw lastErr || new Error('AI proxy unavailable');
}
