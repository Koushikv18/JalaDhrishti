import { loadJSON, esc, fmt, buildTopology, upstreamLevels, downstreamIds, lineFC, weightedStats, upstreamWatersheds, nearestFeature, geomCentre } from './data.js';
import { LAYERS, THEMES, addLayer, layerIds, setOpacity } from './layers.js';
import { renderLegend } from './legend.js';
import { renderStory, stopStory } from './story.js';
import { renderStart, renderReview, renderCascade, downloadWardCard, featureCard, destroyCharts, reachCard, watershedCard } from './panels.js';

const BOUNDS = [[77.38, 12.85], [77.61, 13.05]]; // Vrishabhavati valley extent
const FIRST_TIP_KEY = 'jala_first_tip_seen_v1';
const panel = document.getElementById('panel');
const note = document.getElementById('map-note');
const legendEl = document.getElementById('map-legend');
const loaded = new Map();
const state = {
  view: 'start',
  chapter: 0,
  lang: 'en',
  legCollapsed: matchMedia('(max-width: 860px)').matches,
};
let story = null;
let startHandle = null;
let demoTimer = null;

function updateLegend() {
  const visibleIds = LAYERS.filter(L => loaded.has(L.id) && map.getLayoutProperty(L.id, 'visibility') === 'visible').map(L => L.id);
  renderLegend(legendEl, { visibleIds, mode: state.view, lang: state.lang, collapsed: state.legCollapsed });
  legendEl?.querySelector('#leg-toggle')?.addEventListener('click', () => {
    state.legCollapsed = !state.legCollapsed;
    updateLegend();
  });
}

export const I18N = {
  en: {
    start: 'Start here',
    journey: 'The Story',
    cascade: 'What if it rains?',
    explorer: 'Explore the map',
    review: 'Rain & Complaints',
    sources: 'About the data',
    demoBtn: '▶ Quick tour',
    stopDemoBtn: '⏹ Stop tour',
    langBtn: 'ಕನ್ನಡ',
    langAria: 'Switch language to Kannada',
    mapOptions: 'Map options',
    searchPh: 'Search area, ward, lake or drain…',
    searchEmpty: 'No match yet. Try a nearby locality like Kengeri or Peenya.',
    tipTitle: 'How to use this map',
    tipBody: 'Tap any spot on the map to check flood risk, or zoom in with + and −.',
    mapRadio: 'Map',
    satRadio: 'Satellite',
    moreDetails: 'Show more details (map layers)',
    explorerTitle: 'Explore the map',
    explorerPrompt: 'Tap a question below or tap anywhere on the map to see the nearest lake, drain, ward, and flood spot.',
    nearestTitle: 'What is nearest to this spot?',
    nearDrainArea: 'Drainage area',
    nearWard: 'Ward',
    nearDrain: 'Nearest drain',
    nearLake: 'Nearest lake',
    nearFlood: 'Nearest known flood spot',
    rightHere: 'right here',
    awayM: m => `${m} m away`,
    aboutTitle: 'About the data',
    whatTitle: 'What am I looking at?',
    whatAboutBody: 'Where every map layer, rain chart, and drain survey comes from — and where our data still has gaps. <b>Key takeaway:</b> Our flood scores come from terrain maps and drain surveys, not live water sensors in your street.',
    honestTitle: 'Honest check: Did risk scores match 2025 BBMP complaints?',
    honestBody: 'No. Even after separating street waterlogging risk from river flow, our map scores did not predict which wards filed the most BBMP water complaints (statistics below). High-complaint southern wards report many street-drain issues where field Raja Kaluve audits and flood polygons are missing.',
    researchersSummary: 'For researchers: statistical checks, coverage gaps &amp; calibration',
    themes: ['Valley & land', 'Drains & what is beside them', 'Lakes & wetlands', 'Flood spots', 'More background layers'],
    lenses: [
      { id: 'flood', label: 'Where does it flood?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'Shows 40 recorded flood spots and 89 low at-risk spots along Vrishabhavati’s main storm drains.' },
      { id: 'lakes', label: 'Which lakes are lost?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: 'Compares 69 lakes alive today (blue) against 54 lost or built-over lake beds (brown, ~224 ha inside the valley).' },
      { id: 'blocked', label: 'Where are drains blocked?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: 'Shows 285 field-audited blocked drain spots (stagnant water, solid waste, past flooding) and drain-side land use.' },
      { id: 'drainsto', label: 'Where does rain here flow?', layers: ['basin', 'watersheds', 'rivers', 'primary_drains', 'subbasins'], desc: 'Tap any blue river line to trace uphill water entering and downstream path out, or tap anywhere on the map.' },
    ],
  },
  kn: {
    start: 'ಇಲ್ಲಿ ಪ್ರಾರಂಭಿಸಿ',
    journey: 'ಕಣಿವೆ ಕಥೆ',
    cascade: 'ಮಳೆ ಬಂದರೆ?',
    explorer: 'ನಕ್ಷೆ ನೋಡಿ',
    review: 'ಮಳೆ ಮತ್ತು ದೂರುಗಳು',
    sources: 'ಮಾಹಿತಿಯ ಬಗ್ಗೆ',
    demoBtn: '▶ ತ್ವರಿತ ನೋಟ',
    stopDemoBtn: '⏹ ನಿಲ್ಲಿಸಿ',
    langBtn: 'EN',
    langAria: 'Switch language to English',
    mapOptions: 'ನಕ್ಷೆ ಆಯ್ಕೆಗಳು',
    searchPh: 'ಏರಿಯಾ, ವಾರ್ಡ್, ಕೆರೆ ಅಥವಾ ಕಾಲುವೆ ಹುಡುಕಿ…',
    searchEmpty: 'ಯಾವುದೇ ಫಲಿತಾಂಶವಿಲ್ಲ. ಕೆಂಗೇರಿ ಅಥವಾ ಪೀಣ್ಯ ಪ್ರಯತ್ನಿಸಿ.',
    tipTitle: 'ನಕ್ಷೆ ಬಳಸುವ ವಿಧಾನ',
    tipBody: 'ಅಪಾಯ ತಿಳಿಯಲು ನಕ್ಷೆಯ ಮೇಲೆ ಎಲ್ಲಿಯಾದರೂ ಒತ್ತಿ, ಅಥವಾ + / − ಮೂಲಕ ಜೂಮ್ ಮಾಡಿ.',
    mapRadio: 'ಸಾಮಾನ್ಯ ನಕ್ಷೆ',
    satRadio: 'ಉಪಗ್ರಹ ಚಿತ್ರ',
    moreDetails: 'ಹೆಚ್ಚಿನ ಪದರಗಳನ್ನು ತೋರಿಸಿ (ನಕ್ಷೆ ಪದರಗಳು)',
    explorerTitle: 'ನಕ್ಷೆ ನೋಡಿ',
    explorerPrompt: 'ಕೆಳಗಿನ ಪ್ರಶ್ನೆ ಒತ್ತಿ ಅಥವಾ ಹತ್ತಿರದ ಕೆರೆ, ಕಾಲುವೆ, ವಾರ್ಡ್ ಮತ್ತು ಪ್ರವಾಹ ಸ್ಥಳ ನೋಡಲು ನಕ್ಷೆ ಮೇಲೆ ಒತ್ತಿ.',
    nearestTitle: 'ಈ ಸ್ಥಳದ ಹತ್ತಿರ ಏನಿದೆ?',
    nearDrainArea: 'ಜಲಾನಯನ ಪ್ರದೇಶ',
    nearWard: 'ವಾರ್ಡ್',
    nearDrain: 'ಹತ್ತಿರದ ಕಾಲುವೆ',
    nearLake: 'ಹತ್ತಿರದ ಕೆರೆ',
    nearFlood: 'ಹತ್ತಿರದ ಪ್ರವಾಹ ತಾಣ',
    rightHere: 'ಇಲ್ಲೇ',
    awayM: m => `${m} ಮೀ ದೂರ`,
    aboutTitle: 'ಮಾಹಿತಿಯ ಬಗ್ಗೆ',
    whatTitle: 'ಇಲ್ಲಿ ಏನನ್ನು ನೋಡುತ್ತಿದ್ದೀರಿ?',
    whatAboutBody: 'ಪ್ರತಿ ನಕ್ಷೆ, ಮಳೆ ಪಟ್ಟಿ ಮತ್ತು ಕಾಲುವೆ ಸಮೀಕ್ಷೆ ಎಲ್ಲಿಂದ ಬಂದಿದೆ ಎಂಬುದರ ವಿವರ. <b>ಮುಖ್ಯ ಅಂಶ:</b> ನಮ್ಮ ಅಂದಾಜು ನಕ್ಷೆ ಮತ್ತು ಸಮೀಕ್ಷೆಯನ್ನು ಆಧರಿಸಿದೆ — ಬೀದಿ ನೀರಿನ ಸೆನ್ಸರ್‌ಗಳಲ್ಲ.',
    honestTitle: 'ಪ್ರಾಮಾಣಿಕ ಪರಿಶೀಲನೆ: ಈ ಅಂಕಗಳು 2025ರ ದೂರುಗಳಿಗೆ ಹೊಂದಿಕೆಯಾದವೇ?',
    honestBody: 'ಇಲ್ಲ. ಬೀದಿ ನೀರು ನಿಲ್ಲುವ ಅಪಾಯವನ್ನು ಬೇರ್ಪಡಿಸಿದ ನಂತರವೂ ನಮ್ಮ ಅಂಕಗಳು BBMP ದೂರುಗಳ ಸಂಖ್ಯೆಗೆ ಬಲವಾಗಿ ಹೊಂದಿಕೆಯಾಗಲಿಲ್ಲ (ವಿವರಗಳು ಕೆಳಗಿವೆ).',
    researchersSummary: 'ಸಂಶೋಧಕರಿಗೆ: ಅಂಕಿಅಂಶಗಳ ಪರಿಶೀಲನೆ ಮತ್ತು ಮಾಹಿತಿ ಕೊರತೆಗಳು',
    themes: ['ಕಣಿವೆ ಮತ್ತು ಭೂಪ್ರದೇಶ', 'ಕಾಲುವೆಗಳು', 'ಕೆರೆಗಳು ಮತ್ತು ತೇವಭೂಮಿ', 'ಪ್ರವಾಹ ತಾಣಗಳು', 'ಇತರ ಪದರಗಳು'],
    lenses: [
      { id: 'flood', label: 'ಪ್ರವಾಹ ಎಲ್ಲಿ ಬರುತ್ತದೆ?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'ವೃಷಭಾವತಿ ಮುಖ್ಯ ಕಾಲುವೆಗಳ ಪಕ್ಕದ 40 ಪ್ರವಾಹ ತಾಣಗಳು ಮತ್ತು 89 ತಗ್ಗು ಸ್ಥಳಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.' },
      { id: 'lakes', label: 'ಯಾವ ಕೆರೆಗಳು ಕಳೆದುಹೋಗಿವೆ?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: '69 ಇರುವ ಕೆರೆಗಳು ಮತ್ತು 54 ಮುಚ್ಚಿದ / ಒತ್ತುವರಿ ಕೆರೆಗಳನ್ನು (~224 ಹೆಕ್ಟೇರ್) ತೋರಿಸುತ್ತದೆ.' },
      { id: 'blocked', label: 'ಕಾಲುವೆಗಳು ಎಲ್ಲಿ ತಡೆದಿವೆ?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: '285 ಕಾಲುವೆ ತಡೆಗಳು ಮತ್ತು ಕಾಲುವೆ ಅಂಚಿನ ಕಟ್ಟಡಗಳ ವಿವರ ತೋರಿಸುತ್ತದೆ.' },
      { id: 'drainsto', label: 'ನಮ್ಮ ಬೀದಿ ನೀರು ಎಲ್ಲಿಗೆ ಹರಿಯುತ್ತದೆ?', layers: ['basin', 'watersheds', 'rivers', 'primary_drains', 'subbasins'], desc: 'ನೀರಿನ ಹರಿವು ನೋಡಲು ನದಿ ಗೆರೆ ಅಥವಾ ನಕ್ಷೆಯ ಯಾವುದೇ ಸ್ಥಳ ಒತ್ತಿ.' },
    ],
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

function initFirstTip() {
  const tip = document.getElementById('first-tip');
  const closeBtn = document.getElementById('first-tip-close');
  if (!tip || !closeBtn) return;
  try {
    if (localStorage.getItem(FIRST_TIP_KEY)) return;
  } catch { /* ignore */ }
  tip.hidden = false;
  closeBtn.onclick = () => {
    tip.hidden = true;
    try { localStorage.setItem(FIRST_TIP_KEY, '1'); } catch { /* ignore */ }
  };
}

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
    note.innerHTML = 'No map data in <code>web/data/</code> yet.';
  }
  initTraceOverlays();
  wireInteractions();
  buildLayerPanel();
  initFirstTip();
  setView('start');
});

// ---- views ---------------------------------------------------------------------------------
function stopDemo() {
  if (demoTimer) { clearTimeout(demoTimer); demoTimer = null; }
  const db = document.getElementById('demo-btn');
  if (db) db.textContent = I18N[state.lang].demoBtn;
}

function setView(v, keepDemo = false) {
  if (!keepDemo) stopDemo();
  state.view = v;
  stopStory(); destroyCharts(); story = null; startHandle = null; clearTrace();
  const T = I18N[state.lang];
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));

  if (v === 'start') {
    api.setScene(['basin', 'flood_prone', 'lakes_existing', 'lakes_lost', 'primary_drains'], { pitch: 0, bearing: 0 });
    startHandle = renderStart(panel, { loaded, api, map, lang: state.lang, onNavigate: nextV => setView(nextV) });
  } else if (v === 'journey') {
    story = api;
    renderStory(panel, api);
  } else if (v === 'cascade') {
    api.setScene(['basin', 'primary_drains', 'lakes_existing', 'lakes_lost', 'flood_prone', 'bottlenecks'], { pitch: 0, bearing: 0 });
    renderCascade(panel, map, state.lang);
  } else if (v === 'explorer') {
    const lenses = T.lenses;
    api.setScene(LAYERS.filter(L => L.on).map(L => L.id), { pitch: 0, bearing: 0 });
    panel.innerHTML = `<h2>${esc(T.explorerTitle)}</h2>
      <div class="row" id="lens-bar">
        ${lenses.map(l => `<button type="button" class="btn ghost lens-btn" data-lens="${l.id}" style="flex:1 1 46%;font-size:14px">${esc(l.label)}</button>`).join('')}
      </div>
      <p id="lens-desc" class="what-box">${esc(T.explorerPrompt)}</p>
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
  } else if (v === 'review') {
    api.setScene(['basin', 'wards', 'flood_prone', 'primary_drains'], { pitch: 0, bearing: 0 });
    renderReview(panel, state.lang);
  } else {
    renderSources();
  }
}

document.getElementById('nav').onclick = e => e.target.dataset.view && setView(e.target.dataset.view);
addEventListener('keydown', e => { if (state.view === 'journey' && story?.keys && !/INPUT|TEXTAREA/.test(e.target.tagName)) story.keys(e); });

function applyLang() {
  const dict = I18N[state.lang];
  document.documentElement.lang = state.lang === 'kn' ? 'kn' : 'en';
  document.querySelectorAll('#nav button').forEach(b => { if (dict[b.dataset.view]) b.textContent = dict[b.dataset.view]; });
  const lbBtn = document.getElementById('lang-btn');
  lbBtn.textContent = dict.langBtn;
  lbBtn.setAttribute('aria-label', dict.langAria);
  document.getElementById('layers-btn').textContent = dict.mapOptions;
  document.getElementById('search').placeholder = dict.searchPh;
  document.getElementById('first-tip-title').textContent = dict.tipTitle;
  document.getElementById('first-tip-body').textContent = dict.tipBody;
  if (!demoTimer) document.getElementById('demo-btn').textContent = dict.demoBtn;
  buildLayerPanel();
  updateLegend();
  setView(state.view, Boolean(demoTimer));
}
document.getElementById('lang-btn').onclick = () => {
  state.lang = state.lang === 'en' ? 'kn' : 'en';
  applyLang();
};

document.getElementById('demo-btn').onclick = () => {
  if (demoTimer) { stopDemo(); return; }
  const db = document.getElementById('demo-btn');
  db.textContent = I18N[state.lang].stopDemoBtn;
  const steps = [
    [0, () => { state.chapter = 0; setView('journey', true); }],
    [9000, () => { state.chapter = 2; setView('journey', true); }],
    [9000, () => { state.chapter = 3; setView('journey', true); setTimeout(() => document.getElementById('jplay')?.click(), 400); }],
    [14000, () => { setView('cascade', true); }],
    [9000, () => { const r = document.getElementById('c-rain'); if (r) { r.value = '160'; r.dispatchEvent(new Event('input')); } }],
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
  { title: 'HydroSHEDS rivers & watersheds', pub: 'WWF / HydroSHEDS', lic: 'CC BY 4.0', year: '2013–2019', prov: 'Derived',
    use: 'Mapped Vrishabhavati valley drainage borders, river paths, and outflow down to the Cauvery river.', url: 'https://www.hydrosheds.org' },
  { title: 'Copernicus 30 m elevation map (DEM)', pub: 'European Space Agency', lic: 'Open access', year: '2021–2024', prov: 'Derived',
    use: 'Satellite height and slope measurements for the river journey and drainage areas.', url: 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM' },
  { title: 'ESA WorldCover 10 m land map', pub: 'European Space Agency', lic: 'CC BY 4.0', year: '2021', prov: 'Derived',
    use: 'Buildings, trees, and water surfaces across central Bengaluru for estimating rainwater runoff.', url: 'https://esa-worldcover.org' },
  { title: 'WorldPop 2020 population', pub: 'WorldPop / Univ. of Southampton', lic: 'CC BY 4.0', year: '2020', prov: 'Modelled',
    use: 'Resident estimates inside each drainage area and ward.', url: 'https://www.worldpop.org' },
  { title: 'Open-Meteo weather forecast', pub: 'Open-Meteo', lic: 'CC BY 4.0', year: 'Live', prov: 'Estimated',
    use: 'Live 7-day weather forecast for Bengaluru.', url: 'https://open-meteo.com' },
  { title: 'India Meteorological Department (IMD) rain records', pub: 'IMD / MoES', lic: 'GoI Open Data', year: '1901–2025', prov: 'Observed',
    use: '125 years of Bengaluru monthly rain records (1991–2020 average = 1,077.1 mm).', url: 'https://mausam.imd.gov.in' },
  { title: 'Mod Foundation · Stormwater & the City', pub: 'Mod Foundation / Oorvani / BSF', lic: 'Open civic GIS', year: '2024–2025', prov: 'Reference',
    use: 'Main and feeder storm drains, ward boundaries, existing and lost lakes, and field surveys.', url: 'https://mod-foundation.github.io/' },
  { title: 'OpenFreeMap', pub: 'OpenFreeMap / OpenStreetMap', lic: 'ODbL', year: '2024–2025', prov: 'Reference',
    use: 'Background street map tiles and street names.', url: 'https://openfreemap.org' },
  { title: 'MapLibre GL JS', pub: 'MapLibre', lic: 'BSD-3-Clause', year: 'v4.7.1', prov: 'Reference',
    use: 'Interactive map viewer.', url: 'https://maplibre.org' },
  { title: 'Chart.js', pub: 'Chart.js contributors', lic: 'MIT', year: 'v4.4.1', prov: 'Reference',
    use: 'Rain and complaint charts.', url: 'https://www.chartjs.org' },
  { title: 'Project field audits & BBMP 2025 records', pub: 'Provided by the project team', lic: 'Project dataset', year: '2024–2025', prov: 'Observed',
    use: 'Drain audit forms (form-1/2/3.csv), Jan–Jun 2025 BBMP complaint log (grievnace.csv), flood/lake KML maps, and visual terrain hillshade.', url: null },
];

async function renderSources() {
  const T = I18N[state.lang];
  const v = await loadJSON('validation.json');
  const rows = v ? (Array.isArray(v) ? v : (v.checks || [])) : null;
  const gv = v?.grievance_validation;
  const fmtSp = r => (r && r.rho != null ? `ρ = ${r.rho}, p = ${r.p_value} (n = ${r.n})` : `n = ${r?.n ?? 0}`);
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
    <div class="muted">${esc(c.pub)} · ${esc(c.year)}</div>
    <p style="margin:4px 0 0">${esc(c.use)}</p>
  </div>`).join('');

  panel.innerHTML = `<h2>${esc(T.aboutTitle)}</h2>
    <div class="what-box">
      <b>${esc(T.whatTitle)}</b>
      <p style="margin:4px 0 0">${T.whatAboutBody}</p>
    </div>
    <div class="notice">
      <b>${esc(T.honestTitle)}</b>
      <p style="margin:4px 0 0">${esc(T.honestBody)}</p>
    </div>
    <details><summary>${T.researchersSummary}</summary><div>
      ${gv && loc && rte ? `<p><b>Validation diagnosis:</b> ${esc(gv.diagnosis)}</p>
        <p class="muted">${esc(gv.method)}</p>
        <table><thead><tr><th>BBMP water/drain complaints</th><th>Local waterlogging risk</th><th>Routed conveyance index</th></tr></thead><tbody>
          ${valRow('Jan–Jun 2025 · Raw counts', loc.all_jan_jun?.raw_counts, rte.all_jan_jun?.raw_counts)}
          ${valRow('Jan–Jun 2025 · Per km²', loc.all_jan_jun?.per_ward_area_km2, rte.all_jan_jun?.per_ward_area_km2)}
          ${valRow('Jan–Jun 2025 · Per 10k pop', loc.all_jan_jun?.per_10k_population, rte.all_jan_jun?.per_10k_population)}
          ${valRow('May–Jun onset · Raw counts', loc.monsoon_may_jun?.raw_counts, rte.monsoon_may_jun?.raw_counts)}
          ${valRow('May–Jun onset · Per km²', loc.monsoon_may_jun?.per_ward_area_km2, rte.monsoon_may_jun?.per_ward_area_km2)}
          ${valRow('May–Jun onset · Per 10k pop', loc.monsoon_may_jun?.per_10k_population, rte.monsoon_may_jun?.per_10k_population)}
        </tbody></table>
        ${drv ? `<details style="margin-top:8px"><summary>Single physical drivers vs complaints / km² (n = 38)</summary><div><table><thead><tr><th>Local driver</th><th>Jan–Jun 2025</th><th>May–Jun onset</th></tr></thead><tbody>
          ${Object.entries(drv).map(([k, val]) => `<tr><td>${esc(drvLabels[k] || k)}</td><td>${esc(fmtSp(val.vs_all_per_km2))}</td><td>${esc(fmtSp(val.vs_mayjun_per_km2))}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
        <p class="muted" style="margin-top:8px"><b>Did the local index validate?</b> No — all correlations stay near zero (p &gt; 0.05). ${esc(gv.limits)}</p>` : '<span class="muted">Validation data not built yet.</span>'}
      <hr style="border:0;border-top:1px solid var(--line);margin:10px 0">
      <p class="muted"><b>Elevation note:</b> Visual terrain hillshade (<code>mod-foundation_DEM.tif</code>) is Reference / visual only. Elevation and slope use Copernicus GLO-30 (30 m).</p>
      ${rows ? `<table><tbody>${rows.map(r => `<tr><td><b>${esc(r.check ?? '')}</b></td><td>${esc(r.result ?? '')}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="muted" style="margin-top:8px"><b>What is needed for exact flood depth forecasts:</b> Sub-hourly rain gauges across neighbourhoods, river water-level sensors, surveyed drain cross-sections, and mapped flood-water heights.</p>
    </div></details>
    <h3>Dataset &amp; Map Credits</h3>
    ${cardsHtml}`;
}

// ---- map options (layer panel) -------------------------------------------------------------
function buildLayerPanel() {
  const T = I18N[state.lang];
  const box = document.getElementById('layer-panel');
  const layerListHtml = THEMES.map((t, ti) => `<div class="theme">${esc(T.themes[ti] || t)}</div>` + LAYERS.filter(L => L.theme === t).map(L => {
    const ok = loaded.has(L.id);
    return `<div class="lrow ${ok ? '' : 'off'}" data-id="${L.id}"><input type="checkbox" ${ok ? '' : 'disabled'} ${ok && map.getLayoutProperty(L.id, 'visibility') === 'visible' ? 'checked' : ''} aria-label="${esc(L.name)}">
      <span>${esc(L.name)}</span>
      ${ok ? `<input type="range" min="0" max="1" step="0.05" value="${L.opacity ?? 1}" aria-label="Opacity for ${esc(L.name)}">` : '<small>not built</small>'}</div>`;
  }).join('')).join('');
  box.innerHTML = `<label class="lrow"><input type="radio" name="base" value="map" checked> ${esc(T.mapRadio)}</label>
    <label class="lrow"><input type="radio" name="base" value="sat"> ${esc(T.satRadio)}</label>
    <details style="margin-top:8px"><summary>${esc(T.moreDetails)}</summary><div>${layerListHtml}</div></details>`;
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
  map.addLayer({ id: 'cascade-net', source: 'cascade-net', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['coalesce', ['get', 'risk_color'], '#1f6a3a'], 'line-width': 4.5 } });
  map.addSource('cascade-hops', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'cascade-hops', source: 'cascade-hops', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['case', ['==', ['get', 'hop'], 0], '#ffae00', '#663a8c'], 'line-width': ['case', ['==', ['get', 'hop'], 0], 10, ['max', 5, ['-', 9, ['get', 'hop']]]], 'line-opacity': 0.75 } });
  if (map.getStyle()?.glyphs) {
    map.addLayer({ id: 'cascade-hop-labels', source: 'cascade-hops', type: 'symbol',
      layout: { 'symbol-placement': 'line-center', 'text-field': ['get', 'hop_label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': '#2b1e12', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.6 } });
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
  panel.querySelector('#detail').innerHTML = reachCard(p, { up: upIds.length, down: down.length }, stats, zonal, state.lang);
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
  box.innerHTML = watershedCard(feature.properties, zonal?.watersheds?.[id], ids, upStats, withUp, zonal, state.lang);
  box.querySelector('#incl-up').onchange = e => { includeUp = e.target.checked; selectWatershed(feature, includeUp); };
}

const KIND_RANK = { circle: 0, line: 1, fill: 2 };
function nearestContext(lngLat) {
  const pt = [lngLat.lng, lngLat.lat];
  return {
    pt,
    nd: nearestFeature(pt, loaded.get('primary_drains')) || nearestFeature(pt, loaded.get('secondary_drains')),
    nl: nearestFeature(pt, loaded.get('lakes_existing'), true) || nearestFeature(pt, loaded.get('lakes_lost'), true),
    nw: nearestFeature(pt, loaded.get('wards'), true),
    nf: nearestFeature(pt, loaded.get('flood_prone')),
    ns: nearestFeature(pt, loaded.get('subbasins'), true),
  };
}

function renderNearest(ctx) {
  const T = I18N[state.lang];
  const nb = panel.querySelector('#nearest-box');
  if (!nb) return;
  const dStr = r => (!r ? '–' : r.inside ? T.rightHere : T.awayM(fmt(r.distKm * 1000, 0)));
  const lakeLine = ctx.nl ? `<b>${esc(ctx.nl.f.properties.name ?? '–')}</b> (${dStr(ctx.nl)})` : '–';
  const floodLine = ctx.nf ? `<b>${esc(ctx.nf.f.properties.name ?? '–')}</b> (${dStr(ctx.nf)})` : '–';
  const drainLine = ctx.nd ? `<b>${esc(ctx.nd.f.properties.name ?? '–')}</b> (${dStr(ctx.nd)})` : '–';
  const wardLine = ctx.nw ? `<b>${esc(ctx.nw.f.properties.name ?? '–')}</b>` : '–';
  const subLine = ctx.ns ? `<b>${esc(ctx.ns.f.properties.name ?? '–')}</b> (${dStr(ctx.ns)})` : '–';
  nb.innerHTML = `<div class="stopcard" style="min-height:0;margin-top:10px">
    <h3>${esc(T.nearestTitle)}</h3>
    <p style="margin:6px 0">${state.lang === 'kn'
      ? `ಹತ್ತಿರದ ಕೆರೆ ${lakeLine}. ಹತ್ತಿರದ ಪ್ರವಾಹ ತಾಣ ${floodLine}.`
      : `The nearest lake is ${lakeLine}. The nearest known flood spot is ${floodLine}.`}</p>
    <p style="margin:4px 0" class="muted">${esc(T.nearDrain)}: ${drainLine} · ${esc(T.nearWard)}: ${wardLine} · ${esc(T.nearDrainArea)}: ${subLine}</p>
  </div>`;
}

function wireInteractions() {
  const ids = LAYERS.filter(L => loaded.has(L.id) && L.kind !== 'raster').map(L => L.id);
  map.on('click', e => {
    if (state.view === 'journey') return;
    if (state.view === 'start' && startHandle) {
      startHandle.showResultFor(e.lngLat);
      return;
    }
    let ctx = null;
    if (state.view === 'explorer') {
      ctx = nearestContext(e.lngLat);
      renderNearest(ctx);
    }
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
    box.innerHTML = featureCard(L, hit.properties, ctx, state.lang);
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

// ---- map search ----------------------------------------------------------------------------
const search = document.getElementById('search'), res = document.getElementById('search-results');
search.oninput = () => {
  const T = I18N[state.lang];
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
  res.innerHTML = hits.length
    ? hits.map((h, i) => `<li data-i="${i}" role="option" tabindex="0">${esc(h.n)} <small>${esc(h.L.name)}</small></li>`).join('')
    : `<li role="option"><small>${esc(T.searchEmpty)}</small></li>`;
  res.onclick = e => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const h = hits[+li.dataset.i];
    const [lng, lat] = geomCentre(h.f.geometry);
    map.flyTo({ center: [lng, lat], zoom: 13 });
    res.hidden = true;
    if (state.view === 'start' && startHandle) startHandle.showResultFor({ lng, lat }, h.n);
  };
};

document.getElementById('whole').onclick = () => map.fitBounds(BOUNDS, { padding: 30, pitch: 0, bearing: 0 });
document.getElementById('shot').onclick = () => map.once('idle', () => { const a = document.createElement('a'); a.download = 'vrishabhavati-map.png'; a.href = map.getCanvas().toDataURL('image/png'); a.click(); }) && map.triggerRepaint();
