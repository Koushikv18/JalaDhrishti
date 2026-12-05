import { loadJSON, esc, fmt, buildTopology, upstreamLevels, downstreamIds, lineFC, weightedStats, upstreamWatersheds, nearestFeature } from './data.js';
import { LAYERS, THEMES, addLayer, layerIds, setOpacity } from './layers.js';
import { renderLegend } from './legend.js';
import { renderStory, stopStory } from './story.js';
import { renderReview, renderCascade, downloadWardCard, featureCard, destroyCharts, reachCard, watershedCard } from './panels.js';

const BOUNDS = [[77.38, 12.85], [77.61, 13.05]]; // Vrishabhavati valley extent
const panel = document.getElementById('panel');
const note = document.getElementById('map-note');
const loaded = new Map();
const state = { view: 'journey', chapter: 0, lang: 'en', legCollapsed: false };
let story = null;
let demoTimer = null;
const legendEl = document.getElementById('map-legend');
function updateLegend() {
  const visibleIds = LAYERS.filter(L => loaded.has(L.id) && map.getLayoutProperty(L.id, 'visibility') === 'visible').map(L => L.id);
  renderLegend(legendEl, { visibleIds, mode: state.view, lang: state.lang, collapsed: state.legCollapsed });
  legendEl?.querySelector('#leg-toggle')?.addEventListener('click', () => {
    state.legCollapsed = !state.legCollapsed;
    updateLegend();
  });
}

const I18N = {
  en: {
    journey: 'Valley Story', cascade: 'Cascade Simulator', explorer: 'Explorer', review: 'Rain & Grievances', sources: 'Sources',
    themes: ['Basin & terrain', 'Drains & typology', 'Lakes & wetlands', 'Flood & vulnerability', 'Context (optional)'],
    lenses: [
      { id: 'flood', label: 'Where does it flood?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'Shows 40 BBMP flood-prone hotspots and 89 vulnerable spots along Vrishabhavati’s primary Raja Kaluves.' },
      { id: 'lakes', label: 'Which lakes are lost?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: 'Compares 69 existing lakes against 54 lost/encroached lake beds (~224 ha strictly inside the valley).' },
      { id: 'blocked', label: 'Where are drains blocked?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: 'Highlights 285 field-audited drain bottlenecks (stagnation, solid waste, flood history) and 452 edge typology segments.' },
      { id: 'drainsto', label: 'What does my area drain into?', layers: ['basin', 'watersheds', 'rivers', 'primary_drains', 'subbasins'], desc: 'Click any river reach to trace upstream/downstream, any sub-basin, or anywhere on the map for your nearest drain and sub-basin.' },
    ],
    langBtn: 'ಕನ್ನಡ',
  },
  kn: {
    journey: 'ಕಣಿವೆ ಕಥೆ', cascade: 'ಪ್ರವಾಹ ಸಿಮ್ಯುಲೇಟರ್', explorer: 'ನಕ್ಷೆ ಅನ್ವೇಷಕ', review: 'ಮಳೆ ಮತ್ತು ದೂರುಗಳು', solutions: 'ಪರಿಹಾರಗಳು', sources: 'ಮೂಲಗಳು',
    themes: ['ಕಣಿವೆ ಮತ್ತು ಭೂಪ್ರದೇಶ', 'ಕಾಲುವೆಗಳು', 'ಕೆರೆಗಳು ಮತ್ತು ತೇವಭೂಮಿ', 'ಪ್ರವಾಹ ತಾಣಗಳು', 'ಇತರ ಪದರಗಳು'],
    lenses: [
      { id: 'flood', label: 'ಪ್ರವಾಹ ಎಲ್ಲಿ ಸಂಭವಿಸುತ್ತದೆ?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'ವೃಷಭಾವತಿ ಕಾಲುವೆಗಳ ಉದ್ದಕ್ಕೂ ಇರುವ 40 ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣಗಳು ಮತ್ತು 89 ದುರ್ಬಲ ಸ್ಥಳಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.' },
      { id: 'lakes', label: 'ಯಾವ ಕೆರೆಗಳು ಕಳೆದುಹೋಗಿವೆ?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: '69 ಇರುವ ಕೆರೆಗಳು ಮತ್ತು 54 ಕಳೆದುಹೋದ / ಒತ್ತುವರಿ ಕೆರೆಗಳನ್ನು (~224 ಹೆಕ್ಟೇರ್ ಕಣಿವೆಯೊಳಗೆ) ಹೋಲಿಸುತ್ತದೆ.' },
      { id: 'blocked', label: 'ಕಾಲುವೆಗಳು ಎಲ್ಲಿ ತಡೆದಿವೆ?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: '285 ತಪಾಸಣಾ ತಡೆಗಳು ಮತ್ತು 452 ಕಾಲುವೆ ಅಂಚಿನ ವರ್ಗೀಕರಣ ಭಾಗಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.' },
      { id: 'drainsto', label: 'ನನ್ನ ಪ್ರದೇಶ ಎಲ್ಲಿಗೆ ಹರಿಯುತ್ತದೆ?', layers: ['basin', 'watersheds', 'rivers', 'primary_drains', 'subbasins'], desc: 'ಹರಿವಿನ ದಿಕ್ಕು ನೋಡಲು ನದಿ ಅಥವಾ ನಕ್ಷೆಯ ಯಾವುದೇ ಸ್ಥಳದ ಮೇಲೆ ಕ್ಲಿಕ್ ಮಾಡಿ.' },
    ],
    langBtn: 'EN',
  },
};

const map = new maplibregl.Map({
  container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
  canvasContextAttributes: { preserveDrawingBuffer: true }, bounds: BOUNDS, fitBoundsOptions: { padding: 30 }, attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new maplibregl.FullscreenControl(), 'bottom-left');

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMPTY = { type: 'FeatureCollection', features: [] };
let traceTimer = null, includeUp = false;

if (location.hash === '#debug') window.jala = { map, state: null };

const api = {
  map, state,
  available: id => loaded.has(id),
  setScene(ids, cam) {
    for (const L of LAYERS) if (loaded.has(L.id)) vis(L, ids.includes(L.id));
    syncPanel();
    updateLegend();
    if (cam) map.easeTo({ ...cam, duration: reduceMotion ? 0 : 1200 });
  },
};
if (window.jala) window.jala.state = state;

const vis = (L, on) => layerIds(L).forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));

map.on('load', async () => {
  map.addSource('esri', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Esri World Imagery' });
  map.addLayer({ id: 'esri', type: 'raster', source: 'esri', layout: { visibility: 'none' } });

  const imgBounds = await loadJSON('img/bounds.json');
  const results = await Promise.all(LAYERS.map(async L => [L, L.kind === 'raster' ? Boolean(imgBounds?.[L.imgKey]) : await loadJSON(L.file)]));
  for (const [L, data] of results) {
    if (data && addLayer(map, L, data, imgBounds)) loaded.set(L.id, data);
  }
  if (!loaded.size) {
    note.hidden = false;
    note.innerHTML = 'No map layers in <code>web/data/</code> yet. Run <code>python pipeline/build_vrishabhavati.py</code>.';
  }
  initTraceOverlays();
  wireInteractions();
  buildLayerPanel();
  setView('journey');
});

// ---- views -----------------------------------------------------------------------------
function stopDemo() {
  if (demoTimer) { clearTimeout(demoTimer); demoTimer = null; }
  const db = document.getElementById('demo-btn');
  if (db) db.textContent = '▶ Demo';
}

function setView(v, keepDemo = false) {
  if (!keepDemo) stopDemo();
  state.view = v;
  stopStory(); destroyCharts(); story = null; clearTrace();
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  if (v === 'journey') { story = api; renderStory(panel, api); }
  else if (v === 'cascade') {
    api.setScene(['basin', 'primary_drains', 'lakes_existing', 'lakes_lost', 'flood_prone', 'bottlenecks'], { pitch: 0, bearing: 0 });
    renderCascade(panel, map);
  } else if (v === 'explorer') {
    const lenses = I18N[state.lang].lenses;
    api.setScene(LAYERS.filter(L => L.on).map(L => L.id), { pitch: 0, bearing: 0 });
    panel.innerHTML = `<h2>${esc(I18N[state.lang].explorer)}</h2>
      <div class="row" style="flex-wrap:wrap;gap:6px" id="lens-bar">
        ${lenses.map(l => `<button type="button" class="btn ghost lens-btn" data-lens="${l.id}" style="padding:5px 9px;font-size:12px">${esc(l.label)}</button>`).join('')}
      </div>
      <p id="lens-desc" class="muted">Choose a preset lens or click anywhere on the map to inspect the nearest drain, lake, ward, flood spot, and sub-basin. Click a <b>river reach</b> to trace upstream (amber) and downstream (red).</p>
      <div id="detail"></div>
      <div id="nearest-box"></div>`;
    panel.querySelectorAll('.lens-btn').forEach(btn => {
      btn.onclick = () => {
        const l = lenses.find(x => x.id === btn.dataset.lens);
        if (!l) return;
        panel.querySelectorAll('.lens-btn').forEach(b => b.classList.toggle('active', b === btn));
        api.setScene(l.layers, { pitch: 0, bearing: 0 });
        panel.querySelector('#lens-desc').textContent = l.desc;
      };
    });
  } else if (v === 'review') { api.setScene(['basin', 'wards', 'flood_prone', 'primary_drains'], { pitch: 0, bearing: 0 }); renderReview(panel); }
  else renderSources();
}
document.getElementById('nav').onclick = e => e.target.dataset.view && setView(e.target.dataset.view);
addEventListener('keydown', e => { if (state.view === 'journey' && story?.keys && !/INPUT|TEXTAREA/.test(e.target.tagName)) story.keys(e); });

function applyLang() {
  const dict = I18N[state.lang];
  document.querySelectorAll('#nav button').forEach(b => { if (dict[b.dataset.view]) b.textContent = dict[b.dataset.view]; });
  document.getElementById('lang-btn').textContent = dict.langBtn;
  buildLayerPanel();
  updateLegend();
  if (state.view === 'journey') renderStory(panel, api);
  if (state.view === 'explorer') setView('explorer', true);
}
document.getElementById('lang-btn').onclick = () => {
  state.lang = state.lang === 'en' ? 'kn' : 'en';
  applyLang();
};

document.getElementById('demo-btn').onclick = () => {
  if (demoTimer) { stopDemo(); return; }
  const db = document.getElementById('demo-btn');
  db.textContent = '⏹ Stop Demo';
  const steps = [
    [0, () => { state.chapter = 0; setView('journey', true); }],
    [9000, () => { state.chapter = 2; setView('journey', true); }],
    [9000, () => { state.chapter = 3; setView('journey', true); setTimeout(() => document.getElementById('jplay')?.click(), 400); }],
    [14000, () => { setView('cascade', true); }],
    [9000, () => { const r = document.getElementById('c-rain'); if (r) { r.value = '130'; r.dispatchEvent(new Event('input')); } }],
    [9000, () => { const cb = document.querySelector('#c-out input[data-fix]'); if (cb) cb.click(); }],
    [10000, () => { stopDemo(); }],
  ];
  let idx = 0;
  const nextStep = () => {
    if (idx >= steps.length) { stopDemo(); return; }
    steps[idx][1]();
    idx++;
    if (idx < steps.length) demoTimer = setTimeout(nextStep, steps[idx][0]);
  };
  nextStep();
};

const SOURCE_CARDS = [
  { title: 'HydroSHEDS (HydroBASINS & HydroRIVERS)', pub: 'WWF / HydroSHEDS', lic: 'CC BY 4.0', year: '2013–2019', prov: 'Derived',
    use: 'Vrishabhavati valley L12 sub-basins, connected river reaches, and Arkavathi–Cauvery route to the sea.', url: 'https://www.hydrosheds.org' },
  { title: 'Copernicus GLO-30 (30 m) DEM', pub: 'ESA / European Union', lic: 'Copernicus Free & Open', year: '2021–2024', prov: 'Derived',
    use: '30 m river elevation profile, reach channel slopes, and sub-basin elevation/slope statistics.', url: 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM' },
  { title: 'ESA WorldCover 10 m', pub: 'European Space Agency', lic: 'CC BY 4.0', year: '2021', prov: 'Derived',
    use: '10 m land-cover classes (tif1.tif) and area-weighted SCS Curve Numbers (HSG C, AMC II assumptions).', url: 'https://esa-worldcover.org' },
  { title: 'WorldPop 2020 Population', pub: 'WorldPop / Univ. of Southampton', lic: 'CC BY 4.0', year: '2020', prov: 'Modelled',
    use: 'Sub-basin population counts and per-10k-population ward normalisation in validation.', url: 'https://www.worldpop.org' },
  { title: 'Open-Meteo Weather Forecast API', pub: 'Open-Meteo', lic: 'CC BY 4.0', year: 'Live', prov: 'Estimated',
    use: 'Live 7-day precipitation forecast at 12.95°N, 77.50°E driving the forecast simulator mode.', url: 'https://open-meteo.com' },
  { title: 'India Meteorological Department (IMD) Rainfall', pub: 'IMD / MoES (via rainfall.csv)', lic: 'GoI Open Data', year: '1901–2025', prov: 'Observed',
    use: '125-year Bengaluru monthly/annual rainfall series and 1991–2020 Long Period Average (1,077.1 mm).', url: 'https://mausam.imd.gov.in' },
  { title: 'Mod Foundation · Stormwater & the City', pub: 'Mod Foundation / Oorvani / BSF', lic: 'Open civic GIS', year: '2024–2025', prov: 'Reference',
    use: 'Primary & secondary drains, drain typology, GBA wards, existing & lost lakes, and field-audit portal.', url: 'https://mod-foundation.github.io/' },
  { title: 'OpenFreeMap', pub: 'OpenFreeMap / OSM contributors', lic: 'ODbL', year: '2024–2025', prov: 'Reference',
    use: 'Vector Liberty basemap tiles and Noto Sans glyphs for map labels.', url: 'https://openfreemap.org' },
  { title: 'MapLibre GL JS', pub: 'MapLibre', lic: 'BSD-3-Clause', year: 'v4.7.1', prov: 'Reference',
    use: 'Interactive WebGL map rendering and animated flow overlays.', url: 'https://maplibre.org' },
  { title: 'Chart.js', pub: 'Chart.js contributors', lic: 'MIT', year: 'v4.4.1', prov: 'Reference',
    use: 'Rainfall, elevation profile, ENSO comparison, and monthly grievance charts.', url: 'https://www.chartjs.org' },
  { title: 'Field-Audit Forms & Local KML/CSV Layers', pub: 'Provided by the project team', lic: 'Project dataset', year: '2024–2025', prov: 'Observed',
    use: 'Files in Vrishabhavati-main/: form-1.csv, form-2.csv, form-3.csv (bottlenecks & flood history), grievnace.csv (BBMP complaints), flood prone.kml, culnerable.kml, lakes.kml, urban and rural lakes.kmz, wetlands.kml, slopes.kml, mod-foundation_DEM.tif (Reference / visual only hillshade), and mod-foundation_*.geojson.', url: null },
];

async function renderSources() {
  const v = await loadJSON('validation.json');
  const rows = v ? (Array.isArray(v) ? v : (v.checks || [])) : null;
  const gv = v?.grievance_validation;
  const fmtSp = r => (r && r.rho != null ? `ρ=${r.rho}, p=${r.p_value} (n=${r.n})` : `n=${r?.n ?? 0}`);
  const valRow = (lbl, lObj, rObj) => `<tr><td>${lbl}</td><td><b>${esc(fmtSp(lObj))}</b></td><td>${esc(fmtSp(rObj))}</td></tr>`;
  const loc = gv?.local_waterlogging_index;
  const rte = gv?.routed_conveyance_index;
  const drv = gv?.driver_correlations_per_km2;
  const drvLabels = {
    slope_deg: 'Mean DEM slope (°)',
    built_frac: 'WorldCover built-up fraction',
    bneck_km2: 'Audit bottlenecks / km²',
    fv_km2: 'Flood + vulnerable spots / km²',
    lost_frac: 'Lost lake area fraction',
    typ_km_km2: 'Drain typology km / km²',
  };
  const cardsHtml = SOURCE_CARDS.map(c => `<div class="source-card">
    <div class="src-top">
      <b>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title)} ↗</a>` : esc(c.title)}</b>
      <span class="badge ${c.prov}">${esc(c.prov)}</span>
    </div>
    <div class="muted">${esc(c.pub)} · Licence: ${esc(c.lic)} · ${esc(c.year)}</div>
    <p style="margin:4px 0 0;font-size:13px">${esc(c.use)}</p>
  </div>`).join('');

  panel.innerHTML = `<h2>Sources &amp; Methodology</h2>
    <p>Every layer carries a provenance badge so measured data is not mistaken for an estimate or visual reference.</p>
    <p>${['Observed', 'Derived', 'Estimated', 'Modelled', 'Reference'].map(b => `<span class="badge ${b}">${b}</span>`).join(' ')}</p>
    <div class="notice"><b>Transparency note:</b> <code>Terrain hillshade (DEM)</code> (<code>mod-foundation_DEM.tif</code>) is a <b>Reference / visual only</b> RGBA hillshade and cannot be measured from. All river elevation profiles, sub-basin elevation ranges, and terrain slopes are computed from <b>Copernicus GLO-30 (30 m) DEM</b>. The <b>AQUA CASCADE</b> simulator splits uncalibrated SCS-CN routed conveyance volume from area-normalised local waterlogging risk. Plan costs, crew speeds and lead times are placeholders.</div>
    <details open><summary>Validation (grievances vs index)</summary><div>
      ${gv && loc && rte ? `<p><b>Diagnosis:</b> ${esc(gv.diagnosis)}</p>
        <p class="muted">${esc(gv.method)}</p>
        <table><thead><tr><th>BBMP water/drain complaints</th><th>Local waterlogging risk</th><th>Routed conveyance index</th></tr></thead><tbody>
          ${valRow('Jan–Jun 2025 · Raw counts', loc.all_jan_jun?.raw_counts, rte.all_jan_jun?.raw_counts)}
          ${valRow('Jan–Jun 2025 · Per km²', loc.all_jan_jun?.per_ward_area_km2, rte.all_jan_jun?.per_ward_area_km2)}
          ${valRow('Jan–Jun 2025 · Per 10k pop', loc.all_jan_jun?.per_10k_population, rte.all_jan_jun?.per_10k_population)}
          ${valRow('May–Jun onset · Raw counts', loc.monsoon_may_jun?.raw_counts, rte.monsoon_may_jun?.raw_counts)}
          ${valRow('May–Jun onset · Per km²', loc.monsoon_may_jun?.per_ward_area_km2, rte.monsoon_may_jun?.per_ward_area_km2)}
          ${valRow('May–Jun onset · Per 10k pop', loc.monsoon_may_jun?.per_10k_population, rte.monsoon_may_jun?.per_10k_population)}
        </tbody></table>
        ${drv ? `<details style="margin-top:6px"><summary>Single physical drivers vs complaints / km² (n=38)</summary><div><table><thead><tr><th>Local driver</th><th>Jan–Jun 2025</th><th>May–Jun onset</th></tr></thead><tbody>
          ${Object.entries(drv).map(([k, val]) => `<tr><td>${esc(drvLabels[k] || k)}</td><td>${esc(fmtSp(val.vs_all_per_km2))}</td><td>${esc(fmtSp(val.vs_mayjun_per_km2))}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
        <div class="notice" style="margin-top:8px"><b>Did the local index validate?</b> No — it removes the misleading negative bias of routed downstream volume, but correlations with BBMP complaints remain near zero (all p &gt; 0.05). ${esc(gv.limits)}</div>` : '<span class="muted">Run <code>build_vrishabhavati.py</code> to compute validation.</span>'}
    </div></details>
    <h3>Dataset &amp; Platform Credits</h3>
    ${cardsHtml}
    <details open><summary>Data coverage &amp; known gaps</summary><div>${rows ? `<table><tbody>${rows.map(r => `<tr><td>${esc(r.check ?? '')}</td><td>${esc(r.result ?? '')}</td></tr>`).join('')}</tbody></table>` : '<span class="muted">validation.json not built yet.</span>'}</div></details>
    <details><summary>What is needed for hydraulic calibration</summary><div>Calibrating physical flood depths would require sub-hourly rain-gauge time series, river stage/discharge gauge records, surveyed drain cross-sections, and historical flood-extent observations.</div></details>`;
}

// ---- layer panel -------------------------------------------------------------------------
function buildLayerPanel() {
  const box = document.getElementById('layer-panel');
  const layerListHtml = THEMES.map((t, ti) => `<div class="theme">${esc(I18N[state.lang].themes[ti] || t)}</div>` + LAYERS.filter(L => L.theme === t).map(L => {
      const ok = loaded.has(L.id);
      const badgeText = L.provLabel || L.prov;
      return `<div class="lrow ${ok ? '' : 'off'}" data-id="${L.id}"><input type="checkbox" ${ok ? '' : 'disabled'} ${ok && map.getLayoutProperty(L.id, 'visibility') === 'visible' ? 'checked' : ''}>
        <span>${esc(L.name)}</span><span class="badge ${L.prov}">${esc(badgeText)}</span>
        ${ok ? `<input type="range" min="0" max="1" step="0.05" value="${L.opacity ?? 1}" aria-label="Opacity">` : '<small>not built</small>'}</div>`;
    }).join('')).join('');
  box.innerHTML = `<label class="lrow"><input type="radio" name="base" value="map" checked> Map</label>
    <label class="lrow"><input type="radio" name="base" value="sat"> Satellite</label>
    <details style="margin-top:6px"><summary>Advanced layers</summary><div>${layerListHtml}</div></details>`;
  box.onchange = e => {
    if (e.target.name === 'base') { map.setLayoutProperty('esri', 'visibility', e.target.value === 'sat' ? 'visible' : 'none'); return; }
    const row = e.target.closest('.lrow'); const L = LAYERS.find(x => x.id === row?.dataset.id);
    if (L && e.target.type === 'checkbox') { vis(L, e.target.checked); updateLegend(); }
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
function initTraceOverlays() {
  map.addSource('sel-ws', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'sel-ws', source: 'sel-ws', type: 'fill', paint: { 'fill-color': '#e08a00', 'fill-opacity': 0.28 } });
  map.addLayer({ id: 'sel-ws-edge', source: 'sel-ws', type: 'line', paint: { 'line-color': '#b36b00', 'line-width': 2 } });
  map.addSource('cascade-net', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'cascade-net', source: 'cascade-net', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'risk_color'], '#3a7d44'], 'line-width': 4.5 } });
  map.addSource('cascade-hops', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'cascade-hops', source: 'cascade-hops', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['case', ['==', ['get', 'hop'], 0], '#ffae00', '#7a4fa0'], 'line-width': ['case', ['==', ['get', 'hop'], 0], 10, ['max', 5, ['-', 9, ['get', 'hop']]]], 'line-opacity': 0.75 } });
  if (map.getStyle()?.glyphs) {
    map.addLayer({ id: 'cascade-hop-labels', source: 'cascade-hops', type: 'symbol',
      layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'hop_label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': '#3b2a1a', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.6 } });
  }
  for (const [id, color] of [['trace-up', '#e08a00'], ['trace-down', '#c0392b']]) {
    map.addSource(id, { type: 'geojson', data: EMPTY });
    map.addLayer({ id, source: id, type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': 3.5 } });
  }
}
function clearTrace() {
  clearInterval(traceTimer);
  for (const id of ['sel-ws', 'cascade-net', 'cascade-hops', 'trace-up', 'trace-down']) map.getSource(id)?.setData(EMPTY);
}

async function traceReach(feature) {
  const rivers = await loadJSON('rivers.geojson'); if (!rivers) return;
  const topo = (traceReach.topo ??= buildTopology(rivers));
  const id = feature.properties.id, p = topo.byId.get(id)?.properties ?? feature.properties;
  const levels = upstreamLevels(topo, id), upIds = levels.flat(), down = downstreamIds(topo, id);
  clearTrace();
  map.getSource('trace-down').setData(lineFC(topo, down));
  const upSrc = map.getSource('trace-up');
  if (reduceMotion || levels.length < 2) upSrc.setData(lineFC(topo, upIds));
  else {
    let n = 0; const step = Math.max(1, Math.ceil(levels.length / 24));
    traceTimer = setInterval(() => { n += step; upSrc.setData(lineFC(topo, levels.slice(0, n).flat())); if (n >= levels.length) clearInterval(traceTimer); }, 50);
  }
  const zonal = await loadJSON('zonal.json');
  const stats = zonal ? weightedStats(topo, upIds, zonal) : null;
  panel.querySelector('#detail').innerHTML = reachCard(p, { up: upIds.length, down: down.length }, stats, zonal);
}

async function selectWatershed(feature, withUp) {
  const wsFC = loaded.get('watersheds'); if (!wsFC) return;
  const id = feature.properties.id, ids = upstreamWatersheds(wsFC, id), set = new Set(withUp ? ids : [id]);
  clearTrace();
  map.getSource('sel-ws').setData({ type: 'FeatureCollection', features: wsFC.features.filter(f => set.has(f.properties.id)) });
  const zonal = await loadJSON('zonal.json'), rivers = await loadJSON('rivers.geojson');
  let upStats = null;
  if (withUp && rivers && zonal) {
    const topo = (traceReach.topo ??= buildTopology(rivers));
    upStats = weightedStats(topo, [...topo.byId.values()].filter(f => set.has(f.properties.ws)).map(f => f.properties.id), zonal);
  }
  const box = panel.querySelector('#detail');
  box.innerHTML = watershedCard(feature.properties, zonal?.watersheds?.[id], ids, upStats, withUp, zonal);
  box.querySelector('#incl-up').onchange = e => { includeUp = e.target.checked; selectWatershed(feature, includeUp); };
}

const KIND_RANK = { circle: 0, line: 1, fill: 2 };
function renderNearest(lngLat) {
  const nb = panel.querySelector('#nearest-box');
  if (!nb) return;
  const pt = [lngLat.lng, lngLat.lat];
  const nd = nearestFeature(pt, loaded.get('primary_drains')) || nearestFeature(pt, loaded.get('secondary_drains'));
  const nl = nearestFeature(pt, loaded.get('lakes_existing'), true) || nearestFeature(pt, loaded.get('lakes_lost'), true);
  const nw = nearestFeature(pt, loaded.get('wards'), true);
  const nf = nearestFeature(pt, loaded.get('flood_prone'));
  const ns = nearestFeature(pt, loaded.get('subbasins'), true);
  const dStr = r => (!r ? '–' : r.inside ? 'inside' : `${fmt(r.distKm * 1000, 0)} m`);
  nb.innerHTML = `<div class="stopcard" style="min-height:0;margin-top:10px">
    <h3>Nearest to clicked point <small class="muted">${pt[1].toFixed(4)}°N, ${pt[0].toFixed(4)}°E</small></h3>
    <table><tbody>
      <tr><th>Sub-basin</th><td>${esc(ns?.f?.properties?.name ?? '–')} (${dStr(ns)})</td></tr>
      <tr><th>Ward</th><td>${esc(nw?.f?.properties?.name ?? '–')} (${dStr(nw)}${nw?.f?.properties?.water_complaints != null ? `, ${nw.f.properties.water_complaints} water/drain complaints` : ''})</td></tr>
      <tr><th>Nearest drain</th><td>${esc(nd?.f?.properties?.name ?? '–')} (${dStr(nd)})</td></tr>
      <tr><th>Nearest lake</th><td>${esc(nl?.f?.properties?.name ?? '–')} (${dStr(nl)})</td></tr>
      <tr><th>Nearest flood spot</th><td>${esc(nf?.f?.properties?.name ?? '–')} (${dStr(nf)})</td></tr>
    </tbody></table></div>`;
}

function wireInteractions() {
  const ids = LAYERS.filter(L => loaded.has(L.id) && L.kind !== 'raster').map(L => L.id);
  map.on('click', e => {
    if (state.view === 'journey') return;
    if (state.view === 'explorer') renderNearest(e.lngLat);
    const { x, y } = e.point, visible = ids.filter(id => map.getLayoutProperty(id, 'visibility') === 'visible');
    const hits = map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: visible });
    if (!hits.length) {
      if (state.view === 'explorer') { clearTrace(); panel.querySelector('#detail').innerHTML = ''; }
      return;
    }
    hits.sort((a, b) => KIND_RANK[LAYERS.find(l => l.id === a.layer.id).kind] - KIND_RANK[LAYERS.find(l => l.id === b.layer.id).kind]);
    const hit = hits[0], L = LAYERS.find(x => x.id === hit.layer.id);
    const box = panel.querySelector('#detail') ?? panel;
    if (state.view === 'explorer' && L.id === 'rivers') return traceReach(hit);
    if (state.view === 'explorer' && L.id === 'watersheds') return selectWatershed(hit, includeUp);
    clearTrace();
    box.innerHTML = featureCard(L, hit.properties);
    box.querySelector('#feat-ward-png')?.addEventListener('click', () => downloadWardCard({
      ward: hit.properties.name,
      water_drain: hit.properties.water_complaints,
      total: hit.properties.total_complaints,
      closed_pct: '–',
      corporation: hit.properties.corporation || 'BBMP / GBA',
    }));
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
  for (const L of LAYERS) {
    const fc = loaded.get(L.id);
    if (!fc || !fc.features) continue;
    for (const f of fc.features) {
      const n = f.properties?.name || f.properties?.Name || f.properties?.ward;
      if (n && String(n).toLowerCase().includes(q)) hits.push({ n, L, f });
      if (hits.length >= 12) break;
    }
    if (hits.length >= 12) break;
  }
  res.hidden = false;
  res.innerHTML = hits.length ? hits.map((h, i) => `<li data-i="${i}">${esc(h.n)} <small>${esc(h.L.name)}</small></li>`).join('') : '<li><small>No matches in the loaded layers</small></li>';
  res.onclick = e => { const li = e.target.closest('li[data-i]'); if (!li) return; const h = hits[+li.dataset.i]; map.flyTo({ center: centre(h.f.geometry), zoom: 13 }); res.hidden = true; };
};

document.getElementById('whole').onclick = () => map.fitBounds(BOUNDS, { padding: 30, pitch: 0, bearing: 0 });
document.getElementById('shot').onclick = () => map.once('idle', () => { const a = document.createElement('a'); a.download = 'vrishabhavati-map.png'; a.href = map.getCanvas().toDataURL('image/png'); a.click(); }) && map.triggerRepaint();
