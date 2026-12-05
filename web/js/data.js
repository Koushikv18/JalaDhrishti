// Loads and caches files from web/data/. Failed loads are evicted so callers can retry cleanly.
const cache = new Map();

export function loadJSON(path) {
  if (!cache.has(path)) {
    const p = fetch(`data/${path}`)
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(val => {
        if (val == null) cache.delete(path);
        return val;
      });
    cache.set(path, p);
  }
  return cache.get(path);
}

export function clearLoadCache() { cache.clear(); }

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmt = (v, d = 0) => (v == null || Number.isNaN(v) ? '–' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: d }));
export const pl = (n, one, many) => (Number(n) === 1 ? one : many);
export const normWardName = s => String(s || '').toLowerCase().replace(/^\d+\s*-\s*/, '').replace(/\bward\b/g, '').replace(/[^a-z0-9\u0c80-\u0cff]+/g, ' ').trim();
export const stripWardNum = s => String(s || '').replace(/^\d+\s*-\s*/, '').trim();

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

function ringCentroid(ring) {
  let area = 0, cx = 0, cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x0, y0] = ring[j], [x1, y1] = ring[i];
    const cr = x0 * y1 - x1 * y0;
    area += cr;
    cx += (x0 + x1) * cr;
    cy += (y0 + y1) * cr;
  }
  if (Math.abs(area) < 1e-12) return ring[0] || [77.5, 12.95];
  return [cx / (3 * area), cy / (3 * area)];
}

export function interiorPoint(geom) {
  if (!geom) return [77.5, 12.95];
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon') return geomCentre(geom);

  const rings = geom.type === 'Polygon'
    ? [geom.coordinates[0]]
    : geom.coordinates.map(p => p[0]);
  // Pick outer ring with largest bounding-box area
  let outer = rings[0], bestSpan = -1;
  for (const r of rings) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of r) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    const sp = (x1 - x0) * (y1 - y0);
    if (sp > bestSpan) { bestSpan = sp; outer = r; }
  }

  const cen = ringCentroid(outer);
  if (ptInGeom(cen, geom)) return cen;

  let yMin = Infinity, yMax = -Infinity;
  for (const [, y] of outer) { if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
  for (const frac of [0.5, 0.35, 0.65, 0.22, 0.78, 0.12, 0.88]) {
    const y = yMin + (yMax - yMin) * frac;
    const xs = [];
    for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
      const [xi, yi] = outer[i], [xj, yj] = outer[j];
      if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) / ((yj - yi) || 1e-12)) * (xj - xi));
    }
    xs.sort((a, b) => a - b);
    let bestPt = null, bestW = -1;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const w = xs[k + 1] - xs[k];
      const mx = (xs[k] + xs[k + 1]) / 2;
      if (w > bestW && ptInGeom([mx, y], geom)) { bestW = w; bestPt = [mx, y]; }
    }
    if (bestPt) return bestPt;
  }
  return outer[0] || geomCentre(geom);
}

const KN_ALIASES = [
  ['ಕೆಂಗೇರಿ', 'kengeri'],
  ['ರಾಜಾಜಿನಗರ', 'rajajinagara'],
  ['ಪೀಣ್ಯ', 'peenya'],
  ['ಚಿಕ್ಕಲ್ಲಸಂದ್ರ', 'chikkalasandra'],
  ['ಚಿಕ್ಕಲಸಂದ್ರ', 'chikkalasandra'],
  ['ನಾಯಂಡಹಳ್ಳಿ', 'nayanda halli'],
  ['ಉತ್ತರಹಳ್ಳಿ', 'uttarahalli'],
  ['ವಸಂತಪುರ', 'vasanthapura'],
  ['ಹೆಮ್ಮಿಗೆಪುರ', 'hemmigepura'],
  ['ಲಗ್ಗೆರೆ', 'laggere'],
  ['ಹೊಸಕೆರೆಹಳ್ಳಿ', 'hosakerehalli'],
  ['ಮೈಸೂರು ರಸ್ತೆ', 'mysore road'],
];

function editDistMax2(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    let rowMin = dp[0];
    for (let j = 1; j <= b.length; j++) {
      const cur = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = cur;
      if (dp[j] < rowMin) rowMin = dp[j];
    }
    if (rowMin > 2) return 99;
  }
  return dp[b.length];
}

export function fuzzyMatchScore(rawQuery, rawTarget) {
  let q = normWardName(rawQuery);
  for (const [kn, en] of KN_ALIASES) if (q.includes(kn)) q = en;
  if (!q || q.length < 2) return 0;
  const full = String(rawTarget || '').toLowerCase();
  const clean = normWardName(rawTarget);
  if (!clean) return 0;
  if (clean === q || full === q) return 100;
  if (clean.startsWith(q)) return 90;
  if (clean.includes(q) || full.includes(q)) return 80;
  const qCompact = q.replace(/\s+/g, '');
  const cCompact = clean.replace(/\s+/g, '');
  if (cCompact.includes(qCompact)) return 75;
  if (qCompact.length >= 4) {
    for (const tok of clean.split(/\s+/)) {
      const d = editDistMax2(qCompact, tok);
      if (d <= (qCompact.length >= 7 ? 2 : 1)) return 65 - d * 10;
    }
    const dAll = editDistMax2(qCompact, cCompact);
    if (dAll <= (qCompact.length >= 7 ? 2 : 1)) return 60 - dAll * 10;
  }
  return 0;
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
