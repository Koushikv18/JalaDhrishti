// Water Journey: six chapters following rain -> terrain -> where rain goes -> rivers and
// reservoirs -> groundwater -> uses. Each chapter sets a map scene (layers + camera).
// Chapter 1 is fully data-driven from rain_summary.json. The other chapters switch their map
// layers on, and say clearly when the data behind them has not been built yet.
import { loadJSON, esc, fmt } from './data.js';
import { barChart, destroyCharts, track } from './panels.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

const CHAPTERS = [
  { title: '1 · Rain falls', layers: ['chirps_grid', 'rain_stations', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'The Ghataprabha starts in the Western Ghats, where monsoon rain is heavy, and flows east into drier plains. Gauge records show how much rain falls and how much it varies from year to year.' },
  { title: '2 · How does water flow?', layers: ['subbasins', 'watersheds', 'rivers', 'basin'], camera: { pitch: 55, bearing: 20 },
    text: 'Terrain decides where rain goes. Ridges split the land into sub-basins and watersheds, and every drop in a watershed leaves through the same river reach.',
    needs: ['subbasins', 'rivers'] },
  { title: '3 · Where does the rain go?', layers: ['rivers', 'waterbodies', 'basin'], camera: { pitch: 30, bearing: 0 },
    text: 'Rain runs off the surface, soaks into the ground, or returns to the air through plants and evaporation. This split is conceptual here: it is not measured and no water balance is attempted.',
    needs: ['rivers'] },
  { title: '4 · From the Ghats to the sea', layers: ['rivers', 'reservoirs', 'discharge', 'dams', 'basin'], camera: { pitch: 40, bearing: -15 },
    text: 'The river passes reservoirs such as Hidkal and gauges such as Lolsur before joining the Krishna. Reservoir levels and measured flows show how much water is held and released.',
    needs: ['rivers', 'reservoirs', 'discharge'] },
  { title: '5 · Water underground', layers: ['groundwater', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'Wells show whether the water table is rising or falling. Larger depth to water means a deeper water table.',
    needs: ['groundwater'] },
  { title: '6 · Who uses the water?', layers: ['settlements', 'command_areas', 'canals', 'reservoirs', 'industry', 'basin'], camera: { pitch: 0, bearing: 0 },
    text: 'People, farms and industry all draw on the same water. Canals carry reservoir releases to irrigation command areas.',
    needs: ['settlements', 'command_areas'] },
];

let timer = null, raf = 0, epoch = 0; // epoch changes whenever a chapter is left, so late async work can bail out
const cleanups = [];
export function stopStory() {
  epoch++; clearInterval(timer); timer = null; cancelAnimationFrame(raf); raf = 0;
  cleanups.splice(0).forEach(fn => { try { fn(); } catch { /* map may already be gone */ } });
  destroyCharts();
}
// Temporary map sources/layers a chapter adds; removed when the chapter is left.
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
  const rain = await loadJSON('rain_summary.json');
  const S = await loadJSON('story.json');
  const go = n => { i = Math.max(0, Math.min(CHAPTERS.length - 1, n)); api.state.chapter = i; draw(); };

  function draw() {
    stopStory();
    const c = CHAPTERS[i];
    const missing = (c.needs || []).filter(id => !api.available(id));
    el.innerHTML = `<div class="steps">${CHAPTERS.map((_, k) => `<button data-k="${k}" class="${k < i ? 'done' : k === i ? 'cur' : ''}" aria-label="Chapter ${k + 1}"></button>`).join('')}</div>
      <h2>${esc(c.title)}</h2><p>${esc(c.text)}</p>
      ${missing.length ? `<div class="notice">Map data for this chapter is not built yet (${missing.map(esc).join(', ')}). Run <code>pipeline/run_all.sh</code> with network access to generate it into <code>web/data/</code>.</div>` : ''}
      <div id="ch-body"></div>
      <div class="navrow"><button id="prev" ${i === 0 ? 'disabled' : ''}>← Previous</button><button id="next" ${i === CHAPTERS.length - 1 ? 'disabled' : ''}>Next →</button></div>`;
    el.querySelectorAll('.steps button').forEach(b => b.onclick = () => go(+b.dataset.k));
    el.querySelector('#prev').onclick = () => go(i - 1);
    el.querySelector('#next').onclick = () => go(i + 1);
    api.setScene(i === 4 && S?.gw ? ['basin'] : c.layers, c.camera);
    if (i === 0) rainChapter(el.querySelector('#ch-body'), rain);
    if (i === 3) journeyChapter(el.querySelector('#ch-body'), api, S);
    if (i === 4) groundwaterChapter(el.querySelector('#ch-body'), api, S);
    if (i === 5) el.querySelector('#ch-body').innerHTML = '<p class="muted">Household need is only illustrative (about 100 L per person per day). Industry layers show mapped presence, not water use.</p>';
  }

  api.keys = e => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
  draw();
}

function rainChapter(box, d) {
  if (!d) { box.innerHTML = '<div class="notice">Rainfall summary not built yet. Run <code>python pipeline/09_rain_summary.py</code>.</div>'; return; }
  const vals = d.basin_mean_mm.filter(v => v != null);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const wet = Math.max(...vals), dry = Math.min(...vals);
  box.innerHTML = `<div class="kpis">
      <div class="kpi"><b>${fmt(mean)} mm</b><span>mean annual rain across gauges</span></div>
      <div class="kpi"><b>${fmt(wet / dry, 1)}×</b><span>wettest vs driest year (${fmt(wet)} vs ${fmt(dry)} mm)</span></div></div>
    <p class="muted">Gauge-based <span class="badge Observed">Observed</span>: mean of ${d.stations.length} KWRIS gauges, years with at least 330 valid days. Gridded CHIRPS estimates (when built) are higher in the Ghats.</p>
    <div class="chartbox"><canvas id="c-yr"></canvas></div>
    <p><b id="yr-label"></b></p>
    <input id="yr" type="range" min="${d.years[0]}" max="${d.years.at(-1)}" value="${d.years.at(-1)}" style="width:100%" aria-label="Year">
    <button class="btn" id="play">▶ Play 1991–2025</button>`;
  const canvas = box.querySelector('#c-yr');
  const chart = barChart(canvas, d.years, d.basin_mean_mm, { label: 'mm', highlight: d.years.at(-1) });
  const label = box.querySelector('#yr-label'), slider = box.querySelector('#yr');
  const show = y => {
    const v = d.basin_mean_mm[d.years.indexOf(y)];
    label.textContent = `${y}: ${v == null ? 'not enough gauge data' : fmt(v) + ' mm'}${v ? ` (${v >= mean ? '+' : ''}${fmt(v - mean)} vs mean)` : ''}`;
    chart.data.datasets[0].backgroundColor = d.years.map(x => (x === y ? '#c47f17' : '#2b6f9e'));
    chart.update('none');
  };
  slider.oninput = () => show(+slider.value);
  box.querySelector('#play').onclick = () => {
    if (timer) { clearInterval(timer); timer = null; return; }
    if (reduce) return;
    let y = d.years[0];
    timer = setInterval(() => { slider.value = y; show(y); if (++y > d.years.at(-1)) { clearInterval(timer); timer = null; } }, 400);
  };
  show(d.years.at(-1));
}

// ---- Chapter 4: the droplet journey (README §3.2) -----------------------------------------------
const lerp = (a, b, t) => a + (b - a) * t;
function at(km, d) { // position along the path at a given distance, by binary search over cumulative km
  let lo = 0, hi = km.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; km[m] <= d ? (lo = m) : (hi = m); }
  const t = km[hi] === km[lo] ? 0 : Math.min(1, Math.max(0, (d - km[lo]) / (km[hi] - km[lo])));
  return [lo, t];
}

async function journeyChapter(box, api, S) {
  const j = S?.journey;
  if (!j?.path?.length) { box.innerHTML = '<div class="notice">Journey data (<code>story.json</code>) is not built yet. Run pipeline step 07 with network access.</div>'; return; }
  const map = api.map, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, mine = epoch;
  const [resv, disc] = await Promise.all([loadJSON('reservoirs.geojson'), loadJSON('discharge.geojson')]);
  if (mine !== epoch) return;
  const find = (fc, word) => fc?.features.find(f => String(f.properties.name).toLowerCase().includes(word))?.properties;
  const hidkal = find(resv, 'hidkal'), lolsur = find(disc, 'lolsur');
  const stops = j.stops, total = j.length_km;

  box.innerHTML = `<div class="kpis"><div class="kpi"><b>${fmt(total)} km</b><span>headwaters to the Krishna</span></div><div class="kpi"><b>${fmt(j.drop_m)} m</b><span>drop in elevation</span></div></div>
    <div class="chartbox"><canvas id="c-prof"></canvas></div>
    <div class="stopcard" id="stopcard" aria-live="polite"></div>
    <div class="row">${reduce ? '' : '<button class="btn" id="jplay">▶ Play journey</button>'}<button class="btn ghost" id="jnext">Next stop</button><button class="btn ghost" id="jsea">Route to the sea</button></div>
    ${reduce ? '<p class="muted">Animation is off because reduce-motion is set. Use <b>Next stop</b> to step along the river.</p>' : ''}`;

  addTemp(map, 'journey-path', ln(j.path), [
    { id: 'journey-path', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#2b6f9e', 'line-width': 3, 'line-opacity': 0.9 } }]);
  addTemp(map, 'journey-stops', { type: 'FeatureCollection', features: stops.map(s => ({ type: 'Feature', properties: { title: s.title }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) }, [
    { id: 'journey-stops', type: 'circle', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#3b2a1a', 'circle-stroke-width': 2 } }]);
  const drop = addTemp(map, 'droplet', pt(j.path[0]), [
    { id: 'droplet-halo', type: 'circle', paint: { 'circle-radius': 14, 'circle-color': '#2b6f9e', 'circle-opacity': 0.25 } },
    { id: 'droplet', type: 'circle', paint: { 'circle-radius': 7, 'circle-color': '#2b9ae0', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } }]);
  const sea = addTemp(map, 'sea-route', ln([]), [
    { id: 'sea-route', type: 'line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#7a4fa0', 'line-width': 3, 'line-dasharray': [2, 1.5] } }]);

  // Elevation profile with a marker that moves with the droplet.
  const prof = j.profile.map(([x, y]) => ({ x, y }));
  const chart = track(new Chart(box.querySelector('#c-prof'), {
    type: 'line',
    data: { datasets: [
      { label: 'Elevation', data: prof, borderColor: '#3a7d44', backgroundColor: '#3a7d4433', fill: true, pointRadius: 0, tension: 0.2 },
      { label: 'Droplet', data: [prof[0]], borderColor: '#2b9ae0', backgroundColor: '#2b9ae0', pointRadius: 7, showLine: false },
    ] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw.y)} m at ${fmt(x.raw.x, 1)} km` } } },
      scales: { x: { type: 'linear', min: 0, max: total, title: { display: true, text: 'km along the river' } }, y: { title: { display: true, text: 'm above sea level' } } } },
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
  const showStop = k => {
    const s = stops[k]; let extra = '';
    if (s.key === 'hidkal' && hidkal?.latest_pct != null) extra = `<div class="gauge"><i style="width:0%"></i></div><small>${fmt(hidkal.latest_pct, 1)}% full${hidkal.latest_gross != null ? ` · ${fmt(hidkal.latest_gross, 2)} TMC gross storage` : ''} <span class="badge Observed">Observed</span></small>`;
    if (s.key === 'gokak' && lolsur?.mean_q != null) extra = `<small>Measured mean flow at ${esc(lolsur.name)}: ${fmt(lolsur.mean_q, 1)} m³/s <span class="badge Observed">Observed</span>${lolsur.note ? `<br>${esc(lolsur.note)}` : ''}</small>`;
    card.innerHTML = `<h3>${esc(s.title)}</h3><div class="muted">${esc(s.sub)}</div><p class="muted">${fmt(s.km, 1)} km from the source · ${fmt(s.elev)} m above sea level</p>${extra}`;
    const g = card.querySelector('.gauge i'); if (g) requestAnimationFrame(() => requestAnimationFrame(() => (g.style.width = `${Math.min(100, hidkal.latest_pct)}%`)));
  };
  const showSea = () => {
    const t = S.to_sea; if (!t?.path?.length) { card.innerHTML = '<h3>Route to the sea</h3><div class="muted">Not built yet (pipeline step 07).</div>'; return; }
    sea.setData(ln(t.path));
    const xs = t.path.map(p => p[0]), ys = t.path.map(p => p[1]);
    map.fitBounds([[Math.min(...xs, ...j.path.map(p => p[0])), Math.min(...ys)], [Math.max(...xs), Math.max(...ys, ...j.path.map(p => p[1]))]], { padding: 40, pitch: 0, bearing: 0, duration: reduce ? 0 : 1800 });
    card.innerHTML = `<h3>On to the Bay of Bengal</h3><div class="muted">The Krishna carries the water a further ${fmt(t.length_km)} km, across ${fmt(t.reaches)} reaches of the global river network, to the sea.</div><p class="muted"><span class="badge Derived">Derived</span> from HydroRIVERS flow directions.</p>`;
  };

  const setPlaying = on => { playing = on; const b = box.querySelector('#jplay'); if (b) b.textContent = on ? '⏸ Pause' : '▶ Play journey'; };
  const frame = t => {
    if (!playing) return;
    const dt = Math.min(100, t - last); last = t;
    if (t >= pauseUntil) {
      d = Math.min(total, d + (dt / 1000) * (total / 24)); // about 24 s for the whole river
      const s = stops[nextStop];
      if (s && d >= s.km) { d = s.km; showStop(nextStop); nextStop++; pauseUntil = t + 2600; }
      place(d, true);
      if (d >= total && nextStop >= stops.length) { setPlaying(false); showSea(); return; }
    }
    raf = requestAnimationFrame(frame);
  };
  const reset = () => { d = 0; nextStop = 0; place(0, false); showStop(0); nextStop = 1; };
  const play = () => {
    if (playing) { setPlaying(false); cancelAnimationFrame(raf); return; }
    if (d >= total) reset();
    sea.setData(ln([]));
    map.easeTo({ center: j.path[Math.round(d / total * (j.path.length - 1))], zoom: 10.5, pitch: 50, duration: 800 });
    setPlaying(true); pauseUntil = performance.now() + 900; last = performance.now(); raf = requestAnimationFrame(frame);
  };
  const jump = () => { // step to the next stop without animation
    setPlaying(false); cancelAnimationFrame(raf);
    if (nextStop >= stops.length) { reset(); map.easeTo({ center: j.path[0], zoom: 10, duration: reduce ? 0 : 800 }); return; }
    const s = stops[nextStop]; d = s.km; place(d, false); showStop(nextStop); nextStop++;
    map.easeTo({ center: [s.lon, s.lat], zoom: 10.5, duration: reduce ? 0 : 900 });
  };
  box.querySelector('#jplay')?.addEventListener('click', play);
  box.querySelector('#jnext').onclick = jump;
  box.querySelector('#jsea').onclick = () => { setPlaying(false); cancelAnimationFrame(raf); showSea(); };
  cleanups.push(() => { playing = false; });
  reset();
}

// ---- Chapter 5: groundwater time-lapse ------------------------------------------------------------
async function groundwaterChapter(box, api, S) {
  const gw = S?.gw, mine = epoch, wells = await loadJSON('groundwater.geojson');
  if (mine !== epoch) return;
  if (!gw?.wells || !Object.keys(gw.wells).length) { box.innerHTML = '<div class="notice">The 2000–2025 time-lapse needs <code>story.json</code> (pipeline steps 05 and 07).</div>'; return; }
  const map = api.map, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [y0, y1] = gw.years, years = Array.from({ length: y1 - y0 + 1 }, (_, k) => y0 + k), codes = Object.keys(gw.wells);
  const frameFor = k => ({ type: 'FeatureCollection', features: codes.map(c => ({ type: 'Feature', properties: { code: c, depth: gw.wells[c][k] }, geometry: { type: 'Point', coordinates: gw.coords[c] } })) });
  const src = addTemp(map, 'gw-lapse', frameFor(years.length - 1), [
    { id: 'gw-lapse', type: 'circle', paint: {
      'circle-radius': 6, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2,
      'circle-color': ['case', ['==', ['get', 'depth'], null], '#c9c0b0', ['interpolate', ['linear'], ['get', 'depth'], 5, '#9ecae1', 15, '#fdd49e', 30, '#d7301f']] } }]);

  // Ten-year trend per well comes from the well summaries (positive m/yr = deeper = falling).
  const tr = (wells?.features ?? []).map(f => f.properties).filter(p => p.trend_m_yr != null);
  const falling = tr.filter(p => p.trend_m_yr > 0.05).sort((a, b) => b.trend_m_yr - a.trend_m_yr), rising = tr.filter(p => p.trend_m_yr < -0.05);
  box.innerHTML = `<div class="kpis"><div class="kpi"><b>${rising.length}</b><span>wells with a rising water table (10 yr)</span></div><div class="kpi"><b>${falling.length}</b><span>wells with a falling water table</span></div></div>
    <p class="muted"><span class="badge Observed">Observed</span> Pre-monsoon (April–June) depth to water in ${codes.length} wells with at least 3 such years.</p>
    <div class="gwlegend">shallow <i></i> deep (m below ground)</div>
    <div class="chartbox"><canvas id="c-gw"></canvas></div>
    <p><b id="gw-label"></b></p>
    <input id="gw-yr" type="range" min="${y0}" max="${y1}" value="${y1}" style="width:100%" aria-label="Year">
    ${reduce ? '' : `<button class="btn" id="gw-play">▶ Play ${y0}–${y1}</button>`}
    ${falling.length ? `<h3>Fastest-falling wells</h3><table><tbody>${falling.slice(0, 5).map(p => `<tr class="click" data-code="${esc(p.code)}"><td>${esc(p.gp || p.block || p.code)}</td><td>${fmt(p.trend_m_yr, 2)} m/yr deeper</td></tr>`).join('')}</tbody></table>` : ''}`;

  const chart = track(new Chart(box.querySelector('#c-gw'), {
    type: 'line',
    data: { labels: years, datasets: [
      { label: 'Median depth', data: gw.median, borderColor: '#b3402f', pointRadius: 2, spanGaps: false, tension: 0.2 },
      { label: 'Year', data: years.map(() => null), borderColor: '#c47f17', backgroundColor: '#c47f17', pointRadius: 7, showLine: false } ] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } },
      scales: { x: { ticks: { maxTicksLimit: 9 } }, y: { reverse: true, title: { display: true, text: 'median depth (m)' } } } },
  }));
  const label = box.querySelector('#gw-label'), slider = box.querySelector('#gw-yr');
  const show = y => {
    const k = y - y0, m = gw.median[k], n = codes.filter(c => gw.wells[c][k] != null).length;
    label.textContent = `${y}: ${m == null ? 'fewer than 10 wells reporting' : `median ${fmt(m, 1)} m`} (${n} wells)`;
    src.setData(frameFor(k));
    chart.data.datasets[1].data = years.map((_, q) => (q === k ? m : null)); chart.update('none');
  };
  slider.oninput = () => show(+slider.value);
  box.querySelector('#gw-play')?.addEventListener('click', () => {
    if (timer) { clearInterval(timer); timer = null; return; }
    let y = +slider.value >= y1 ? y0 : +slider.value;
    timer = setInterval(() => { slider.value = y; show(y); if (++y > y1) { clearInterval(timer); timer = null; } }, 500);
  });
  box.querySelectorAll('tr.click').forEach(tr => tr.onclick = () => {
    const f = wells.features.find(x => x.properties.code === tr.dataset.code);
    if (f) map.flyTo({ center: f.geometry.coordinates, zoom: 11, duration: reduce ? 0 : 1000 });
  });
  show(y1);
}
