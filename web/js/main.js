import { loadJSON, esc } from './data.js';
import { LAYERS, THEMES, RASTERS, addLayer, layerIds, setOpacity } from './layers.js';
import { renderStory, stopStory } from './story.js';
import { renderReview, featureCard, destroyCharts } from './panels.js';
import { initTrace, clearTrace, traceReach, selectArea } from './explorer.js';

const BOUNDS = [[73.999, 15.741], [75.85, 16.454]]; // Ghataprabha basin extent
const panel = document.getElementById('panel');
const note = document.getElementById('map-note');
const loaded = new Map(); // layer id -> GeoJSON
const state = { view: 'journey', chapter: 0 };
let story = null;

const map = new maplibregl.Map({
  container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
  canvasContextAttributes: { preserveDrawingBuffer: true }, bounds: BOUNDS, fitBoundsOptions: { padding: 30 }, attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new maplibregl.FullscreenControl(), 'bottom-left');

const api = {
  state,
  map,
  available: id => loaded.has(id),
  setScene(ids, cam) {
    for (const L of LAYERS) if (loaded.has(L.id)) vis(L, ids.includes(L.id));
    syncPanel();
    // Each scene frames the whole basin (the journey moves the camera, so pitch/bearing alone is not enough).
    if (cam) map.fitBounds(BOUNDS, { padding: 30, ...cam, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 });
  },
};

const vis = (L, on) => layerIds(L).forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));

map.on('load', async () => {
  map.addSource('esri', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Esri World Imagery' });
  map.addLayer({ id: 'esri', type: 'raster', source: 'esri', layout: { visibility: 'none' } });
  const results = await Promise.all(LAYERS.map(async L => [L, await loadJSON(L.file)]));
  for (const [L, data] of results) if (data) { loaded.set(L.id, data); addLayer(map, L, data); }
  if (!loaded.size) {
    note.hidden = false;
    note.innerHTML = 'No map layers in <code>web/data/</code> yet. Run <code>pipeline/run_all.sh</code> to build them. Rainfall charts and Data Review already work.';
  }
  initTrace(map);
  wireInteractions();
  buildLayerPanel();
  setView('journey');
});

// ---- views -----------------------------------------------------------------------------
function setView(v) {
  state.view = v;
  stopStory(); destroyCharts(); story = null; clearTrace(map);
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'journey') { story = api; renderStory(panel, api); }
  else if (v === 'explorer') {
    api.setScene(LAYERS.filter(L => L.on).map(L => L.id), { pitch: 0, bearing: 0 });
    panel.innerHTML = `<h2>Explorer</h2><p>Switch layers on and off with the <b>Layers</b> button, then click a feature on the map for its details.</p>
      <p><b>Click a river reach</b> to trace everything upstream (amber) and the path down to the Krishna (red). <b>Click a watershed or sub-basin</b> (switch the layer on first) and tick <i>Include everything upstream</i> to select its whole contributing area.</p>`;
  } else if (v === 'review') { api.setScene(['rain_stations', 'basin'], { pitch: 0, bearing: 0 }); renderReview(panel); }
  else renderSources();
}
document.getElementById('nav').onclick = e => e.target.dataset.view && setView(e.target.dataset.view);
addEventListener('keydown', e => { if (state.view === 'journey' && story?.keys && !/INPUT|TEXTAREA/.test(e.target.tagName)) story.keys(e); });

async function renderSources() {
  const v = await loadJSON('validation.json');
  const rows = v ? (Array.isArray(v) ? v : Object.entries(v).map(([k, x]) => ({ check: k, ...(typeof x === 'object' ? x : { result: x }) }))) : null;
  panel.innerHTML = `<h2>Sources</h2>
    <p>Every layer carries a provenance badge so measured data is not mistaken for an estimate.</p>
    <p>${['Observed', 'Derived', 'Estimated', 'Modelled', 'Reference'].map(b => `<span class="badge ${b}">${b}</span>`).join(' ')}</p>
    <div class="notice">No water balance is attempted: rain and reservoir figures are shown, but runoff, consumption and outflow are not modelled.</div>
    <details open><summary>Karnataka observations</summary><div>KWRIS daily rainfall 1991–2025 (30 gauges); NWDP reservoir, discharge and groundwater series.</div></details>
    <details><summary>Official Government of India reference data</summary><div>India-WRIS basin outline and irrigation command areas; NRLD dams; CWC bulletins.</div></details>
    <details><summary>Global geospatial data</summary><div>HydroBASINS and HydroRIVERS, Copernicus DEM, ESA WorldCover, CHIRPS rainfall, WorldPop, OpenStreetMap, geoBoundaries.</div></details>
    <details open><summary>Cross-checks</summary><div>${rows ? `<table><tbody>${rows.map(r => `<tr><td>${esc(r.check ?? r.name ?? r.id ?? '')}</td><td>${esc(r.result ?? r.status ?? r.detail ?? JSON.stringify(r))}</td></tr>`).join('')}</tbody></table>` : '<span class="muted">validation.json not built yet (pipeline step 08).</span>'}</div></details>
    <details><summary>Raster layers not yet available</summary><div>${RASTERS.map(esc).join(', ')}. These come from pipeline step 04.</div></details>
    <details><summary>KWRIS API status</summary><div>Credentials are read from <code>KWRIS_USER</code> and <code>KWRIS_PASSWORD</code>; new ones are needed from ACIWRM (kwris.helpdesk@aciwrm.org).</div></details>`;
}

// ---- layer panel -------------------------------------------------------------------------
function buildLayerPanel() {
  const box = document.getElementById('layer-panel');
  box.innerHTML = `<label class="lrow"><input type="radio" name="base" value="map" checked> Map</label>
    <label class="lrow"><input type="radio" name="base" value="sat"> Satellite</label>` +
    THEMES.map(t => `<div class="theme">${t}</div>` + LAYERS.filter(L => L.theme === t).map(L => {
      const ok = loaded.has(L.id);
      return `<div class="lrow ${ok ? '' : 'off'}" data-id="${L.id}"><input type="checkbox" ${ok ? '' : 'disabled'} ${ok && map.getLayoutProperty(L.id, 'visibility') === 'visible' ? 'checked' : ''}>
        <span>${esc(L.name)}</span><span class="badge ${L.prov}">${L.prov}</span>
        ${ok ? '<input type="range" min="0" max="1" step="0.05" value="1" aria-label="Opacity">' : '<small>not built</small>'}</div>`;
    }).join('')).join('');
  box.onchange = e => {
    if (e.target.name === 'base') { map.setLayoutProperty('esri', 'visibility', e.target.value === 'sat' ? 'visible' : 'none'); return; }
    const row = e.target.closest('.lrow'); const L = LAYERS.find(x => x.id === row?.dataset.id);
    if (L && e.target.type === 'checkbox') vis(L, e.target.checked);
  };
  box.oninput = e => { const row = e.target.closest('.lrow'); const L = LAYERS.find(x => x.id === row?.dataset.id); if (L && e.target.type === 'range') setOpacity(map, L, +e.target.value); };
}
function syncPanel() {
  document.querySelectorAll('#layer-panel .lrow[data-id] input[type=checkbox]').forEach(cb => {
    const id = cb.closest('.lrow').dataset.id; if (loaded.has(id)) cb.checked = map.getLayoutProperty(id, 'visibility') === 'visible';
  });
}
const lb = document.getElementById('layers-btn'), lp = document.getElementById('layer-panel');
lb.onclick = () => { lp.hidden = !lp.hidden; lb.setAttribute('aria-expanded', String(!lp.hidden)); };

// ---- map interaction -----------------------------------------------------------------------
function wireInteractions() {
  const ids = LAYERS.filter(L => loaded.has(L.id)).map(L => L.id);
  map.on('click', e => {
    if (state.view === 'journey') return;
    const live = ids.filter(id => map.getLayoutProperty(id, 'visibility') === 'visible');
    // Thin river lines are hard to hit: give them a few pixels of tolerance and priority.
    const pad = 6, box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
    const river = live.includes('rivers') && state.view === 'explorer' ? map.queryRenderedFeatures(box, { layers: ['rivers'] })[0] : null;
    if (river) { traceReach(map, river.properties, panel); return; }
    const hit = map.queryRenderedFeatures(e.point, { layers: live })[0];
    if (!hit) return;
    if (state.view === 'explorer' && (hit.layer.id === 'watersheds' || hit.layer.id === 'subbasins')) { selectArea(map, hit.layer.id, hit.properties, panel); return; }
    panel.innerHTML = featureCard(LAYERS.find(x => x.id === hit.layer.id), hit.properties);
  });
  ids.forEach(id => { map.on('mouseenter', id, () => (map.getCanvas().style.cursor = 'pointer')); map.on('mouseleave', id, () => (map.getCanvas().style.cursor = '')); });
}

// ---- search ----------------------------------------------------------------------------------
const search = document.getElementById('search'), res = document.getElementById('search-results');
function centre(g) {
  const pts = []; (function walk(c) { typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk); })(g.coordinates);
  return [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
}
search.oninput = () => {
  const q = search.value.trim().toLowerCase(); res.innerHTML = '';
  if (q.length < 2) { res.hidden = true; return; }
  const hits = [];
  for (const L of LAYERS) for (const f of loaded.get(L.id)?.features ?? []) {
    const n = f.properties?.name || f.properties?.Name;
    if (n && String(n).toLowerCase().includes(q)) hits.push({ n, L, f });
    if (hits.length >= 12) break;
  }
  res.hidden = false;
  res.innerHTML = hits.length ? hits.map((h, i) => `<li data-i="${i}">${esc(h.n)} <small>${esc(h.L.name)}</small></li>`).join('') : '<li><small>No matches in the loaded layers</small></li>';
  res.onclick = e => { const li = e.target.closest('li[data-i]'); if (!li) return; const h = hits[+li.dataset.i]; map.flyTo({ center: centre(h.f.geometry), zoom: 11 }); res.hidden = true; };
};

document.getElementById('whole').onclick = () => map.fitBounds(BOUNDS, { padding: 30, pitch: 0, bearing: 0 });
document.getElementById('shot').onclick = () => map.once('idle', () => { const a = document.createElement('a'); a.download = 'jaladrishti-map.png'; a.href = map.getCanvas().toDataURL('image/png'); a.click(); }) && map.triggerRepaint();
