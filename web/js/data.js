// Loads and caches files from web/data/. A missing file resolves to null so the app can
// show "not built yet" instead of failing.
const cache = new Map();

export function loadJSON(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(`data/${path}`).then(r => (r.ok ? r.json() : null)).catch(() => null));
  }
  return cache.get(path);
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: d }));

// ---- river / watershed topology (README §5.2) --------------------------------------------
// rivers.geojson reaches carry `id`, `next` (downstream reach, 0/null at the mouth), `ws`,
// `catch_km2`, `up_km2`, `q_mod`. Everything below is derived from those links only.
export function buildTopology(rivers) {
  const byId = new Map(), kids = new Map();
  for (const f of rivers?.features ?? []) byId.set(f.properties.id, f);
  for (const f of byId.values()) {
    const n = f.properties.next;
    if (n && byId.has(n)) { if (!kids.has(n)) kids.set(n, []); kids.get(n).push(f.properties.id); }
  }
  return { byId, kids };
}

// Reaches draining to `id` (inclusive), grouped by hops from `id` so a trace can be drawn outward.
export function upstreamLevels(topo, id) {
  const levels = []; let cur = [id]; const seen = new Set(cur);
  while (cur.length) {
    levels.push(cur); const nxt = [];
    for (const r of cur) for (const k of topo.kids.get(r) ?? []) if (!seen.has(k)) { seen.add(k); nxt.push(k); }
    cur = nxt;
  }
  return levels;
}

// Chain of reaches from `id` (inclusive) down to the mouth.
export function downstreamIds(topo, id) {
  const out = []; const seen = new Set(); let cur = id;
  while (cur && topo.byId.has(cur) && !seen.has(cur)) { seen.add(cur); out.push(cur); cur = topo.byId.get(cur).properties.next; }
  return out;
}

export const lineFC = (topo, ids) => ({ type: 'FeatureCollection', features: ids.map(i => topo.byId.get(i)).filter(Boolean) });

// Watershed weighting: weight(w) = sum catchment of the upstream reaches in w / sum catchment of
// all reaches in w, capped at 1. Area statistics then use area(w) * weight(w).
export function weightedStats(topo, upIds, zonal) {
  const up = new Set(upIds), tot = new Map(), got = new Map();
  for (const f of topo.byId.values()) {
    const { ws, catch_km2: c = 0, id } = f.properties;
    tot.set(ws, (tot.get(ws) ?? 0) + c);
    if (up.has(id)) got.set(ws, (got.get(ws) ?? 0) + c);
  }
  const W = zonal?.watersheds ?? {};
  let area = 0, rainA = 0, rainSum = 0, elevSum = 0, elevA = 0, pop = 0, crop = 0, cropA = 0, lo = Infinity, hi = -Infinity;
  const inside = [];
  for (const [ws, g] of got) {
    const z = W[ws]; if (!z || !tot.get(ws)) continue;
    const w = Math.min(1, g / tot.get(ws)), a = (z.area_km2 ?? 0) * w;
    area += a; if (w > 0.05) inside.push(ws);
    if (z.rain?.normal != null) { rainSum += z.rain.normal * a; rainA += a; }
    if (z.elev?.mean != null) { elevSum += z.elev.mean * a; elevA += a; lo = Math.min(lo, z.elev.min); hi = Math.max(hi, z.elev.max); }
    if (typeof z.pop === 'number') pop += z.pop * w;
    const cr = z.lc?.['40']; if (cr != null) { crop += cr * a; cropA += a; }
  }
  return {
    area_km2: area || null, rain_normal_mm: rainA ? rainSum / rainA : null, elev_mean_m: elevA ? elevSum / elevA : null,
    elev_range_m: Number.isFinite(lo) ? [lo, hi] : null, population: pop || null, cropland_pct: cropA ? 100 * crop / cropA : null, watersheds: inside,
  };
}

// Watersheds drain through `next` links (0 at the outlet), so "everything upstream" of one is a
// breadth-first walk over the reversed links.
export function upstreamWatersheds(wsFC, id) {
  const kids = new Map();
  for (const f of wsFC?.features ?? []) { const n = f.properties.next; if (n) { if (!kids.has(n)) kids.set(n, []); kids.get(n).push(f.properties.id); } }
  const out = [id], seen = new Set(out);
  for (let i = 0; i < out.length; i++) for (const k of kids.get(out[i]) ?? []) if (!seen.has(k)) { seen.add(k); out.push(k); }
  return out;
}
