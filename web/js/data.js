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

// ---- spatial nearest-feature helpers for Start here & Explore the map -------------------------
export function havKm(a, b) {
  const r = 6371, rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
}

function ptInRing(pt, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (((yi > pt[1]) !== (yj > pt[1])) && (pt[0] < (xj - xi) * (pt[1] - yi) / ((yj - yi) || 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

export function ptInGeom(pt, geom) {
  if (!geom) return false;
  if (geom.type === 'Polygon') return ptInRing(pt, geom.coordinates[0]);
  if (geom.type === 'MultiPolygon') return geom.coordinates.some(poly => ptInRing(pt, poly[0]));
  return false;
}

export function minDistKm(pt, geom) {
  let best = Infinity;
  const walk = c => {
    if (typeof c[0] === 'number') {
      const d = havKm(pt, c);
      if (d < best) best = d;
    } else {
      for (const x of c) walk(x);
    }
  };
  if (geom?.coordinates) walk(geom.coordinates);
  return best;
}

export function geomCentre(g) {
  const pts = [];
  const walk = c => (typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk));
  if (g?.coordinates) walk(g.coordinates);
  if (!pts.length) return [77.5, 12.95];
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}

export function nearestFeature(pt, fc, checkContain = false) {
  let best = null, bestD = Infinity;
  for (const f of fc?.features ?? []) {
    if (checkContain && ptInGeom(pt, f.geometry)) return { f, distKm: 0, inside: true };
    const d = minDistKm(pt, f.geometry);
    if (d < bestD) { bestD = d; best = f; }
  }
  return best ? { f: best, distKm: bestD, inside: false } : null;
}
