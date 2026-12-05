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

// ---- river / watershed topology (README §5.2) ------------------------------------------------
// rivers.geojson reaches carry id, next (0 = mouth), catch_km2, up_km2, ws; watersheds carry id, next.
export function buildTopology(rivers, watersheds) {
  const reach = new Map(), kids = new Map(), wsKids = new Map(), ws = new Map();
  for (const f of rivers?.features ?? []) { reach.set(f.properties.id, f); if (f.properties.next) (kids.get(f.properties.next) ?? kids.set(f.properties.next, []).get(f.properties.next)).push(f.properties.id); }
  for (const f of watersheds?.features ?? []) { ws.set(f.properties.id, f); if (f.properties.next) (wsKids.get(f.properties.next) ?? wsKids.set(f.properties.next, []).get(f.properties.next)).push(f.properties.id); }
  const bfs = (start, children) => { // [{id, depth}] including the start, nearest first
    const out = [], seen = new Set([start]); let layer = [start], depth = 0;
    while (layer.length) { const nxt = []; for (const id of layer) { out.push({ id, depth }); for (const k of children.get(id) ?? []) if (!seen.has(k)) { seen.add(k); nxt.push(k); } } layer = nxt; depth++; }
    return out;
  };
  const down = (id, map) => { const out = [], seen = new Set(); while (id && map.has(id) && !seen.has(id)) { seen.add(id); out.push(id); id = map.get(id).properties.next; } return out; };
  return {
    reach, ws,
    upstreamReaches: id => bfs(id, kids),
    downstreamReaches: id => down(id, reach),
    upstreamWatersheds: id => bfs(id, wsKids),
    // Each watershed is weighted by how much of it drains to the clicked reach:
    // sum(local catchment of upstream reaches in w) / sum(local catchment of all reaches in w), capped at 1.
    weights(id) {
      const tot = new Map(), up = new Map(), upIds = new Set(bfs(id, kids).map(x => x.id));
      for (const f of reach.values()) { const p = f.properties; if (p.ws == null) continue; tot.set(p.ws, (tot.get(p.ws) ?? 0) + (p.catch_km2 ?? 0)); if (upIds.has(p.id)) up.set(p.ws, (up.get(p.ws) ?? 0) + (p.catch_km2 ?? 0)); }
      return [...up].map(([w, s]) => ({ ws: w, weight: Math.min(1, tot.get(w) ? s / tot.get(w) : 0) }));
    },
  };
}
