// Valley Story: six Vrishabhavati chapters following rain -> terrain -> drains & lakes -> river journey -> flood hotspots -> urban grievances.
import { loadJSON, esc, fmt } from './data.js';
import { barChart, destroyCharts, track } from './panels.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

export const CHAPTER_TITLES_KN = [
  '೧ · ಮಳೆ ಬೀಳುತ್ತದೆ (1901–2025)',
  '೨ · ಭೂಪ್ರದೇಶ ಮತ್ತು ಕಣಿವೆ ವಿಭಜನೆ',
  '೩ · ಕೆರೆಗಳು ಮತ್ತು ಮಳೆನೀರು ಕಾಲುವೆಗಳು',
  '೪ · ವೃಷಭಾವತಿ ನದಿ ಪಥ',
  '೫ · ಪ್ರವಾಹ ತಾಣಗಳು ಮತ್ತು ತಡೆಗಳು',
  '೬ · ನಗರ ಒತ್ತಡ ಮತ್ತು ದೂರುಗಳು',
];

const CHAPTERS = [
  { title: '1 · Rain falls (1901–2025)', layers: ['basin', 'lakes_existing', 'lakes_lost'], camera: { pitch: 0, bearing: 0 },
    text: 'Monsoon and pre-monsoon storms across Bengaluru feed the Vrishabhavati valley. Over 125 years (1901–2025), rainfall averages 1,077 mm/yr (1991–2020 LPA), with intense spikes that overwhelm urban drains.' },
  { title: '2 · Terrain & valley divides', layers: ['subbasins', 'watersheds', 'rivers', 'slopes', 'basin'], camera: { pitch: 40, bearing: 0 },
    text: 'A NNE–SSW ridge (~930–965 m ASL along 77.53°–77.59°E) divides eastern Bengaluru valleys (Hebbal & Koramangala–Challaghatta, draining east toward the Ponnaiyar) from Vrishabhavati (draining southwest toward the Arkavathi and Cauvery), with a northern spur separating Arkavathi.',
    needs: ['subbasins', 'rivers'] },
  { title: '3 · Lakes & storm drains', layers: ['primary_drains', 'secondary_drains', 'lakes_existing', 'lakes_lost', 'wetlands', 'basin'], camera: { pitch: 25, bearing: 0 },
    text: 'Cascading lakes and wetlands historically detained stormwater across the valley. Today, 80 primary drains (Raja Kaluves) and 176 secondary drains route runoff past 47 existing lakes, 41 lost/encroached lake beds inside the valley (69 & 54 including the 1.3 km buffer), and mapped wetlands.',
    needs: ['primary_drains', 'lakes_existing'] },
  { title: '4 · Along the Vrishabhavati', layers: ['rivers', 'primary_drains', 'lakes_existing', 'flood_prone', 'basin'], camera: { pitch: 40, bearing: -15 },
    text: 'Follow water from the upper Vrishabhavati headwaters near Peenya and Yeshwanthpur, past the Mysore Road flood corridor and Kengeri, out toward Byramangala and the Arkavathi–Cauvery river system.',
    needs: ['rivers'] },
  { title: '5 · Flood hotspots & bottlenecks', layers: ['flood_prone', 'vulnerable', 'bottlenecks', 'typology', 'primary_drains', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'Audit-mapped solid-waste blockages, stagnant drains, flood-history spots, and encroached drain edges drive recurring waterlogging across the valley. Try the Cascade Simulator tab to test what-if rainfall or channel blockages.',
    needs: ['flood_prone', 'bottlenecks'] },
  { title: '6 · Urban pressure & grievances', layers: ['wards', 'lakes_lost', 'flood_prone', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'Dense built-up cover leaves little soil for infiltration. Between Jan and Jun 2025, citizens filed over 6,300 water, drain, lake, and water-stagnation complaints across Bengaluru wards.',
    needs: ['basin'] },
];

let raf = 0, epoch = 0;
const cleanups = [];
export function stopStory() {
  epoch++; cancelAnimationFrame(raf); raf = 0;
  cleanups.splice(0).forEach(fn => { try { fn(); } catch { /* map may already be gone */ } });
  destroyCharts();
}
function addTemp(map, id, data, layers) {
  map.addSource(id, { type: 'geojson', data });
  layers.forEach(l => map.addLayer({ source: id, ...l }));
  cleanups.push(() => { layers.forEach(l => map.getLayer(l.id) && map.removeLayer(l.id)); map.getSource(id) && map.removeSource(id); });
  return map.getSource(id);
}
const pt = (c, props = {}) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: c } }] });
const ln = c => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }] });

export async function renderStory(el, api) {
  let i = api.state.chapter ?? 0;
  const [rain, S, gr] = await Promise.all([loadJSON('rain_summary.json'), loadJSON('story.json'), loadJSON('grievances_summary.json')]);
  const go = n => { i = Math.max(0, Math.min(CHAPTERS.length - 1, n)); api.state.chapter = i; draw(); };

  function draw() {
    stopStory();
    const c = CHAPTERS[i];
    const title = api.state.lang === 'kn' ? CHAPTER_TITLES_KN[i] : c.title;
    const missing = (c.needs || []).filter(id => !api.available(id));
    el.innerHTML = `<div class="steps">${CHAPTERS.map((_, k) => `<button data-k="${k}" class="${k < i ? 'done' : k === i ? 'cur' : ''}" aria-label="Chapter ${k + 1}"></button>`).join('')}</div>
      <h2>${esc(title)}</h2><p>${esc(c.text)}</p>
      ${missing.length ? `<div class="notice">Map data not built yet (${missing.map(esc).join(', ')}).</div>` : ''}
      <div id="ch-body"></div>
      <div class="navrow"><button id="prev" ${i === 0 ? 'disabled' : ''}>← Previous</button><button id="next" ${i === CHAPTERS.length - 1 ? 'disabled' : ''}>Next →</button></div>`;
    el.querySelectorAll('.steps button').forEach(b => b.onclick = () => go(+b.dataset.k));
    el.querySelector('#prev').onclick = () => go(i - 1);
    el.querySelector('#next').onclick = () => go(i + 1);
    api.setScene(c.layers, c.camera);
    if (i === 0) rainChapter(el.querySelector('#ch-body'), rain);
    if (i === 1) dividesChapter(el.querySelector('#ch-body'), api);
    if (i === 2) drainsChapter(el.querySelector('#ch-body'), api);
    if (i === 3) journeyChapter(el.querySelector('#ch-body'), api, S);
    if (i === 4) floodChapter(el.querySelector('#ch-body'), api);
    if (i === 5) grievanceChapter(el.querySelector('#ch-body'), gr, api);
  }

  api.keys = e => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
  draw();
}

function rainChapter(box, d) {
  if (!d) { box.innerHTML = '<div class="notice">Rainfall summary not built yet.</div>'; return; }
  const vals = d.basin_mean_mm.filter(v => v != null);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const wet = d.wettest_year, dry = d.driest_year;
  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(d.lpa_mm)} mm</b><span>1991–2020 normal (LPA)</span></div>
      <div class="kpi"><b>${fmt(wet.mm / dry.mm, 1)}×</b><span>wettest (${wet.year}: ${fmt(wet.mm)} mm) vs driest (${dry.year}: ${fmt(dry.mm)} mm)</span></div></div>
    <p class="muted"><span class="badge Observed">Observed</span> 125-year series (1901–2025) from <code>rainfall.csv</code>.</p>
    <div class="chartbox"><canvas id="c-yr"></canvas></div>
    <p><b id="yr-label"></b></p>
    <input id="yr" type="range" min="${d.years[0]}" max="${d.years.at(-1)}" value="${d.years.at(-1)}" style="width:100%" aria-label="Year">`;
  const canvas = box.querySelector('#c-yr');
  const chart = barChart(canvas, d.years, d.basin_mean_mm, { label: 'mm', highlight: d.years.at(-1) });
  const label = box.querySelector('#yr-label'), slider = box.querySelector('#yr');
  const show = y => {
    const idx = d.years.indexOf(y);
    const v = d.basin_mean_mm[idx];
    const enso = [d.el_nino?.[idx] === 'Y' ? 'El Niño' : null, d.la_nina?.[idx] === 'Y' ? 'La Niña' : null].filter(Boolean).join(' / ');
    label.textContent = `${y}: ${fmt(v, 1)} mm (${v >= mean ? '+' : ''}${fmt(v - mean)} vs 125-yr mean)${enso ? ` · ${enso}` : ''}`;
    chart.data.datasets[0].backgroundColor = d.years.map(x => (x === y ? '#c47f17' : '#2b6f9e'));
    chart.update('none');
  };
  slider.oninput = () => show(+slider.value);
  show(d.years.at(-1));
}

async function dividesChapter(box, api) {
  const [subs, divides] = await Promise.all([loadJSON('subbasins.geojson'), loadJSON('valley_divides.geojson')]);
  const map = api.map;
  if (divides?.features?.length) {
    addTemp(map, 'valley-divides-src', divides, [
      { id: 'valley-divides-line', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['==', ['get', 'vrish_divide'], true], '#8b0000', '#4a2c11'], 'line-width': ['case', ['==', ['get', 'vrish_divide'], true], 4, 2.5], 'line-dasharray': [2, 1] } },
    ]);
  }
  if (subs?.features?.length && map.getStyle()?.glyphs) {
    const labelPts = {
      type: 'FeatureCollection',
      features: [
        ...subs.features.map(f => ({
          type: 'Feature',
          properties: { label: f.properties.name.replace(' Valley', '') },
          geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] },
        })),
        { type: 'Feature', properties: { label: 'N · North Bengaluru (Arkavathi / Hebbal ridge)' }, geometry: { type: 'Point', coordinates: [77.54, 13.10] } },
        { type: 'Feature', properties: { label: 'S · South outlet (Vrishabhavati → Cauvery)' }, geometry: { type: 'Point', coordinates: [77.47, 12.82] } },
      ],
    };
    addTemp(map, 'subbasin-labels-src', labelPts, [
      { id: 'subbasin-labels', type: 'symbol',
        layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-max-width': 12 },
        paint: { 'text-color': '#3b2a1a', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.6 } },
    ]);
  }
  const valleys = [
    ['Vrishabhavati Valley', '#c47f17'],
    ['Hebbal Nagawara Valley', '#2b6f9e'],
    ['Koramangala Challaghatta', '#3a7d44'],
    ['Arkavathi Valley', '#7a4fa0'],
    ['Suvarnamukhi Valley', '#b3402f'],
  ];
  box.innerHTML = `<div class="legend-box">
    <b>Valley divides &amp; sub-basins</b>
    <div class="legend-grid">
      ${valleys.map(([n, c]) => `<div class="leg-item"><span class="leg-sw" style="background:${c}"></span><span>${esc(n)}</span></div>`).join('')}
      <div class="leg-item"><span class="leg-ln" style="background:#8b0000"></span><span>Vrishabhavati divide ridge</span></div>
      <div class="leg-item"><span class="leg-ln" style="background:#1d4f91"></span><span>Vrishabhavati rivers</span></div>
    </div>
  </div>
  <p class="muted">North arrow (<code>N ↑</code>) is shown at bottom-left. Shared boundaries mark the NNE–SSW watershed divide (~930–965 m ASL) verified against Copernicus 30 m DEM.</p>`;
}

async function drainsChapter(box, api) {
  const [pd, sd, casc, ex, lost, wet] = await Promise.all([
    loadJSON('primary_drains.geojson'), loadJSON('secondary_drains.geojson'), loadJSON('cascade.json'),
    loadJSON('lakes_existing.geojson'), loadJSON('lakes_lost.geojson'), loadJSON('wetlands.geojson'),
  ]);
  const map = api.map;
  const pdKm = (pd?.features ?? []).reduce((a, f) => a + (f.properties.length_m || 0) / 1000, 0);
  const sdKm = (sd?.features ?? []).reduce((a, f) => a + (f.properties.length_m || 0) / 1000, 0);
  const ls = casc?.lake_storage;
  const lostHa = ls?.lost?.area_inside_basin_ha ?? 0;
  const lostBufHa = ls?.lost?.area_with_buffer_union_ha ?? 0;
  const exHa = ls?.existing?.area_inside_basin_ha ?? 0;
  const exBufHa = ls?.existing?.area_with_buffer_union_ha ?? 0;
  const lostCnt = ls?.lost?.count_inside_basin ?? 0;
  const exCnt = ls?.existing?.count_inside_basin ?? 0;

  // Guaranteed-inside centroid labels for existing & lost lakes
  const labelFeats = [
    ...(ex?.features ?? []).map(f => ({ type: 'Feature', properties: { name: f.properties.name, kind: 'Existing' }, geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] } })),
    ...(lost?.features ?? []).map(f => ({ type: 'Feature', properties: { name: f.properties.name, kind: 'Lost' }, geometry: { type: 'Point', coordinates: [f.properties.label_lon, f.properties.label_lat] } })),
  ].filter(f => f.geometry.coordinates[0] != null && f.properties.name && !String(f.properties.name).toLowerCase().includes('unknown'));

  if (labelFeats.length && map.getStyle()?.glyphs) {
    addTemp(map, 'lake-labels-src', { type: 'FeatureCollection', features: labelFeats }, [
      { id: 'lake-labels', type: 'symbol', minzoom: 11.2,
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-max-width': 10 },
        paint: { 'text-color': ['case', ['==', ['get', 'kind'], 'Lost'], '#6e2c00', '#0b3c5d'], 'text-halo-color': '#fffaf0', 'text-halo-width': 1.4 } },
    ]);
  }

  // Click / hover popup for lakes & wetlands in Chapter 3
  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true });
  const lakeLayers = ['lakes_existing', 'lakes_lost', 'wetlands'].filter(id => map.getLayer(id));
  const onMove = e => {
    const hits = map.queryRenderedFeatures(e.point, { layers: lakeLayers });
    map.getCanvas().style.cursor = hits.length ? 'pointer' : '';
  };
  const onClick = e => {
    const hits = map.queryRenderedFeatures(e.point, { layers: lakeLayers });
    if (!hits.length) return;
    const h = hits[0], p = h.properties;
    const kind = h.layer.id === 'lakes_lost' ? 'Lost / encroached lake' : h.layer.id === 'lakes_existing' ? 'Existing lake' : 'Wetland';
    popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.name || kind)}</b><br><small>${esc(kind)}${p.area_ha ? ` · ${fmt(p.area_ha, 1)} ha` : ''}${p.year ? ` · ${esc(p.year)}` : ''}${p.status ? ` · ${esc(p.status)}` : ''}</small>`).addTo(map);
  };
  map.on('mousemove', onMove);
  map.on('click', onClick);
  cleanups.push(() => { map.off('mousemove', onMove); map.off('click', onClick); popup.remove(); map.getCanvas().style.cursor = ''; });

  box.innerHTML = `<div class="notice">
      <b id="st-lost-headline">Lost lakes could have held about – billion litres.</b>
      <div class="muted" id="st-lost-sub"></div>
      <label class="lrow" style="margin-top:6px">Assumed lake depth (<b>assumption</b>): <b id="st-depth-val">1.0</b> m
        <input id="st-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" aria-label="Assumed lake depth in metres">
      </label>
    </div>
    <div class="legend-box">
      <b>Lakes, wetlands &amp; drains</b>
      <div class="legend-grid">
        <div class="leg-item"><span class="leg-sw" style="background:#1d6fa5"></span><span>Existing lakes (${ex?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#8b4513"></span><span>Lost / encroached (${lost?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#0096a0"></span><span>Wetlands (${wet?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#2b6f9e"></span><span>Primary drains (${pd?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#5a9bd4"></span><span>Secondary drains (${sd?.features?.length ?? 0})</span></div>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><b>${fmt(pd?.features?.length)}</b><span>primary drains (${fmt(pdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(sd?.features?.length)}</b><span>secondary drains (${fmt(sdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(exCnt)}</b><span>existing lakes inside (${fmt(exHa, 1)} ha; ${fmt(exBufHa, 1)} ha w/ buffer)</span></div>
      <div class="kpi"><b>${fmt(lostCnt)}</b><span>lost lakes inside (${fmt(lostHa, 1)} ha; ${fmt(lostBufHa, 1)} ha w/ buffer)</span></div>
    </div>
    <div class="stopcard" id="st-sdg"></div>
    <p class="muted">Click any lake or wetland on the map for details, or zoom in to see lake centroid names.</p>`;

  const updateDepth = () => {
    const d = +box.querySelector('#st-depth').value;
    box.querySelector('#st-depth-val').textContent = d.toFixed(1);
    const litresIn = lostHa * 10000 * d * 1000;
    const blIn = litresIn / 1e9; // 1 ha = 10,000 m2; 1 m3 = 1,000 L
    const blBuf = (lostBufHa * 10000 * d * 1000) / 1e9;
    const peopleDays = litresIn / 135; // 135 L/person/day CPHEEO Indian urban norm (assumption)
    box.querySelector('#st-lost-headline').textContent = `Lost lakes could have held about ${blIn.toFixed(2)} billion litres.`;
    box.querySelector('#st-lost-sub').textContent = `${fmt(lostHa, 1)} ha strictly inside Vrishabhavati boundary × ${d.toFixed(1)} m depth (assumption) = ${blIn.toFixed(2)}B L (${blBuf.toFixed(2)}B L across ${fmt(lostBufHa, 1)} ha including 1.3 km buffer, deduplicated).`;
    box.querySelector('#st-sdg').innerHTML = `<h3>Sustainability &amp; Co-benefits <span class="badge Derived">Derived</span></h3>
      <p class="muted">Restoring lost lakes cuts peak flood volume and recharges urban groundwater. At an assumed <b>135 L/person/day</b> (Indian urban domestic norm, CPHEEO/MoHUA — <b>assumption</b>), ${blIn.toFixed(2)}B L equals <b>${fmt(peopleDays / 1e6, 2)} million people-days</b> of water.</p>
      <p class="muted"><b>SDG 6</b> (Clean Water &amp; Recharge) · <b>SDG 11</b> (Flood-Resilient Cities) · <b>SDG 13</b> (Climate Adaptation)</p>`;
  };
  box.querySelector('#st-depth').oninput = updateDepth;
  updateDepth();
}

// ---- Chapter 4: droplet journey along the Vrishabhavati ---------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
function chaikin(coords, iters = 3) {
  let pts = coords;
  for (let k = 0; k < iters; k++) {
    if (pts.length < 3) break;
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      out.push([0.75 * p0[0] + 0.25 * p1[0], 0.75 * p0[1] + 0.25 * p1[1]]);
      out.push([0.25 * p0[0] + 0.75 * p1[0], 0.25 * p0[1] + 0.75 * p1[1]]);
    }
    out.push(pts[pts.length - 1]);
    pts = out;
  }
  return pts;
}

function at(km, d) {
  let lo = 0, hi = km.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; km[m] <= d ? (lo = m) : (hi = m); }
  const t = km[hi] === km[lo] ? 0 : Math.min(1, Math.max(0, (d - km[lo]) / (km[hi] - km[lo])));
  return [lo, t];
}

async function journeyChapter(box, api, S) {
  const j = S?.journey;
  if (!j?.path?.length) { box.innerHTML = '<div class="notice">Journey data (<code>story.json</code>) is not built yet.</div>'; return; }
  const map = api.map, stops = j.stops, total = j.length_km;
  const rivers = await loadJSON('rivers.geojson');

  box.innerHTML = `<div class="kpis"><div class="kpi"><b>${fmt(total, 1)} km</b><span>valley main stem</span></div><div class="kpi"><b>${fmt(j.drop_m)} m</b><span>elevation drop (Copernicus 30 m)</span></div></div>
    <div class="chartbox"><canvas id="c-prof"></canvas></div>
    <div class="stopcard" id="stopcard" aria-live="polite"></div>
    <div class="row">${reduce ? '' : '<button class="btn" id="jplay">▶ Play journey</button>'}<button class="btn ghost" id="jnext">Next stop</button><button class="btn ghost" id="jsea">Route to the sea</button></div>`;

  // Smoothed river network scaled by upstream area with dark bank casing
  const smoothNetwork = {
    type: 'FeatureCollection',
    features: (rivers?.features ?? []).map(f => ({
      ...f,
      geometry: { type: 'LineString', coordinates: chaikin(f.geometry.coordinates, 2) },
    })),
  };
  const smoothMain = chaikin(j.path, 3);
  addTemp(map, 'journey-net', smoothNetwork, [
    { id: 'journey-casing', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#183046', 'line-width': ['interpolate', ['linear'], ['get', 'up_km2'], 15, 4.5, 190, 12], 'line-opacity': 0.85 } },
    { id: 'journey-channel', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#2b6f9e', 'line-width': ['interpolate', ['linear'], ['get', 'up_km2'], 15, 2.5, 190, 8.5], 'line-opacity': 0.95 } },
  ]);
  addTemp(map, 'journey-path', ln(smoothMain), [
    { id: 'journey-path', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1d5680', 'line-width': 4, 'line-opacity': 0.5 } },
    { id: 'journey-flow', type: 'line', layout: { 'line-cap': 'butt' }, paint: { 'line-color': '#9be2ff', 'line-width': 2.5, 'line-dasharray': [2, 3], 'line-opacity': 0.9 } },
  ]);

  // Animate moving flow dashes when prefers-reduced-motion is not set
  if (!reduce) {
    const dashSeq = [[2, 3], [0, 1, 2, 2], [0, 2, 2, 1], [0, 3, 2, 0], [1, 3, 1, 0]];
    let dsIdx = 0;
    const flowTimer = setInterval(() => {
      if (map.getLayer('journey-flow')) {
        map.setPaintProperty('journey-flow', 'line-dasharray', dashSeq[dsIdx % dashSeq.length]);
        dsIdx++;
      }
    }, 140);
    cleanups.push(() => clearInterval(flowTimer));
  }

  // Numbered stops with labels
  const stopFC = {
    type: 'FeatureCollection',
    features: stops.map((s, idx) => ({
      type: 'Feature',
      properties: { num: String(s.num ?? idx + 1), title: s.title, label: `${s.num ?? idx + 1}. ${s.title}` },
      geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
    })),
  };
  const stopLayers = [
    { id: 'journey-stops', type: 'circle', paint: { 'circle-radius': 9, 'circle-color': '#fffaf0', 'circle-stroke-color': '#3b2a1a', 'circle-stroke-width': 2 } },
  ];
  if (map.getStyle()?.glyphs) {
    stopLayers.push({
      id: 'journey-stop-nums', type: 'symbol',
      layout: { 'text-field': ['get', 'num'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': '#3b2a1a' },
    });
    stopLayers.push({
      id: 'journey-stop-titles', type: 'symbol',
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 10.5, 'text-offset': [0, 1.4], 'text-anchor': 'top' },
      paint: { 'text-color': '#3b2a1a', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.5 },
    });
  }
  addTemp(map, 'journey-stops', stopFC, stopLayers);

  const drop = addTemp(map, 'droplet', pt(j.path[0]), [
    { id: 'droplet-halo', type: 'circle', paint: { 'circle-radius': 14, 'circle-color': '#2b6f9e', 'circle-opacity': 0.25 } },
    { id: 'droplet', type: 'circle', paint: { 'circle-radius': 7, 'circle-color': '#2b9ae0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }]);
  const sea = addTemp(map, 'sea-route', ln([]), [
    { id: 'sea-route', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#7a4fa0', 'line-width': 3.5, 'line-dasharray': [2, 1.5] } }]);
  const wpLayers = [
    { id: 'sea-waypoints', type: 'circle', paint: { 'circle-radius': 6, 'circle-color': '#7a4fa0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
  ];
  if (map.getStyle()?.glyphs) {
    wpLayers.push({
      id: 'sea-waypoint-labels', type: 'symbol',
      layout: { 'text-field': ['get', 'label'], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'text-offset': [0, -1.2], 'text-anchor': 'bottom' },
      paint: { 'text-color': '#4a226b', 'text-halo-color': '#fffaf0', 'text-halo-width': 1.5 },
    });
  }
  const seaWp = addTemp(map, 'sea-waypoints-src', { type: 'FeatureCollection', features: [] }, wpLayers);

  const prof = j.profile.map(([x, y]) => ({ x, y }));
  const chart = track(new Chart(box.querySelector('#c-prof'), {
    type: 'line',
    data: { datasets: [
      { label: 'Elevation', data: prof, borderColor: '#3a7d44', backgroundColor: '#3a7d4433', fill: true, pointRadius: 0, tension: 0.2 },
      { label: 'Droplet', data: [prof[0]], borderColor: '#2b9ae0', backgroundColor: '#2b9ae0', pointRadius: 7, showLine: false },
    ] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw.y)} m ASL at ${fmt(x.raw.x, 1)} km` } } },
      scales: { x: { type: 'linear', min: 0, max: total, title: { display: true, text: 'km along Vrishabhavati' } }, y: { title: { display: true, text: 'm ASL (Copernicus 30 m DEM)' } } } },
  }));
  const elevAt = d => { const k = prof.findIndex(p => p.x >= d); if (k <= 0) return prof[0].y; return lerp(prof[k - 1].y, prof[k].y, (d - prof[k - 1].x) / ((prof[k].x - prof[k - 1].x) || 1)); };

  let d = 0, nextStop = 0, playing = false, last = 0, pauseUntil = 0;
  const place = (dist, follow) => {
    const [i, t] = at(j.km, dist), a = j.path[i], b = j.path[Math.min(i + 1, j.path.length - 1)];
    const c = [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
    drop.setData(pt(c));
    chart.data.datasets[1].data = [{ x: dist, y: elevAt(dist) }]; chart.update('none');
    if (follow) map.jumpTo({ center: c });
  };
  const card = box.querySelector('#stopcard');
  const showStop = (k, pausedMsg = false) => {
    const s = stops[k];
    const num = s.num ?? k + 1;
    const pauseNote = pausedMsg ? `<div class="notice" style="padding:4px 8px;margin:4px 0"><b>Paused at stop ${num} of ${stops.length}:</b> ${esc(s.why || s.sub)}</div>` : '';
    card.innerHTML = `${pauseNote}<h3>${num}. ${esc(s.title)}</h3>
      <div class="muted">${esc(s.sub)}</div>
      <p class="muted"><b>Why this stop:</b> ${esc(s.why || s.sub)}</p>
      <p class="muted">${fmt(s.km, 1)} km from headwaters · ${fmt(s.elev)} m ASL <span class="badge Derived">Copernicus 30 m DEM</span></p>`;
  };
  const showSea = () => {
    const t = S.to_sea; if (!t?.path?.length) return;
    // Connect Vrishabhavati outlet directly to sea route as one continuous flow
    const contPath = [j.path[j.path.length - 1], ...t.path];
    sea.setData(ln(contPath));
    const wps = t.waypoints || [];
    seaWp.setData({
      type: 'FeatureCollection',
      features: wps.map(w => ({
        type: 'Feature',
        properties: { label: `${w.name} (${fmt(w.km, 1)} km)` },
        geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
      })),
    });
    const xs = contPath.map(p => p[0]), ys = contPath.map(p => p[1]);
    map.fitBounds([[Math.min(...xs, ...j.path.map(p => p[0])), Math.min(...ys)], [Math.max(...xs), Math.max(...ys, ...j.path.map(p => p[1]))]], { padding: 40, pitch: 0, bearing: 0, duration: reduce ? 0 : 1800 });
    card.innerHTML = `<h3>On to the Bay of Bengal</h3>
      <div class="muted">Continuous flow from headwaters (${fmt(total, 1)} km) via Arkavathi &amp; Cauvery (+${fmt(t.length_km)} km across ${fmt(t.reaches)} HydroRIVERS reaches).</div>
      ${wps.length ? `<ul class="muted" style="padding-left:18px;margin:4px 0">${wps.map(w => `<li><b>${esc(w.name)}</b>: ${fmt(w.km, 1)} cumulative km</li>`).join('')}</ul>` : ''}
      <p class="muted"><span class="badge Derived">Derived</span> from HydroRIVERS flow directions.</p>`;
  };

  const setPlaying = on => { playing = on; const b = box.querySelector('#jplay'); if (b) b.textContent = on ? '⏸ Pause' : '▶ Play journey'; };
  const frame = t => {
    if (!playing) return;
    const dt = Math.min(100, t - last); last = t;
    if (t >= pauseUntil) {
      d = Math.min(total, d + (dt / 1000) * (total / 18));
      const s = stops[nextStop];
      if (s && d >= s.km) { d = s.km; showStop(nextStop, true); nextStop++; pauseUntil = t + 2200; }
      place(d, true);
      if (d >= total && nextStop >= stops.length) { setPlaying(false); showSea(); return; }
    }
    raf = requestAnimationFrame(frame);
  };
  const reset = () => { d = 0; nextStop = 0; sea.setData(ln([])); seaWp.setData({ type: 'FeatureCollection', features: [] }); place(0, false); showStop(0, false); nextStop = 1; };
  const play = () => {
    if (playing) { setPlaying(false); cancelAnimationFrame(raf); return; }
    if (d >= total) reset();
    sea.setData(ln([])); seaWp.setData({ type: 'FeatureCollection', features: [] });
    map.easeTo({ center: j.path[Math.round(d / total * (j.path.length - 1))], zoom: 12, pitch: 45, duration: 800 });
    setPlaying(true); pauseUntil = performance.now() + 900; last = performance.now(); raf = requestAnimationFrame(frame);
  };
  const jump = () => {
    setPlaying(false); cancelAnimationFrame(raf);
    if (nextStop >= stops.length) { showSea(); nextStop = 0; return; }
    const s = stops[nextStop]; d = s.km; place(d, false); showStop(nextStop, false); nextStop++;
    map.easeTo({ center: [s.lon, s.lat], zoom: 12.5, duration: reduce ? 0 : 900 });
  };
  box.querySelector('#jplay')?.addEventListener('click', play);
  box.querySelector('#jnext').onclick = jump;
  box.querySelector('#jsea').onclick = () => { setPlaying(false); cancelAnimationFrame(raf); showSea(); };
  cleanups.push(() => { playing = false; });
  reset();
}

async function floodChapter(box) {
  const [fl, vl, tp] = await Promise.all([loadJSON('flood_prone.geojson'), loadJSON('vulnerable.geojson'), loadJSON('typology.geojson')]);
  const counts = {};
  for (const f of tp?.features ?? []) {
    const k = f.properties.typology || f.properties.code || 'Other';
    counts[k] = (counts[k] || 0) + 1;
  }
  const topTyp = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const inV = fc => (fc?.features ?? []).filter(f => f.properties.in_vrishabhavati).length;
  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${inV(fl)}</b><span>flood-prone spots inside valley</span></div>
      <div class="kpi"><b>${inV(vl)}</b><span>vulnerable spots inside valley</span></div>
    </div>
    <h3>Top drain-edge typologies (${fmt(tp?.features?.length)} segments)</h3>
    <table><tbody>${topTyp.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${fmt(v)}</td></tr>`).join('')}</tbody></table>`;
}

function normWard(s) {
  return String(s || '').toLowerCase().replace(/^\d+\s*-\s*/, '').replace(/\bward\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

async function grievanceChapter(box, gr, api) {
  if (!gr) { box.innerHTML = '<div class="notice">Grievance summary not built yet.</div>'; return; }
  const map = api.map;
  const wardsFC = await loadJSON('wards.geojson');
  const matchedMap = new Map((gr.vrish_wards || []).map(w => [normWard(w.ward), w]));

  if (wardsFC?.features?.length) {
    const matchedFeats = wardsFC.features.filter(f => matchedMap.has(normWard(f.properties.name)));
    addTemp(map, 'matched-wards-src', { type: 'FeatureCollection', features: matchedFeats }, [
      { id: 'matched-wards-outline', type: 'line', paint: { 'line-color': '#3b2a1a', 'line-width': 2.5 } },
    ]);
  }

  const popup = new maplibregl.Popup({ closeButton: true, closeOnClick: true });
  const onMove = e => {
    if (!map.getLayer('wards')) return;
    const hits = map.queryRenderedFeatures(e.point, { layers: ['wards'] });
    map.getCanvas().style.cursor = hits.length ? 'pointer' : '';
  };
  const onClick = e => {
    if (!map.getLayer('wards')) return;
    const hits = map.queryRenderedFeatures(e.point, { layers: ['wards'] });
    if (!hits.length) return;
    const p = hits[0].properties;
    const m = matchedMap.get(normWard(p.name));
    const rate = p.area_km2 ? (p.water_complaints || 0) / p.area_km2 : null;
    popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.name)}</b>${m ? ' <span class="badge Observed">Drain-matched</span>' : ''}<br>
      <small>${esc(p.corporation || 'BBMP / GBA')} · Water/drain: <b>${fmt(m?.water_drain ?? p.water_complaints)}</b> (${rate != null ? `${fmt(rate, 1)}/km²` : '–'})<br>
      Total: ${fmt(m?.total ?? p.total_complaints)}${m?.closed_pct != null ? ` · Closed: ${fmt(m.closed_pct, 1)}%` : ''}</small>`).addTo(map);
  };
  map.on('mousemove', onMove);
  map.on('click', onClick);
  cleanups.push(() => { map.off('mousemove', onMove); map.off('click', onClick); popup.remove(); map.getCanvas().style.cursor = ''; });

  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(gr.water_drain_complaints)}</b><span>water, drain &amp; lake complaints</span></div>
      <div class="kpi"><b>${fmt(gr.vrish_ward_water_complaints)}</b><span>in ${gr.vrish_wards.length} drain-matched wards</span></div>
    </div>
    <div class="legend-box">
      <b>Water &amp; drain complaints per ward</b>
      <div class="leg-scale" style="margin-top:4px"><span>0</span><i style="background:linear-gradient(90deg,#f6e8c3,#fdd49e,#e08a00,#b3402f)"></i><span>50+</span></div>
      <div class="leg-item" style="margin-top:4px"><span class="leg-ln" style="background:#3b2a1a;height:3px"></span><span>${gr.vrish_wards.length} drain-matched Vrishabhavati wards (click any ward)</span></div>
    </div>
    <table><thead><tr><th>Ward</th><th>Water/Drain</th><th>Total</th></tr></thead><tbody>
      ${gr.vrish_wards.slice(0, 6).map(w => `<tr><td>${esc(w.ward)}</td><td>${fmt(w.water_drain)}</td><td>${fmt(w.total)}</td></tr>`).join('')}
    </tbody></table>`;
}
