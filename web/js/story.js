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
    text: 'Monsoon storms feed the Vrishabhavati valley. Bengaluru averages 1,077 mm of rain a year, but sudden monthly spikes overwhelm city drains.' },
  { title: '2 · Terrain & valley divides', layers: ['subbasins', 'watersheds', 'rivers', 'slopes', 'basin'], camera: { pitch: 40, bearing: 0 },
    text: 'Bengaluru sits on a high north–south ridge (930–965 m above sea level). Rain on the east drains toward Hebbal and Koramangala; rain on our southwest side flows through Vrishabhavati toward the Arkavathi and Cauvery.',
    needs: ['subbasins', 'rivers'] },
  { title: '3 · Lakes & storm drains', layers: ['primary_drains', 'secondary_drains', 'lakes_existing', 'lakes_lost', 'wetlands', 'basin'], camera: { pitch: 25, bearing: 0 },
    text: 'Lakes and wetlands used to slow down rainwater like sponges. Today, 80 main drains (Raja Kaluves) and 176 side drains carry runoff past 47 surviving lakes—while 41 lake beds inside the valley have been lost.',
    needs: ['primary_drains', 'lakes_existing'] },
  { title: '4 · Along the Vrishabhavati', layers: ['rivers', 'primary_drains', 'lakes_existing', 'flood_prone', 'basin'], camera: { pitch: 40, bearing: -15 },
    text: 'Follow a drop of rain from Peenya and Yeshwanthpur past Rajajinagar, Mysore Road, and Kengeri, out through Byramangala toward the Cauvery river.',
    needs: ['rivers'] },
  { title: '5 · Flood hotspots & bottlenecks', layers: ['flood_prone', 'vulnerable', 'bottlenecks', 'typology', 'primary_drains', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'Garbage blockages, stagnant water, and buildings built right up to drain walls cause recurring street flooding. Test fixes next in the Cascade Simulator tab.',
    needs: ['flood_prone', 'bottlenecks'] },
  { title: '6 · Urban pressure & grievances', layers: ['wards', 'lakes_lost', 'flood_prone', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'Concrete roads and buildings leave little soil to soak up rain. From Jan to Jun 2025, citizens filed 6,352 water, drain, and lake complaints across Bengaluru.',
    needs: ['basin'] },
];

let raf = 0, epoch = 0;
const cleanups = [];
export function stopStory() {
  epoch++; cancelAnimationFrame(raf); raf = 0;
  cleanups.splice(0).forEach(fn => { try { fn(); } catch { /* map may already be gone */ } });
  destroyCharts();
}
function addTemp(map, id, data, layers, beforeId) {
  map.addSource(id, { type: 'geojson', data });
  const bef = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  layers.forEach(l => map.addLayer({ source: id, ...l }, bef));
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
    if (i === 0) rainChapter(el.querySelector('#ch-body'), rain, api);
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
  const latestYr = d.years.at(-1);

  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(d.lpa_mm)} mm</b><span>30-yr average (1991–2020)</span></div>
      <div class="kpi"><b>${fmt(wet.mm / dry.mm, 1)}×</b><span>wettest (${wet.year}) vs driest (${dry.year})</span></div>
    </div>
    <div class="ch-card">
      <div class="ch-card-head"><b>Annual rainfall (1901–2025)</b><span class="badge Observed">Observed</span></div>
      <div class="chartbox" style="height:160px;margin:4px 0"><canvas id="c-yr"></canvas></div>
      <div class="yr-pill" id="yr-label"></div>
      <input id="yr" type="range" min="${d.years[0]}" max="${latestYr}" value="${latestYr}" style="width:100%;accent-color:var(--amber)" aria-label="Year">
    </div>
    <div class="ch-card">
      <div class="ch-card-head"><b>Monthly rain · <span id="yr-mo-title">${latestYr}</span></b><span class="muted" style="font-size:11px">vs 30-yr normal</span></div>
      <div class="muted" id="yr-mo-note" style="font-size:12px;margin-bottom:4px"></div>
      <div class="chartbox" style="height:145px;margin:2px 0 0"><canvas id="c-yr-mo"></canvas></div>
    </div>`;

  const canvas = box.querySelector('#c-yr');
  const chart = barChart(canvas, d.years, d.basin_mean_mm, { label: 'mm', highlight: latestYr });
  const moLabels = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];
  const moChart = track(new Chart(box.querySelector('#c-yr-mo'), {
    type: 'bar',
    data: {
      labels: moLabels,
      datasets: [
        { type: 'bar', label: 'Selected year (mm)', data: new Array(12).fill(0), backgroundColor: '#2b6f9e' },
        { type: 'line', label: '1991–2020 normal (mm)', data: d.monthly_normal_mm || [], borderColor: '#3b2a1a', borderDash: [4, 3], pointRadius: 2, tension: 0.25 },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      plugins: { legend: { display: true, labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: { y: { beginAtZero: true } },
    },
  }));

  const label = box.querySelector('#yr-label');
  const slider = box.querySelector('#yr');
  const moTitle = box.querySelector('#yr-mo-title');
  const moNote = box.querySelector('#yr-mo-note');
  const fullNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const show = y => {
    const idx = d.years.indexOf(y);
    const v = d.basin_mean_mm[idx];
    const enso = [d.el_nino?.[idx] === 'Y' ? 'El Niño' : null, d.la_nina?.[idx] === 'Y' ? 'La Niña' : null].filter(Boolean).join(' / ');
    label.textContent = `${y}: ${fmt(v, 1)} mm (${v >= mean ? '+' : ''}${fmt(v - mean)} vs 125-yr mean)${enso ? ` · ${enso}` : ''}`;
    chart.data.datasets[0].backgroundColor = d.years.map(x => (x === y ? '#c47f17' : '#2b6f9e'));
    chart.update('none');

    const monthly = d.rows?.[idx]?.monthly || [];
    moTitle.textContent = String(y);
    if (monthly.length === 12) {
      const norms = d.monthly_normal_mm || [];
      moChart.data.datasets[0].data = monthly;
      moChart.data.datasets[0].backgroundColor = monthly.map((mv, mi) => (mv != null && norms[mi] && mv >= 1.5 * norms[mi] ? '#c47f17' : '#2b6f9e'));
      moChart.update('none');
      let pkI = 0;
      for (let mi = 1; mi < 12; mi++) if ((monthly[mi] ?? -1) > (monthly[pkI] ?? -1)) pkI = mi;
      const pkVal = monthly[pkI];
      const pkNorm = norms[pkI];
      moNote.textContent = pkVal != null && pkNorm
        ? `Peak month: ${fullNames[pkI]} = ${fmt(pkVal, 1)} mm (${fmt(pkVal / pkNorm, 1)}× normal ${fmt(pkNorm, 1)} mm).`
        : '';
    }
  };

  slider.oninput = () => show(+slider.value);
  show(latestYr);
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
    <b>5 Bengaluru valleys</b>
    <div class="legend-grid">
      ${valleys.map(([n, c]) => `<div class="leg-item"><span class="leg-sw" style="background:${c}"></span><span>${esc(n)}</span></div>`).join('')}
      <div class="leg-item"><span class="leg-ln" style="background:#8b0000"></span><span>High ridge (border)</span></div>
      <div class="leg-item"><span class="leg-ln" style="background:#1d4f91"></span><span>Vrishabhavati rivers</span></div>
    </div>
  </div>
  <div class="ch-card" style="margin-top:8px">
    <b>How to read the map</b>
    <p class="muted" style="margin:4px 0 0">The red dashed line is the high ground (~930–965 m, checked via 30 m satellite data). Rain inside the orange zone flows southwest to the Cauvery. Use <b>N ↑</b> at bottom-left for North.</p>
  </div>`;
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
      <label class="lrow" style="margin-top:6px">If lake depth was: <b id="st-depth-val">1.0</b> m
        <input id="st-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" aria-label="Assumed lake depth in metres">
      </label>
    </div>
    <div class="legend-box">
      <b>Map guide</b>
      <div class="legend-grid">
        <div class="leg-item"><span class="leg-sw" style="background:#1d6fa5"></span><span>Surviving lakes (${ex?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#8b4513"></span><span>Lost lakes (${lost?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-sw" style="background:#0096a0"></span><span>Wetlands (${wet?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#2b6f9e"></span><span>Main drains (${pd?.features?.length ?? 0})</span></div>
        <div class="leg-item"><span class="leg-ln" style="background:#5a9bd4"></span><span>Side drains (${sd?.features?.length ?? 0})</span></div>
      </div>
    </div>
    <div class="kpis">
      <div class="kpi"><b>${fmt(pd?.features?.length)}</b><span>main drains (${fmt(pdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(sd?.features?.length)}</b><span>side drains (${fmt(sdKm, 1)} km)</span></div>
      <div class="kpi"><b>${fmt(exCnt)}</b><span>surviving lakes (${fmt(exHa, 1)} ha)</span></div>
      <div class="kpi"><b>${fmt(lostCnt)}</b><span>lost lakes (${fmt(lostHa, 1)} ha)</span></div>
    </div>
    <div class="stopcard" id="st-sdg"></div>
    <p class="muted">Tip: Click any blue or brown lake on the map to see its name and size.</p>`;

  const updateDepth = () => {
    const d = +box.querySelector('#st-depth').value;
    box.querySelector('#st-depth-val').textContent = d.toFixed(1);
    const litresIn = lostHa * 10000 * d * 1000;
    const blIn = litresIn / 1e9; // 1 ha = 10,000 m2; 1 m3 = 1,000 L
    const peopleDays = litresIn / 135; // 135 L/person/day urban norm
    box.querySelector('#st-lost-headline').textContent = `Lost lakes could have held about ${blIn.toFixed(2)} billion litres.`;
    box.querySelector('#st-lost-sub').textContent = `${fmt(lostHa, 1)} ha of lost lake beds inside the valley × ${d.toFixed(1)} m depth.`;
    box.querySelector('#st-sdg').innerHTML = `<h3>Why this matters <span class="badge Derived">Impact</span></h3>
      <p class="muted">Restoring lakes cuts street flooding and recharges groundwater. At <b>135 L/person/day</b> (standard daily home use), ${blIn.toFixed(2)}B L equals <b>${fmt(peopleDays / 1e6, 1)} million person-days</b> of water.</p>
      <p class="muted"><b>SDG 6</b> (Clean Water) · <b>SDG 11</b> (Flood-Safe Cities) · <b>SDG 13</b> (Climate Resilience)</p>`;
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

  box.innerHTML = `<div class="kpis"><div class="kpi"><b>${fmt(total, 1)} km</b><span>river path in city</span></div><div class="kpi"><b>${fmt(j.drop_m)} m</b><span>downhill drop</span></div></div>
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
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw.y)} m high at ${fmt(x.raw.x, 1)} km` } } },
      scales: { x: { type: 'linear', min: 0, max: total, title: { display: true, text: 'Distance along river (km)' } }, y: { title: { display: true, text: 'Height above sea (m)' } } } },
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
      <p class="muted">${fmt(s.km, 1)} km from start · ${fmt(s.elev)} m above sea <span class="badge Derived">Satellite height</span></p>`;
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
      <div class="muted">Water leaves the city (${fmt(total, 1)} km), joins the Arkavathi &amp; Cauvery, and travels +${fmt(t.length_km)} km to the ocean.</div>
      ${wps.length ? `<ul class="muted" style="padding-left:18px;margin:4px 0">${wps.map(w => `<li><b>${esc(w.name)}</b>: ${fmt(w.km, 1)} km total</li>`).join('')}</ul>` : ''}`;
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
      <div class="kpi"><b>${inV(fl)}</b><span>flood-prone spots in valley</span></div>
      <div class="kpi"><b>${inV(vl)}</b><span>vulnerable spots in valley</span></div>
    </div>
    <div class="ch-card">
      <b>What sits next to the drain walls? (${fmt(tp?.features?.length)} checks)</b>
      <table style="margin-top:4px"><tbody>${topTyp.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${fmt(v)}</b></td></tr>`).join('')}</tbody></table>
    </div>`;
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
      <div class="kpi"><b>${fmt(gr.water_drain_complaints)}</b><span>water &amp; drain complaints (city)</span></div>
      <div class="kpi"><b>${fmt(gr.vrish_ward_water_complaints)}</b><span>in ${gr.vrish_wards.length} valley wards</span></div>
    </div>
    <div class="legend-box">
      <b>Complaints per ward (click map to inspect)</b>
      <div class="leg-scale" style="margin-top:4px"><span>0</span><i style="background:linear-gradient(90deg,#f6e8c3,#fdd49e,#e08a00,#b3402f)"></i><span>50+</span></div>
      <div class="leg-item" style="margin-top:4px"><span class="leg-ln" style="background:#3b2a1a;height:3px"></span><span>${gr.vrish_wards.length} valley wards along drains</span></div>
    </div>
    <div class="ch-card">
      <b>Top complaining valley wards (Jan–Jun 2025)</b>
      <table style="margin-top:4px"><thead><tr><th>Ward</th><th>Water/Drain</th><th>Total</th></tr></thead><tbody>
        ${gr.vrish_wards.slice(0, 6).map(w => `<tr><td>${esc(w.ward)}</td><td><b>${fmt(w.water_drain)}</b></td><td>${fmt(w.total)}</td></tr>`).join('')}
      </tbody></table>
    </div>`;
}
