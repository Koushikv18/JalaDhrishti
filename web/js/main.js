import { loadJSON, clearLoadCache, esc, fmt, buildTopology, upstreamLevels, downstreamIds, lineFC, weightedStats, upstreamWatersheds, nearestFeature, interiorPoint, fuzzyMatchScore, stripWardNum } from './data.js';
import { LAYERS, THEMES, addLayer, layerIds, setOpacity } from './layers.js';
import { renderLegend } from './legend.js';
import { renderStory, stopStory } from './story.js';
import { renderStart, renderReview, renderCascade, renderReport, renderRegistry, renderMaintenance, renderGovernance, drainTraceCard, downloadWardCard, featureCard, destroyCharts, reachCard, watershedCard, resolveWardFeature } from './panels.js';
import { fetchHealth } from './advisor.js';

const BOUNDS = [[77.38, 12.85], [77.61, 13.05]]; // Vrishabhavati valley extent
const FIRST_TIP_KEY = 'jala_first_tip_seen_v1';
const FONT_SIZE_KEY = 'jala_font_size_v1';
const CORE_LAYERS = ['basin', 'wards', 'flood_prone', 'lakes_existing', 'lakes_lost', 'primary_drains', 'bottlenecks'];
const LAYER_BY_ID = new Map(LAYERS.map(L => [L.id, L]));

const panel = document.getElementById('panel');
const note = document.getElementById('map-note');
const legendEl = document.getElementById('map-legend');
const loadingEl = document.getElementById('map-loading');
const loadingTxt = document.getElementById('map-loading-txt');

const loaded = new Map();
const pendingLoads = new Map();
const hoveredWired = new Set();
let imgBoundsCache = null;

const state = {
  view: 'start',
  chapter: 0,
  lang: 'en',
  legCollapsed: matchMedia('(max-width: 860px)').matches,
  lastStartSel: null,
  fontSizePx: 16,
};
let story = null;
let startHandle = null;
let reportHandle = null;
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
    registry: 'Drain Registry',
    maintenance: 'Maintenance',
    governance: 'Governance',
    report: 'Report an issue',
    review: 'Rain & Complaints',
    sources: 'About the data',
    demoBtn: '▶ Quick tour',
    stopDemoBtn: '⏹ Stop tour',
    langBtn: 'ಕನ್ನಡ',
    langAria: 'Switch language to Kannada',
    mapOptions: 'Map options',
    searchPh: 'Search area, ward, lake or drain…',
    searchEmpty: 'No match, try a nearby area like Kengeri or Peenya.',
    tipTitle: 'How to use this map:',
    tipBody: 'Tap any spot on the map to check flood risk, or zoom in with + and −.',
    mapLoading: 'Loading map…',
    loadErr: 'Could not load map data. Please check your connection and try again.',
    retryBtn: 'Retry loading map',
    mapRadio: 'Map',
    satRadio: 'Satellite',
    moreDetails: 'Show more details (map layers)',
    explorerTitle: 'Explore the map',
    explorerWhat: 'Browse flood hotspots, surviving vs lost lakes, blocked drains, and water flow paths across the valley. <b>Key finding:</b> Flood spots cluster closely where lost lakes and main drains meet dense roads.',
    explorerPrompt: 'Pick a question above or tap anywhere on the map to see the nearest lake, drain, and flood spot.',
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
    whatAboutBody: 'Where every map layer, rain chart, and drain survey comes from — and where our data still has gaps. <b>Key finding:</b> Flood scores are map and survey estimates, not live water sensors in your street.',
    honestTitle: 'Honest check: Did risk scores match 2025 civic complaints?',
    honestBody: 'No. Even after separating street waterlogging risk from river flow, our map scores did not predict which wards filed the most water complaints (statistics in "For researchers" below). High-complaint southern wards report many street-drain issues where field surveys and flood polygons are sparse.',
    researchersSummary: 'For researchers: statistical checks, coverage gaps &amp; calibration',
    themes: ['Valley & land', 'Drains & what is beside them', 'Lakes & wetlands', 'Flood spots', 'More background layers'],
    lenses: [
      { id: 'flood', label: 'Where does it flood?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'Shows 40 recorded flood spots and 89 low at-risk spots along Vrishabhavati’s main storm drains.' },
      { id: 'lakes', label: 'Which lakes are lost?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: 'Compares 69 lakes alive today (blue) against 54 lost or built-over lake beds (brown, ~224 ha inside the valley).' },
      { id: 'blocked', label: 'Where are drains blocked?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: 'Shows 285 field-audited blocked drain spots (stagnant water, solid waste, past flooding) and drain-side land use.' },
      { id: 'drainsto', label: 'Where does rain here flow?', layers: ['basin', 'watersheds', 'rivers', 'drain_registry', 'primary_drains', 'subbasins'], desc: 'Tap any blue river line or drain segment to trace uphill flow entering and downstream path out, or tap anywhere on the map.' },
    ],
  },
  kn: {
    start: 'ಇಲ್ಲಿ ಪ್ರಾರಂಭಿಸಿ',
    journey: 'ಕಣಿವೆ ಕಥೆ',
    cascade: 'ಮಳೆ ಬಂದರೆ?',
    explorer: 'ನಕ್ಷೆ ನೋಡಿ',
    registry: 'ಕಾಲುವೆ ಪಟ್ಟಿ',
    maintenance: 'ನಿರ್ವಹಣೆ',
    governance: 'ಆಡಳಿತ ವರದಿ',
    report: 'ಸಮಸ್ಯೆ ವರದಿ ಮಾಡಿ',
    review: 'ಮಳೆ ಮತ್ತು ದೂರುಗಳು',
    sources: 'ಮಾಹಿತಿಯ ಬಗ್ಗೆ',
    demoBtn: '▶ ತ್ವರಿತ ನೋಟ',
    stopDemoBtn: '⏹ ನಿಲ್ಲಿಸಿ',
    langBtn: 'EN',
    langAria: 'Switch language to English',
    mapOptions: 'ನಕ್ಷೆ ಆಯ್ಕೆಗಳು',
    searchPh: 'ಏರಿಯಾ, ವಾರ್ಡ್, ಕೆರೆ ಅಥವಾ ಕಾಲುವೆ ಹುಡುಕಿ…',
    searchEmpty: 'ಯಾವುದೇ ಫಲಿತಾಂಶವಿಲ್ಲ, ಕೆಂಗೇರಿ ಅಥವಾ ಪೀಣ್ಯ ಪ್ರಯತ್ನಿಸಿ.',
    tipTitle: 'ನಕ್ಷೆ ಬಳಸುವ ವಿಧಾನ:',
    tipBody: 'ಅಪಾಯ ತಿಳಿಯಲು ನಕ್ಷೆಯ ಮೇಲೆ ಎಲ್ಲಿಯಾದರೂ ಒತ್ತಿ, ಅಥವಾ + / − ಮೂಲಕ ಜೂಮ್ ಮಾಡಿ.',
    mapLoading: 'ನಕ್ಷೆ ಲೋಡ್ ಆಗುತ್ತಿದೆ…',
    loadErr: 'ನಕ್ಷೆ ಮಾಹಿತಿ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಇಂಟರ್ನೆಟ್ ಸಂಪರ್ಕ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.',
    retryBtn: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    mapRadio: 'ಸಾಮಾನ್ಯ ನಕ್ಷೆ',
    satRadio: 'ಉಪಗ್ರಹ ಚಿತ್ರ',
    moreDetails: 'ಹೆಚ್ಚಿನ ಪದರಗಳನ್ನು ತೋರಿಸಿ (ನಕ್ಷೆ ಪದರಗಳು)',
    explorerTitle: 'ನಕ್ಷೆ ನೋಡಿ',
    explorerWhat: 'ಪ್ರವಾಹ ತಾಣಗಳು, ಇರುವ ಮತ್ತು ಮುಚ್ಚಿದ ಕೆರೆಗಳು, ಹಾಗೂ ಕಾಲುವೆ ತಡೆಗಳನ್ನು ಇಲ್ಲಿ ಪರಿಶೀಲಿಸಿ. <b>ಮುಖ್ಯ ಅಂಶ:</b> ಕೆರೆ ಜಾಗ ಕಳೆದುಕೊಂಡ ಮತ್ತು ಮುಖ್ಯ ಕಾಲುವೆ ಸೇರುವ ಭಾಗಗಳಲ್ಲಿ ಹೆಚ್ಚು ಪ್ರವಾಹ ತಾಣಗಳಿವೆ.',
    explorerPrompt: 'ಮೇಲಿನ ಪ್ರಶ್ನೆ ಒತ್ತಿ ಅಥವಾ ಹತ್ತಿರದ ಕೆರೆ, ಕಾಲುವೆ ಮತ್ತು ಪ್ರವಾಹ ಸ್ಥಳ ನೋಡಲು ನಕ್ಷೆ ಮೇಲೆ ಒತ್ತಿ.',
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
    honestBody: 'ಇಲ್ಲ. ಬೀದಿ ನೀರು ನಿಲ್ಲುವ ಅಪಾಯವನ್ನು ಬೇರ್ಪಡಿಸಿದ ನಂತರವೂ ನಮ್ಮ ಅಂಕಗಳು ನಾಗರಿಕ ದೂರುಗಳ ಸಂಖ್ಯೆಗೆ ಬಲವಾಗಿ ಹೊಂದಿಕೆಯಾಗಲಿಲ್ಲ (ಅಂಕಿಅಂಶಗಳು ಕೆಳಗಿನ "ಸಂಶೋಧಕರಿಗೆ" ವಿಭಾಗದಲ್ಲಿವೆ).',
    researchersSummary: 'ಸಂಶೋಧಕರಿಗೆ: ಅಂಕಿಅಂಶಗಳ ಪರಿಶೀಲನೆ ಮತ್ತು ಮಾಹಿತಿ ಕೊರತೆಗಳು',
    creditsTitle: 'ಡೇಟಾಸೆಟ್ ಮತ್ತು ನಕ್ಷೆ ಮೂಲಗಳು',
    provNames: { Observed: 'ದಾಖಲಿತ', Derived: 'ಲೆಕ್ಕಾಚಾರ', Estimated: 'ಅಂದಾಜು', Modelled: 'ಮಾದರಿ', Reference: 'ಉಲ್ಲೇಖ' },
    layerNames: {
      basin: 'ವೃಷಭಾವತಿ ಕಣಿವೆ ಗಡಿ',
      watersheds: 'ಮೇಲ್ ಮತ್ತು ಕೆಳ ಜಲಾನಯನ ಪ್ರದೇಶ',
      wards: 'ಬೆಂಗಳೂರು ವಾರ್ಡ್‌ಗಳು (2025 ದೂರುಗಳು)',
      dem: 'ಭೂಪ್ರದೇಶ ನೆರಳು ಚಿತ್ರ (ದೃಶ್ಯಕ್ಕೆ ಮಾತ್ರ)',
      rivers: 'ಮುಖ್ಯ ನದಿ ಪಾತ್ರ',
      drain_registry: 'ಕಾಲುವೆ ಜಾಲದ ಪಟ್ಟಿ',
      rajakaluve_health: 'ರಾಜಕಾಲುವೆ ಆರೋಗ್ಯ ಸೂಚ್ಯಂಕ',
      capacity_deficit: 'ಕಾಲುವೆ ಸಾಮರ್ಥ್ಯ ಕೊರತೆ',
      buffer_pressure: 'ಬಫರ್ ಒತ್ತಡ',
      connectivity_audit: 'ಸಂಪರ್ಕ ತಪಾಸಣೆ',
      primary_drains: 'ಮುಖ್ಯ ರಾಜಕಾಲುವೆಗಳು',
      secondary_drains: 'ಬೀದಿ ಕಾಲುವೆಗಳು',
      missing_roadside_drains: 'ಕಾಲುವೆ ಇಲ್ಲದ ರಸ್ತೆಗಳು',
      settlements: 'ನಗರ ವಸತಿ ಪ್ರದೇಶಗಳು',
      typology: 'ಕಾಲುವೆ ಅಂಚಿನಲ್ಲಿ ಏನಿದೆ',
      bottlenecks: 'ಕಾಲುವೆ ತಡೆಗಳು ಮತ್ತು ಹಿಂದಿನ ಪ್ರವಾಹ',
      obstruction_candidates: 'ಅಡಚಣೆ ಶಂಕಿತ ಸ್ಥಳಗಳು',
      lakes_existing: 'ಇಂದಿಗೂ ಇರುವ ಕೆರೆಗಳು',
      lakes_lost: 'ಕಳೆದುಹೋದ / ಮುಚ್ಚಿದ ಕೆರೆಗಳು',
      retention_candidates: 'ನೀರು ಹಿಡಿದಿಡುವ ಮತ್ತು ಮರುಪೂರಣ ಸ್ಥಳಗಳು',
      wetlands: 'ತೇವಭೂಮಿಗಳು',
      flood_prone: 'ಪ್ರವಾಹ ಪೀಡಿತ ತಾಣಗಳು',
      vulnerable: 'ತಗ್ಗು / ಅಪಾಯದ ಸ್ಥಳಗಳು',
      subbasins: 'ಬೆಂಗಳೂರು 5 ಕಣಿವೆ ಪ್ರದೇಶಗಳು',
      gba_boundary: 'ಬೆಂಗಳೂರು ನಗರ ಗಡಿ',
      slopes: 'ಇಳಿಜಾರು ವಲಯಗಳು',
    },
    themes: ['ಕಣಿವೆ ಮತ್ತು ಭೂಪ್ರದೇಶ', 'ಕಾಲುವೆಗಳು', 'ಕೆರೆಗಳು ಮತ್ತು ತೇವಭೂಮಿ', 'ಪ್ರವಾಹ ತಾಣಗಳು', 'ಇತರ ಪದರಗಳು'],
    lenses: [
      { id: 'flood', label: 'ಪ್ರವಾಹ ಎಲ್ಲಿ ಬರುತ್ತದೆ?', layers: ['basin', 'flood_prone', 'vulnerable', 'primary_drains', 'rivers'], desc: 'ವೃಷಭಾವತಿ ಮುಖ್ಯ ಕಾಲುವೆಗಳ ಪಕ್ಕದ 40 ಪ್ರವಾಹ ತಾಣಗಳು ಮತ್ತು 89 ತಗ್ಗು ಸ್ಥಳಗಳನ್ನು ತೋರಿಸುತ್ತದೆ.' },
      { id: 'lakes', label: 'ಯಾವ ಕೆರೆಗಳು ಕಳೆದುಹೋಗಿವೆ?', layers: ['basin', 'lakes_existing', 'lakes_lost', 'wetlands'], desc: '69 ಇರುವ ಕೆರೆಗಳು ಮತ್ತು 54 ಮುಚ್ಚಿದ / ಒತ್ತುವರಿ ಕೆರೆಗಳನ್ನು (~224 ಹೆಕ್ಟೇರ್) ತೋರಿಸುತ್ತದೆ.' },
      { id: 'blocked', label: 'ಕಾಲುವೆಗಳು ಎಲ್ಲಿ ತಡೆದಿವೆ?', layers: ['basin', 'bottlenecks', 'typology', 'primary_drains'], desc: '285 ಕಾಲುವೆ ತಡೆಗಳು ಮತ್ತು ಕಾಲುವೆ ಅಂಚಿನ ಕಟ್ಟಡಗಳ ವಿವರ ತೋರಿಸುತ್ತದೆ.' },
      { id: 'drainsto', label: 'ನಮ್ಮ ಬೀದಿ ನೀರು ಎಲ್ಲಿಗೆ ಹರಿಯುತ್ತದೆ?', layers: ['basin', 'watersheds', 'rivers', 'drain_registry', 'primary_drains', 'subbasins'], desc: 'ನೀರಿನ ಹರಿವು ನೋಡಲು ನದಿ ಅಥವಾ ಕಾಲುವೆ ಗೆರೆ ಒತ್ತಿ.' },
    ],
  },
};

const map = new maplibregl.Map({
  container: 'map', style: 'https://tiles.openfreemap.org/styles/liberty',
  canvasContextAttributes: { preserveDrawingBuffer: true }, bounds: BOUNDS, fitBoundsOptions: { padding: 30 }, attributionControl: { compact: true },
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new maplibregl.FullscreenControl(), 'bottom-left');
const collapseAttribution = () => {
  const attrib = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  if (attrib) {
    attrib.removeAttribute('open');
    attrib.classList.remove('maplibregl-compact-show');
  }
};
collapseAttribution();
map.once('load', collapseAttribution);

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMPTY = { type: 'FeatureCollection', features: [] };
let traceTimer = null, includeUp = false;

const QUERY_DEBUG = new URLSearchParams(location.search).has('debug');
const DEBUG_MODE = QUERY_DEBUG || location.hash.includes('debug');
if (DEBUG_MODE) window.jala = { map, state };

async function initDevHealthBanner() {
  if (!QUERY_DEBUG) return;
  let bar = document.getElementById('dev-health-status');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'dev-health-status';
    bar.className = 'dev-health';
    bar.textContent = 'Dev AI status: checking /health…';
    document.querySelector('main.layout')?.before(bar);
  }
  const h = await fetchHealth();
  if (h?.ok && h.providers) {
    bar.textContent = `Dev AI status · Gemini configured: ${h.providers.gemini ? 'yes' : 'no'} · OpenAI configured: ${h.providers.openai ? 'yes' : 'no'}`;
  } else {
    bar.textContent = 'Dev AI status · Proxy unreachable (offline template mode active)';
  }
}

const vis = (L, on) => layerIds(L).forEach(id => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));

function wireLayerCursor(id) {
  if (hoveredWired.has(id)) return;
  const L = LAYER_BY_ID.get(id);
  if (!L || L.kind === 'raster') return;
  hoveredWired.add(id);
  map.on('mouseenter', id, () => (map.getCanvas().style.cursor = 'pointer'));
  map.on('mouseleave', id, () => (map.getCanvas().style.cursor = ''));
}

function showLoadError(msg) {
  const T = I18N[state.lang];
  note.hidden = false;
  note.innerHTML = `<p style="margin:0 0 8px">${esc(msg || T.loadErr)}</p>
    <button type="button" id="retry-load-btn" class="btn">${esc(T.retryBtn)}</button>`;
  note.querySelector('#retry-load-btn').onclick = async () => {
    note.hidden = true;
    clearLoadCache();
    loadingEl.hidden = false;
    await ensureLayers(CORE_LAYERS);
    loadingEl.hidden = true;
    setView(state.view, true);
  };
}

async function ensureLayers(ids) {
  const needIds = [...new Set(ids)].filter(id => LAYER_BY_ID.has(id) && !loaded.has(id));
  if (!needIds.length) return [];
  const needRaster = needIds.some(id => LAYER_BY_ID.get(id).kind === 'raster');
  if (needRaster && !imgBoundsCache) {
    imgBoundsCache = await loadJSON('img/bounds.json');
  }
  const tasks = needIds.map(id => {
    if (!pendingLoads.has(id)) {
      const L = LAYER_BY_ID.get(id);
      const p = (L.kind === 'raster' ? Promise.resolve(Boolean(imgBoundsCache?.[L.imgKey])) : loadJSON(L.file))
        .then(data => {
          pendingLoads.delete(id);
          if (data && !loaded.has(id)) {
            if (addLayer(map, L, data, imgBoundsCache)) {
              loaded.set(id, data);
              wireLayerCursor(id);
            }
          }
          return data;
        });
      pendingLoads.set(id, p);
    }
    return pendingLoads.get(id);
  });
  const res = await Promise.all(tasks);
  syncPanel();
  return res;
}

const api = {
  map, state,
  available: id => Boolean(LAYER_BY_ID.has(id)),
  async setScene(ids, cam) {
    await ensureLayers(ids);
    for (const L of LAYERS) if (loaded.has(L.id)) vis(L, ids.includes(L.id));
    syncPanel();
    updateLegend();
    if (cam) map.easeTo({ ...cam, duration: reduceMotion ? 0 : 1200 });
  },
};

function dismissFirstTip() {
  const tip = document.getElementById('first-tip');
  if (!tip || tip.hidden) return;
  tip.hidden = true;
  try { localStorage.setItem(FIRST_TIP_KEY, '1'); } catch { /* ignore */ }
}

function initFirstTip() {
  const tip = document.getElementById('first-tip');
  const closeBtn = document.getElementById('first-tip-close');
  if (!tip || !closeBtn) return;
  try {
    if (localStorage.getItem(FIRST_TIP_KEY)) return;
  } catch { /* ignore */ }
  tip.hidden = false;
  closeBtn.onclick = dismissFirstTip;
  map.once('click', dismissFirstTip);
}

function applyFontSize(px) {
  const clamped = Math.max(16, Math.min(20, Number(px) || 16));
  state.fontSizePx = clamped;
  document.documentElement.style.fontSize = `${clamped}px`;
  const dec = document.getElementById('font-dec');
  const inc = document.getElementById('font-inc');
  if (dec) dec.disabled = clamped <= 16;
  if (inc) inc.disabled = clamped >= 20;
  try { localStorage.setItem(FONT_SIZE_KEY, String(clamped)); } catch { /* ignore */ }
}

function syncNavFades() {
  const nav = document.getElementById('nav');
  const wrap = document.getElementById('nav-wrap');
  if (!nav || !wrap) return;
  wrap.classList.toggle('can-left', nav.scrollLeft > 4);
  wrap.classList.toggle('can-right', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 4);
}

function centerActiveNav(instant = false) {
  const act = document.querySelector('#nav button.active');
  if (act) {
    act.scrollIntoView({ behavior: (reduceMotion || instant) ? 'auto' : 'smooth', inline: 'center', block: 'nearest' });
  }
  syncNavFades();
}

function initFontControls() {
  let saved = 16;
  try { saved = Number(localStorage.getItem(FONT_SIZE_KEY) || 16); } catch { /* ignore */ }
  applyFontSize(saved);
  document.getElementById('font-dec').onclick = () => applyFontSize(state.fontSizePx - 2);
  document.getElementById('font-inc').onclick = () => applyFontSize(state.fontSizePx + 2);
  const aaGroup = document.getElementById('aa-group');
  const aaBtn = document.getElementById('aa-btn');
  if (aaBtn && aaGroup) {
    aaBtn.onclick = e => {
      e.stopPropagation();
      const open = aaGroup.classList.toggle('open');
      aaBtn.setAttribute('aria-expanded', String(open));
    };
    document.addEventListener('click', e => {
      if (!aaGroup.contains(e.target)) {
        aaGroup.classList.remove('open');
        aaBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }
  const nav = document.getElementById('nav');
  nav?.addEventListener('scroll', syncNavFades, { passive: true });
  addEventListener('resize', () => centerActiveNav(true));
  setTimeout(() => centerActiveNav(true), 0);
}

function parseWardHash() {
  const m = location.hash.match(/ward=([^&]+)/i);
  if (!m) return null;
  const raw = decodeURIComponent(m[1]).trim();
  const wardsFC = loaded.get('wards');
  if (!raw || !wardsFC?.features) return null;
  // Match leading ward number or ward name
  const byNum = wardsFC.features.find(f => {
    const numMatch = String(f.properties?.name || '').match(/^(\d+)\s*-/);
    return numMatch && numMatch[1] === raw;
  });
  if (byNum) {
    const [lng, lat] = interiorPoint(byNum.geometry);
    return { lngLat: { lng, lat }, customPlace: byNum.properties.name, updateHash: false };
  }
  const byName = resolveWardFeature(raw, wardsFC);
  return byName ? { lngLat: { lng: byName.lng, lat: byName.lat }, customPlace: byName.wardName, updateHash: false } : null;
}

map.on('error', e => {
  const msg = String(e?.error?.message || '');
  if (/tile|style|openfreemap|network|failed to fetch/i.test(msg) && !loaded.size) {
    showLoadError();
  }
});

map.on('load', async () => {
  initFontControls();
  map.addSource('esri', { type: 'raster', tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], tileSize: 256, attribution: 'Esri World Imagery' });
  map.addLayer({ id: 'esri', type: 'raster', source: 'esri', layout: { visibility: 'none' } });

  loadingTxt.textContent = I18N[state.lang].mapLoading;
  loadingEl.hidden = false;
  await ensureLayers(CORE_LAYERS);
  loadingEl.hidden = true;

  if (!loaded.has('wards') || !loaded.has('basin')) {
    showLoadError();
  }
  initTraceOverlays();
  wireInteractions();
  buildLayerPanel();
  initFirstTip();
  initDevHealthBanner();

  const initialWard = parseWardHash();
  if (initialWard) state.lastStartSel = initialWard;
  setView('start');
});

// ---- views ---------------------------------------------------------------------------------
function stopDemo() {
  if (demoTimer) { clearTimeout(demoTimer); demoTimer = null; }
  const db = document.getElementById('demo-btn');
  if (db) db.textContent = I18N[state.lang].demoBtn;
}

async function setView(v, keepDemo = false) {
  if (!keepDemo) stopDemo();
  state.view = v;
  stopStory(); destroyCharts(); story = null; startHandle = null; reportHandle = null; clearTrace();
  panel.scrollTop = 0; // Always reset panel scroll to top on tab switch
  const T = I18N[state.lang];
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  centerActiveNav();

  if (v === 'start') {
    await api.setScene(['basin', 'flood_prone', 'lakes_existing', 'lakes_lost', 'primary_drains'], { pitch: 0, bearing: 0 });
    startHandle = renderStart(panel, {
      loaded,
      api,
      map,
      lang: state.lang,
      panelEl: panel,
      initialSelection: state.lastStartSel,
      onNavigate: nextV => setView(nextV),
      onStateChange: sel => { state.lastStartSel = sel; },
    });
  } else if (v === 'journey') {
    story = api;
    await renderStory(panel, api);
  } else if (v === 'cascade') {
    await api.setScene(['basin', 'primary_drains', 'lakes_existing', 'lakes_lost', 'flood_prone', 'bottlenecks'], { pitch: 0, bearing: 0 });
    await renderCascade(panel, map, state.lang);
  } else if (v === 'explorer') {
    const lenses = T.lenses;
    const defIds = LAYERS.filter(L => L.on).map(L => L.id);
    await api.setScene(defIds, { pitch: 0, bearing: 0 });
    panel.innerHTML = `<h2>${esc(T.explorerTitle)}</h2>
      <div class="what-box"><b>${esc(T.whatTitle)}</b><p style="margin:4px 0 0">${T.explorerWhat}</p></div>
      <div class="row" id="lens-bar">
        ${lenses.map(l => `<button type="button" class="btn ghost lens-btn" data-lens="${l.id}" style="flex:1 1 46%;font-size:.875rem">${esc(l.label)}</button>`).join('')}
      </div>
      <p id="lens-desc" class="muted">${esc(T.explorerPrompt)}</p>
      <div id="detail"></div>
      <div id="nearest-box"></div>`;
    panel.querySelectorAll('.lens-btn').forEach(btn => {
      btn.onclick = async () => {
        const l = lenses.find(x => x.id === btn.dataset.lens);
        if (!l) return;
        panel.querySelectorAll('.lens-btn').forEach(b => b.classList.toggle('active', b === btn));
        await api.setScene(l.layers, { pitch: 0, bearing: 0 });
        panel.querySelector('#lens-desc').textContent = l.desc;
      };
    });
  } else if (v === 'registry') {
    await api.setScene(['basin', 'wards', 'drain_registry', 'lakes_existing', 'lakes_lost'], { pitch: 0, bearing: 0 });
    await renderRegistry(panel, {
      map,
      lang: state.lang,
      onTraceDrain: traceDrainById,
      onShowLayer: async lid => {
        if (lid === 'rajakaluve_health') {
          await api.setScene(['basin', 'rajakaluve_health', 'bottlenecks'], { pitch: 0, bearing: 0 });
        } else if (lid === 'capacity_deficit') {
          await api.setScene(['basin', 'capacity_deficit', 'bottlenecks'], { pitch: 0, bearing: 0 });
        } else if (lid === 'connectivity_audit') {
          await api.setScene(['basin', 'drain_registry', 'lakes_existing', 'connectivity_audit'], { pitch: 0, bearing: 0 });
        } else if (lid === 'buffer_pressure') {
          await api.setScene(['basin', 'buffer_pressure', 'lakes_existing', 'settlements'], { pitch: 0, bearing: 0 });
        } else if (lid === 'obstruction_candidates') {
          await api.setScene(['basin', 'drain_registry', 'obstruction_candidates', 'bottlenecks'], { pitch: 0, bearing: 0 });
        } else if (lid === 'retention_candidates') {
          await api.setScene(['basin', 'retention_candidates', 'capacity_deficit', 'lakes_lost'], { pitch: 0, bearing: 0 });
        } else {
          await api.setScene(['basin', 'wards', 'drain_registry', 'lakes_existing', 'lakes_lost'], { pitch: 0, bearing: 0 });
        }
      },
    });
  } else if (v === 'maintenance') {
    await api.setScene(['basin', 'wards', 'drain_registry', 'bottlenecks'], { pitch: 0, bearing: 0 });
    await renderMaintenance(panel, { map, lang: state.lang, onTraceDrain: traceDrainById });
  } else if (v === 'governance') {
    await api.setScene(['basin', 'retention_candidates', 'drain_registry', 'bottlenecks'], { pitch: 0, bearing: 0 });
    await renderGovernance(panel, { map, lang: state.lang });
  } else if (v === 'report') {
    await api.setScene(['basin', 'wards', 'flood_prone', 'lakes_existing', 'lakes_lost', 'primary_drains'], { pitch: 0, bearing: 0 });
    reportHandle = await renderReport(panel, { map, loaded, lang: state.lang });
  } else if (v === 'review') {
    await api.setScene(['basin', 'wards', 'flood_prone', 'primary_drains'], { pitch: 0, bearing: 0 });
    await renderReview(panel, state.lang);
  } else {
    renderSources();
  }
}

document.getElementById('nav').onclick = e => e.target.dataset.view && setView(e.target.dataset.view);
addEventListener('keydown', e => { if (state.view === 'journey' && story?.keys && !/INPUT|TEXTAREA/.test(e.target.tagName)) story.keys(e); });

async function applyLang() {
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
  loadingTxt.textContent = dict.mapLoading;
  if (!demoTimer) document.getElementById('demo-btn').textContent = dict.demoBtn;
  buildLayerPanel();
  updateLegend();
  await setView(state.view, Boolean(demoTimer));
  centerActiveNav(true);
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
  { title: 'Stage 1 Drain Registry, Settlements & Missing Drains', pub: 'JalaDrishti pipeline (build_drain_registry.py)', lic: 'Derived / ODbl (when OSM fetched)', year: '2026', prov: 'Derived',
    use: 'Unified primary/secondary drain DAG (unknown owners/inspections marked explicitly), WorldCover class-50 settlement clusters, and optional OSM roadside drain-gap candidates.', url: null },
  { title: 'Stage 2 Rajakaluve Health Index, Connectivity Audit & Buffer Pressure', pub: 'JalaDrishti pipeline (build_drain_health.py)', lic: 'Derived', year: '2026', prov: 'Derived',
    use: 'Equal-weight 0–1 health stress index (encroached edge share, bottlenecks/km, WorldCover built-up buffer share), orphan lakes/dead-end/broken-link audit, and multi-width buffer pressure (subject to legal challenge).', url: null },
  { title: 'Stage 3 Drain Hydraulic Capacity & Rational Peak Demand', pub: 'JalaDrishti pipeline (build_drain_capacity.py)', lic: 'Modelled / Indicative placeholders', year: '2026', prov: 'Modelled',
    use: 'Manning carrying capacity vs Rational method peak runoff per drain segment (with ±30% robust/possible variants, DEM slopes, and sewage-share penalty), feeding model.js mapped reach capacities. Indicative until cross-sections are surveyed.', url: null },
  { title: 'Stage 4 Road-Drain Crossings & Obstruction Candidates', pub: 'JalaDrishti pipeline (build_obstructions.py)', lic: 'Derived / ODbL (OSM) + ESA WorldCover', year: '2026', prov: 'Derived',
    use: 'OSM road-drain intersections classified as bridge, culvert, or "crossing, structure unknown", flagged near audited culverts (30 m), WorldCover built-up centrelines, or capacity-deficit drains. Inlet adequacy marked as an uncomputed data gap for field verification.', url: null },
  { title: 'Stage 5 Maintenance Logs & Inspection Priority', pub: 'JalaDrishti web/js/maintenance.js + Jan–Jun 2025 BBMP grievances', lic: 'Derived + Client localStorage', year: '2025–2026', prov: 'Derived',
    use: 'Offline maintenance logbook (desilting, waste removal, wall repair, vegetation) in browser localStorage with JSON/CSV export & import, combined with Jan–Jun 2025 water/drain/lake ward complaints, audit bottlenecks, model reach-blockage criticality, and pre/post-monsoon checklists.', url: null },
  { title: 'Stage 6 Stormwater Retention & Recharge Candidates', pub: 'JalaDrishti pipeline (build_retention_candidates.py)', lic: 'Modelled / Indicative placeholders', year: '2026', prov: 'Modelled',
    use: 'Lost lake beds, park polygons, and WorldCover open land (>= 0.25 ha, slope <= 5 deg, within 500 m of deficit/overflow drains), excluding built-up land and scored for detention/recharge/bioswale potential. Indicative until hydrogeology & water quality are tested.', url: null },
  { title: 'Stage 7 Pipe vs Corridor Routing & Drain Interventions', pub: 'JalaDrishti web/js/model.js + web/js/plan.js', lic: 'Modelled / Indicative placeholders', year: '2026', prov: 'Modelled',
    use: 'Manning roughness travel-time comparison (lined n = 0.015 pipe vs natural n = 0.035 corridor) and drain-level planner actions (desilting, width restoration, de-lining, buffer restoration, link reconnection, obstruction removal, retention sites).', url: null },
  { title: 'Stage 8 Accountability Scorecard, Stormwater as a Resource & Governance Brief', pub: 'JalaDrishti web/js/governance.js', lic: 'Derived + Indicative placeholders', year: '2026', prov: 'Derived',
    use: 'Per-sub-basin ownership, 12-month inspection, and mapping gap scorecard (showing unknown as unknown), stormwater-as-a-resource detention/recharge totals, and printable governance brief grounded strictly on computed numbers.', url: null },
  { title: 'Project field audits & BBMP 2025 records', pub: 'Provided by the project team', lic: 'Project dataset', year: '2024–2025', prov: 'Observed',
    use: 'Drain audit forms (form-1/2/3.csv), Jan–Jun 2025 BBMP complaint log (grievnace.csv), flood/lake KML maps, and visual terrain hillshade.', url: null },
];

const SOURCE_CARDS_KN = [
  { title: 'HydroSHEDS ನದಿ ಮತ್ತು ಜಲಾನಯನ ನಕ್ಷೆಗಳು', pub: 'WWF / HydroSHEDS', year: '2013–2019', prov: 'Derived',
    use: 'ವೃಷಭಾವತಿ ಕಣಿವೆಯ ಗಡಿಗಳು, ನದಿ ಪಥಗಳು ಮತ್ತು ಕಾವೇರಿ ನದಿಯವರೆಗಿನ ಹರಿವಿನ ನಕ್ಷೆ.', url: 'https://www.hydrosheds.org' },
  { title: 'Copernicus 30 ಮೀ ಎತ್ತರದ ನಕ್ಷೆ (DEM)', pub: 'European Space Agency', year: '2021–2024', prov: 'Derived',
    use: 'ನದಿಯ ಪಯಣ ಮತ್ತು ಪ್ರದೇಶಗಳ ಇಳಿಜಾರು ಅಳೆಯಲು ಉಪಗ್ರಹ ಎತ್ತರ ದತ್ತಾಂಶ.', url: 'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM' },
  { title: 'ESA WorldCover 10 ಮೀ ಭೂಬಳಕೆ ನಕ್ಷೆ', pub: 'European Space Agency', year: '2021', prov: 'Derived',
    use: 'ಕಟ್ಟಡಗಳು, ಮರಗಳು ಮತ್ತು ನೀರಿನ ಪ್ರದೇಶಗಳಿಂದ ಮಳೆನೀರು ಹರಿವನ್ನು ಅಂದಾಜಿಸಲು.', url: 'https://esa-worldcover.org' },
  { title: 'WorldPop 2020 ಜನಸಂಖ್ಯಾ ಅಂದಾಜು', pub: 'WorldPop', year: '2020', prov: 'Modelled',
    use: 'ಪ್ರತಿ ವಾರ್ಡ್ ಮತ್ತು ಜಲಾನಯನ ಪ್ರದೇಶದ ಅಂದಾಜು ಜನಸಂಖ್ಯೆ.', url: 'https://www.worldpop.org' },
  { title: 'Open-Meteo ಹವಾಮಾನ ಮುನ್ಸೂಚನೆ', pub: 'Open-Meteo', year: 'ನೇರ', prov: 'Estimated',
    use: 'ಬೆಂಗಳೂರಿನ ಮುಂದಿನ 7 ದಿನಗಳ ಮಳೆ ಮುನ್ಸೂಚನೆ.', url: 'https://open-meteo.com' },
  { title: 'ಭಾರತೀಯ ಹವಾಮಾನ ಇಲಾಖೆ (IMD) ಮಳೆ ದಾಖಲೆಗಳು', pub: 'IMD / MoES', year: '1901–2025', prov: 'Observed',
    use: '125 ವರ್ಷಗಳ ಬೆಂಗಳೂರಿನ ತಿಂಗಳ ಮತ್ತು ವಾರ್ಷಿಕ ಮಳೆ ದಾಖಲೆಗಳು.', url: 'https://mausam.imd.gov.in' },
  { title: 'Mod Foundation · ನಗರ ಮಳೆನೀರು ನಕ್ಷೆಗಳು', pub: 'Mod Foundation / Oorvani / BSF', year: '2024–2025', prov: 'Reference',
    use: 'ರಾಜಕಾಲುವೆಗಳು, ವಾರ್ಡ್ ಗಡಿಗಳು, ಇರುವ ಮತ್ತು ಮುಚ್ಚಿದ ಕೆರೆಗಳ ಸಮೀಕ್ಷೆ.', url: 'https://mod-foundation.github.io/' },
  { title: 'OpenFreeMap ನಕ್ಷೆ ಸೇವೆ', pub: 'OpenFreeMap / OpenStreetMap', year: '2024–2025', prov: 'Reference',
    use: 'ಬೆಂಗಳೂರಿನ ರಸ್ತೆಗಳು ಮತ್ತು ಸ್ಥಳಗಳ ಹಿನ್ನೆಲೆ ನಕ್ಷೆ.', url: 'https://openfreemap.org' },
  { title: 'MapLibre GL JS', pub: 'MapLibre', year: 'v4.7.1', prov: 'Reference',
    use: 'ನಕ್ಷೆ ಪ್ರದರ್ಶನ ತಂತ್ರಾಂಶ.', url: 'https://maplibre.org' },
  { title: 'Chart.js', pub: 'Chart.js contributors', year: 'v4.4.1', prov: 'Reference',
    use: 'ಮಳೆ ಮತ್ತು ದೂರುಗಳ ಗ್ರಾಫ್‌ಗಳು.', url: 'https://www.chartjs.org' },
  { title: 'ತಂಡದ ಕ್ಷೇತ್ರ ಸಮೀಕ್ಷೆ ಮತ್ತು BBMP 2025 ದೂರುಗಳು', pub: 'ಯೋಜನಾ ತಂಡದಿಂದ ಒದಗಿಸಲಾಗಿದೆ', year: '2024–2025', prov: 'Observed',
    use: 'ಕಾಲುವೆ ತಪಾಸಣಾ ಫಾರ್ಮ್‌ಗಳು, ಜನವರಿ–ಜೂನ್ 2025ರ ನಾಗರಿಕ ದೂರು ದಾಖಲೆಗಳು ಮತ್ತು ಪ್ರವಾಹ ತಾಣಗಳ ನಕ್ಷೆ.', url: null },
  { title: 'ಹಂತ 1–8 ರಾಜಕಾಲುವೆ ಜಾಲ, ಸಾಮರ್ಥ್ಯ, ಅಡಚಣೆ, ನಿರ್ವಹಣೆ ಮತ್ತು ಆಡಳಿತ ವರದಿ', pub: 'JalaDrishti ವಿಶ್ಲೇಷಣಾ ಪೈಪ್‌ಲೈನ್', year: '2026', prov: 'Derived',
    use: 'ಏಕೀಕೃತ ಕಾಲುವೆ ಪಟ್ಟಿ (ಹಂತ 1), ಆರೋಗ್ಯ/ಸಂಪರ್ಕ/ಬಫರ್ ತಪಾಸಣೆ (ಹಂತ 2), ಮ್ಯಾನಿಂಗ್ ಸಾಮರ್ಥ್ಯ (ಹಂತ 3), ರಸ್ತೆ ದಾಟು ಅಡಚಣೆಗಳು (ಹಂತ 4), ನಿರ್ವಹಣಾ ದಾಖಲೆಗಳು (ಹಂತ 5), ನೀರು ಹಿಡಿದಿಡುವ ಸ್ಥಳಗಳು (ಹಂತ 6), ಪೈಪ್/ಕಾರಿಡಾರ್ (ಹಂತ 7), ಹಾಗೂ ಉಪ-ಜಲಾನಯನ ಆಡಳಿತ ಕಾರ್ಡ್ (ಹಂತ 8).', url: null },
];

async function renderSources() {
  const kn = state.lang === 'kn';
  const T = I18N[state.lang];
  const [v, assump] = await Promise.all([loadJSON('validation.json'), loadJSON('assumptions.json')]);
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
  const cardSet = kn ? SOURCE_CARDS_KN : SOURCE_CARDS;
  const provText = p => (kn ? (T.provNames?.[p] || p) : p);
  const cardsHtml = cardSet.map(c => `<div class="source-card">
    <div class="src-top">
      <b>${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title)} ↗</a>` : esc(c.title)}</b>
      <span class="badge ${c.prov}">${esc(provText(c.prov))}</span>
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
      <p style="margin:4px 0 0">Plan costs, crew speeds and lead times are placeholders.</p>
    </div>
    <details><summary>${T.researchersSummary}</summary><div>
      ${gv && loc && rte ? `<p><b>Validation diagnosis:</b> ${esc(gv.diagnosis)}</p>
        <p class="muted">${esc(gv.method)}</p>
        <div class="tbl-wrap"><table><thead><tr><th>BBMP water/drain complaints</th><th>Local waterlogging risk</th><th>Routed conveyance index</th></tr></thead><tbody>
          ${valRow('Jan–Jun 2025 · Raw counts', loc.all_jan_jun?.raw_counts, rte.all_jan_jun?.raw_counts)}
          ${valRow('Jan–Jun 2025 · Per km²', loc.all_jan_jun?.per_ward_area_km2, rte.all_jan_jun?.per_ward_area_km2)}
          ${valRow('Jan–Jun 2025 · Per 10k pop', loc.all_jan_jun?.per_10k_population, rte.all_jan_jun?.per_10k_population)}
          ${valRow('May–Jun onset · Raw counts', loc.monsoon_may_jun?.raw_counts, rte.monsoon_may_jun?.raw_counts)}
          ${valRow('May–Jun onset · Per km²', loc.monsoon_may_jun?.per_ward_area_km2, rte.monsoon_may_jun?.per_ward_area_km2)}
          ${valRow('May–Jun onset · Per 10k pop', loc.monsoon_may_jun?.per_10k_population, rte.monsoon_may_jun?.per_10k_population)}
        </tbody></table></div>
        ${drv ? `<details style="margin-top:8px"><summary>Single physical drivers vs complaints / km² (n = 38)</summary><div class="tbl-wrap"><table><thead><tr><th>Local driver</th><th>Jan–Jun 2025</th><th>May–Jun onset</th></tr></thead><tbody>
          ${Object.entries(drv).map(([k, val]) => `<tr><td>${esc(drvLabels[k] || k)}</td><td>${esc(fmtSp(val.vs_all_per_km2))}</td><td>${esc(fmtSp(val.vs_mayjun_per_km2))}</td></tr>`).join('')}
        </tbody></table></div></details>` : ''}
        <p class="muted" style="margin-top:8px"><b>Did the local index validate?</b> No — all correlations stay near zero (p &gt; 0.05). ${esc(gv.limits)}</p>` : '<span class="muted">Validation data not loaded yet.</span>'}
      <hr style="border:0;border-top:1px solid var(--line);margin:10px 0">
      <p class="muted"><b>Elevation note:</b> Visual terrain hillshade (<code>mod-foundation_DEM.tif</code>) is Reference / visual only. Elevation and slope use Copernicus GLO-30 (30 m).</p>
      ${rows ? `<div class="tbl-wrap"><table><tbody>${rows.map(r => `<tr><td><b>${esc(r.check ?? '')}</b></td><td>${esc(r.result ?? '')}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <p class="muted" style="margin-top:8px"><b>What is needed for exact flood depth forecasts:</b> Sub-hourly rain gauges across neighbourhoods, river water-level sensors, surveyed drain cross-sections, kerb/grating inlet adequacy surveys, and mapped flood-water heights.</p>
    </div></details>
    ${assump?.items?.length ? `<details id="sources-placeholders" style="margin-top:8px"><summary>Placeholder parameters (${assump.items.length} editable in Simulator / Registry)</summary><div class="tbl-wrap"><table><thead><tr><th>Parameter</th><th>Value</th><th>Unit</th></tr></thead><tbody>${assump.items.map(it => `<tr><td>${esc(it.name)} <span class="badge Placeholder">placeholder</span></td><td><b>${it.value}</b></td><td><small class="muted">${esc(it.unit)}</small></td></tr>`).join('')}</tbody></table></div></details>` : ''}
    <h3>${esc(T.creditsTitle || 'Dataset & Map Credits')}</h3>
    ${cardsHtml}`;
}

const layerLabel = L => (state.lang === 'kn' ? (I18N.kn.layerNames?.[L.id] || L.name) : L.name);

// ---- map options (layer panel with on-demand loading) --------------------------------------
function buildLayerPanel() {
  const T = I18N[state.lang];
  const box = document.getElementById('layer-panel');
  const layerListHtml = THEMES.map((t, ti) => `<div class="theme">${esc(T.themes[ti] || t)}</div>` + LAYERS.filter(L => L.theme === t).map(L => {
    const isVis = loaded.has(L.id) && map.getLayoutProperty(L.id, 'visibility') === 'visible';
    const lbl = layerLabel(L);
    return `<div class="lrow" data-id="${L.id}"><input type="checkbox" ${isVis ? 'checked' : ''} aria-label="${esc(lbl)}">
      <span>${esc(lbl)}</span>
      <input type="range" min="0" max="1" step="0.05" value="${L.opacity ?? 1}" aria-label="${esc(lbl)}"></div>`;
  }).join('')).join('');
  box.innerHTML = `<label class="lrow"><input type="radio" name="base" value="map" checked> ${esc(T.mapRadio)}</label>
    <label class="lrow"><input type="radio" name="base" value="sat"> ${esc(T.satRadio)}</label>
    <details style="margin-top:8px"><summary>${esc(T.moreDetails)}</summary><div>${layerListHtml}</div></details>`;
  box.onchange = async e => {
    if (e.target.name === 'base') { map.setLayoutProperty('esri', 'visibility', e.target.value === 'sat' ? 'visible' : 'none'); return; }
    const row = e.target.closest('.lrow'); const L = LAYERS.find(x => x.id === row?.dataset.id);
    if (L && e.target.type === 'checkbox') {
      if (e.target.checked && !loaded.has(L.id)) {
        await ensureLayers([L.id]);
      }
      if (loaded.has(L.id)) vis(L, e.target.checked);
      updateLegend();
    }
  };
  box.oninput = async e => {
    const row = e.target.closest('.lrow'); const L = LAYERS.find(x => x.id === row?.dataset.id);
    if (L && e.target.type === 'range') {
      if (!loaded.has(L.id)) await ensureLayers([L.id]);
      if (loaded.has(L.id)) setOpacity(map, L, +e.target.value);
    }
  };
}

function syncPanel() {
  document.querySelectorAll('#layer-panel .lrow[data-id] input[type=checkbox]').forEach(cb => {
    const id = cb.closest('.lrow').dataset.id;
    cb.checked = loaded.has(id) && map.getLayoutProperty(id, 'visibility') === 'visible';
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

async function traceDrainById(id) {
  const reg = await loadJSON('drain_registry.geojson'); if (!reg?.features?.length) return;
  const topo = (traceDrainById.topo ??= buildTopology(reg));
  if (!topo.byId.has(id)) return;
  const p = topo.byId.get(id).properties;
  const levels = upstreamLevels(topo, id), upIds = levels.flat(), down = downstreamIds(topo, id);
  clearTrace();
  map.getSource('trace-down').setData(lineFC(topo, down));
  const upSrc = map.getSource('trace-up');
  if (reduceMotion || levels.length < 2) upSrc.setData(lineFC(topo, upIds));
  else {
    let n = 0; const step = Math.max(1, Math.ceil(levels.length / 24));
    traceTimer = setInterval(() => { n += step; upSrc.setData(lineFC(topo, levels.slice(0, n).flat())); if (n >= levels.length) clearInterval(traceTimer); }, 50);
  }
  const box = panel.querySelector('#detail');
  if (box) box.innerHTML = drainTraceCard(p, { up: upIds.length, down: down.length }, state.lang);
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
  await ensureLayers(['watersheds']);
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
    <p style="margin:4px 0" class="muted">${esc(T.nearDrain)}: ${drainLine} · ${esc(T.nearWard)}: ${wardLine}${ctx.ns ? ` · ${esc(T.nearDrainArea)}: ${subLine}` : ''}</p>
  </div>`;
}

function wireInteractions() {
  map.on('click', async e => {
    if (state.view === 'journey') return;
    if (state.view === 'start' && startHandle) {
      startHandle.showResultFor(e.lngLat, { updateHash: true });
      return;
    }
    if (state.view === 'report' && reportHandle) {
      reportHandle.setLocation(e.lngLat, nearestContext(e.lngLat));
      return;
    }
    let ctx = null;
    if (state.view === 'explorer') {
      ctx = nearestContext(e.lngLat);
      renderNearest(ctx);
    }
    const { x, y } = e.point;
    const visible = LAYERS.filter(L => loaded.has(L.id) && L.kind !== 'raster' && map.getLayoutProperty(L.id, 'visibility') === 'visible').map(L => L.id);
    const hits = visible.length ? map.queryRenderedFeatures([[x - 6, y - 6], [x + 6, y + 6]], { layers: visible }) : [];
    if (!hits.length) {
      if (state.view === 'explorer') { clearTrace(); panel.querySelector('#detail').innerHTML = ''; }
      return;
    }
    hits.sort((a, b) => KIND_RANK[LAYER_BY_ID.get(a.layer.id).kind] - KIND_RANK[LAYER_BY_ID.get(b.layer.id).kind]);
    const hit = hits[0], L = LAYER_BY_ID.get(hit.layer.id);
    const box = panel.querySelector('#detail') ?? panel;
    if (state.view === 'explorer' && L.id === 'rivers') return traceReach(hit);
    if (state.view === 'explorer' && L.id === 'drain_registry') return traceDrainById(hit.properties.id);
    if (state.view === 'explorer' && (L.id === 'primary_drains' || L.id === 'secondary_drains')) {
      const reg = await loadJSON('drain_registry.geojson');
      const dn = hit.properties?.drain_num;
      const match = reg?.features?.find(f => dn && f.properties.drain_num === dn);
      if (match) return traceDrainById(match.properties.id);
    }
    if (state.view === 'explorer' && L.id === 'watersheds') return selectWatershed(hit, includeUp);
    clearTrace();
    box.innerHTML = featureCard({ ...L, name: layerLabel(L) }, hit.properties, ctx, state.lang);
    box.querySelector('#feat-ward-png')?.addEventListener('click', () => downloadWardCard({
      ward: hit.properties.name,
      water_drain: hit.properties.water_complaints,
      total: hit.properties.total_complaints,
      closed_pct: '–',
      corporation: hit.properties.corporation || 'BBMP / GBA',
    }));
  });
}

// ---- map search (fuzzy & bilingual over loaded layers) --------------------------------------
const search = document.getElementById('search'), res = document.getElementById('search-results');
search.oninput = () => {
  const T = I18N[state.lang];
  const q = search.value.trim(); res.innerHTML = '';
  if (q.length < 2) { res.hidden = true; return; }
  const scored = [];
  for (const L of LAYERS) {
    const fc = loaded.get(L.id);
    if (!fc || !fc.features) continue;
    for (const f of fc.features) {
      const n = f.properties?.name || f.properties?.Name || f.properties?.ward;
      if (!n) continue;
      const sc = fuzzyMatchScore(q, n);
      if (sc > 0) scored.push({ n, L, f, sc: sc + (L.id === 'wards' ? 5 : 0) });
    }
  }
  scored.sort((a, b) => b.sc - a.sc);
  const hits = scored.slice(0, 12);
  res.hidden = false;
  res.innerHTML = hits.length
    ? hits.map((h, i) => `<li data-i="${i}" role="option" tabindex="0">${esc(stripWardNum(h.n) || h.n)} <small>${esc(layerLabel(h.L))}</small></li>`).join('')
    : `<li role="option"><small>${esc(T.searchEmpty)}</small></li>`;
  const pick = i => {
    const h = hits[i];
    if (!h) return;
    const [lng, lat] = interiorPoint(h.f.geometry);
    map.flyTo({ center: [lng, lat], zoom: 13 });
    res.hidden = true;
    if (state.view === 'start' && startHandle) startHandle.showResultFor({ lng, lat }, { customPlace: h.n, updateHash: true });
  };
  res.onclick = e => { const li = e.target.closest('li[data-i]'); if (li) pick(+li.dataset.i); };
  res.onkeydown = e => { if (e.key === 'Enter') { const li = e.target.closest('li[data-i]'); if (li) pick(+li.dataset.i); } };
};

document.getElementById('whole').onclick = () => map.fitBounds(BOUNDS, { padding: 30, pitch: 0, bearing: 0 });
document.getElementById('shot').onclick = () => map.once('idle', () => { const a = document.createElement('a'); a.download = 'vrishabhavati-map.png'; a.href = map.getCanvas().toDataURL('image/png'); a.click(); }) && map.triggerRepaint();
