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
