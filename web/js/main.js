import { loadJSON, esc, buildTopology, upstreamLevels, downstreamIds, lineFC, weightedStats, upstreamWatersheds } from './data.js';
import { LAYERS, THEMES, RASTERS, addLayer, layerIds, setOpacity } from './layers.js';
import { renderStory, stopStory } from './story.js';
import { renderReview, featureCard, destroyCharts, reachCard, watershedCard } from './panels.js';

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

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMPTY = { type: 'FeatureCollection', features: [] };
let traceTimer = null, includeUp = false, selected = null;

// Open the page with #debug to reach the map and API from the console (used by tests/e2e.py).
if (location.hash === '#debug') window.jala = { map, state: null };

const api = {
  map, state,
  available: id => loaded.has(id),
  setScene(ids, cam) {
    for (const L of LAYERS) if (loaded.has(L.id)) vis(L, ids.includes(L.id));
    syncPanel();
    if (cam) map.easeTo({ ...cam, duration: reduceMotion ? 0 : 1200 });
  },
};

if (window.jala) window.jala.state = state;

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
  initTraceOverlays();
  wireInteractions();
  buildLayerPanel();
  setView('journey');
});

// ---- views -----------------------------------------------------------------------------
function setView(v) {
  state.view = v;
  stopStory(); destroyCharts(); story = null; clearTrace();
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'journey') { story = api; renderStory(panel, api); }
  else if (v === 'explorer') {
    api.setScene(LAYERS.filter(L => L.on).map(L => L.id), { pitch: 0, bearing: 0 });
    panel.innerHTML = `<h2>Explorer</h2><p>Switch layers on and off with the <b>Layers</b> button, then click a feature on the map. Click a <b>river reach</b> to trace everything upstream (amber) and the path to the Krishna (red), or a <b>watershed</b> for its statistics, optionally including everything upstream.</p><div id="detail"></div>`;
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
// Explorer selection overlays: amber = everything upstream, red = path down to the Krishna.
function initTraceOverlays() {
  map.addSource('sel-ws', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'sel-ws', source: 'sel-ws', type: 'fill', paint: { 'fill-color': '#e08a00', 'fill-opacity': 0.28 } });
  map.addLayer({ id: 'sel-ws-edge', source: 'sel-ws', type: 'line', paint: { 'line-color': '#b36b00', 'line-width': 2 } });
  for (const [id, color] of [['trace-up', '#e08a00'], ['trace-down', '#c0392b']]) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
    map.addLayer({ id, source: id, type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 3.5 } });
  }
}
function clearTrace() {
  clearInterval(traceTimer); selected = null;
  for (const id of ['sel-ws', 'trace-up', 'trace-down']) map.getSource(id)?.setData(EMPTY);
}

async function traceReach(feature) {
  const rivers = await loadJSON('rivers.geojson'); if (!rivers) return;
  const topo = (traceReach.topo ??= buildTopology(rivers));
  const id = feature.properties.id, p = topo.byId.get(id)?.properties ?? feature.properties;
  const levels = upstreamLevels(topo, id), upIds = levels.flat(), down = downstreamIds(topo, id);
  clearTrace(); selected = { kind: 'reach', id };
  map.getSource('trace-down').setData(lineFC(topo, down));
  const upSrc = map.getSource('trace-up');
  if (reduceMotion || levels.length < 2) upSrc.setData(lineFC(topo, upIds));
  else { // draw outward from the click, one hop-level at a time (about 1.2 s in total)
    let n = 0; const step = Math.max(1, Math.ceil(levels.length / 24));
    traceTimer = setInterval(() => { n += step; upSrc.setData(lineFC(topo, levels.slice(0, n).flat())); if (n >= levels.length) clearInterval(traceTimer); }, 50);
  }
  const zonal = await loadJSON('zonal.json');
  const stats = zonal ? weightedStats(topo, upIds, zonal) : null;
  panel.querySelector('#detail').innerHTML = reachCard(p, { up: upIds.length, down: down.length }, stats);
}

async function selectWatershed(feature, withUp) {
  const wsFC = loaded.get('watersheds'); if (!wsFC) return;
  const id = feature.properties.id, ids = upstreamWatersheds(wsFC, id), set = new Set(withUp ? ids : [id]);
  clearTrace(); selected = { kind: 'ws', id };
  map.getSource('sel-ws').setData({ type: 'FeatureCollection', features: wsFC.features.filter(f => set.has(f.properties.id)) });
  const zonal = await loadJSON('zonal.json'), rivers = await loadJSON('rivers.geojson');
  let upStats = null;
  if (withUp && rivers && zonal) { // watersheds are whole, so weight every reach inside the selection fully
    const topo = (traceReach.topo ??= buildTopology(rivers));
    upStats = weightedStats(topo, [...topo.byId.values()].filter(f => set.has(f.properties.ws)).map(f => f.properties.id), zonal);
  }
  const box = panel.querySelector('#detail');
  box.innerHTML = watershedCard(feature.properties, zonal?.watersheds?.[id], ids, upStats, withUp);
  box.querySelector('#incl-up').onchange = e => { includeUp = e.target.checked; selectWatershed(feature, includeUp); };
}

const KIND_RANK = { circle: 0, line: 1, fill: 2, choropleth: 3 };
function wireInteractions() {
  const ids = LAYERS.filter(L => loaded.has(L.id)).map(L => L.id);
  map.on('click', e => {
    if (state.view === 'journey') return;
    const { x, y } = e.point, visible = ids.filter(id => map.getLayoutProperty(id, 'visibility') === 'visible');
    // A small hit box so thin river lines are easy to click; points win over lines, lines over areas.
    const hits = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: visible });
    if (!hits.length) return;
    hits.sort((a, b) => KIND_RANK[LAYERS.find(l => l.id === a.layer.id).kind] - KIND_RANK[LAYERS.find(l => l.id === b.layer.id).kind]);
    const hit = hits[0], L = LAYERS.find(x => x.id === hit.layer.id);
    const box = panel.querySelector('#detail') ?? panel;
    if (state.view === 'explorer' && L.id === 'rivers') return traceReach(hit);
    if (state.view === 'explorer' && L.id === 'watersheds') return selectWatershed(hit, includeUp);
    clearTrace();
    box.innerHTML = featureCard(L, hit.properties);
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
