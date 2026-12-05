// Water Journey animations driven by story.json (pipeline step 07):
//   * the droplet journey (ch. 4): a droplet travels the river from the headwaters to the Krishna,
//     pausing at each stop, with the camera following and an elevation-profile marker;
//     a final leg draws the Krishna's route to the sea.
//   * the groundwater time-lapse (ch. 5): pre-monsoon depth to water per well, 2000-2025.
// Everything is cleaned up by stopJourney(), which story.js calls whenever a chapter is left.
import { esc, fmt, loadJSON } from './data.js';
import { trackChart } from './panels.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMPTY = { type: 'FeatureCollection', features: [] };
const pt = c => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } }] });
const ln = c => ({ type: 'FeatureCollection', features: c.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: c } }] : [] });

let M = null, raf = 0, timer = null, owned = [], epoch = 0;       // owned = [layerIds], sources share the id of their layer
export function stopJourney() {
  epoch++;
  cancelAnimationFrame(raf); raf = 0; clearInterval(timer); timer = null;
  if (M) for (const id of owned) { if (M.getLayer(id)) M.removeLayer(id); if (M.getSource(id)) M.removeSource(id); }
  owned = [];
}
function addSrc(id, type, paint, layout = {}) {
  if (M.getSource(id)) return;
  M.addSource(id, { type: 'geojson', data: EMPTY });
  M.addLayer({ id, type, source: id, paint, layout });
  owned.push(id);
}
const setData = (id, d) => M.getSource(id)?.setData(d);

// ---- Droplet journey -----------------------------------------------------------------------
export async function droplet(box, api, S) {
  M = api.map; const my = epoch;
  const J = S.journey, sea = S.to_sea, stops = [...J.stops].sort((a, b) => a.km - b.km);
  const res = (await loadJSON('reservoirs.geojson'))?.features?.find(f => /hidkal/i.test(f.properties.name))?.properties;
  if (my !== epoch) return; // the chapter was left while the reservoir file loaded
  addSrc('jr-path', 'line', { 'line-color': '#2b6f9e', 'line-width': 2, 'line-opacity': 0.35 });
  addSrc('jr-done', 'line', { 'line-color': '#2b9bd9', 'line-width': 4 }, { 'line-cap': 'round' });
  addSrc('jr-sea', 'line', { 'line-color': '#2b9bd9', 'line-width': 3, 'line-dasharray': [2, 1] });
  addSrc('jr-stops', 'circle', { 'circle-radius': 5, 'circle-color': '#fffaf0', 'circle-stroke-color': '#3b2a1a', 'circle-stroke-width': 2 });
  addSrc('jr-drop', 'circle', { 'circle-radius': 9, 'circle-color': '#2b9bd9', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2.5 });
  setData('jr-path', ln(J.path));
  setData('jr-stops', { type: 'FeatureCollection', features: stops.map(s => ({ type: 'Feature', properties: { title: s.title }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })) });

  box.innerHTML = `<div class="row"><button class="btn" id="jr-play">▶ Play the journey</button> <button class="btn ghost" id="jr-reset">Reset</button></div>
    <div class="kpis"><div class="kpi"><b id="jr-km">0 km</b><span>of ${fmt(J.length_km, 1)} km along the river</span></div>
      <div class="kpi"><b id="jr-el">${fmt(J.profile[0][1])} m</b><span>elevation · drops ${fmt(J.drop_m)} m in total</span></div></div>
    <div id="jr-card" class="notice"></div>
    <div class="chartbox"><canvas id="jr-prof" aria-label="Elevation profile along the river"></canvas></div>
    <div class="row" id="jr-stops-row">${stops.map((s, i) => `<button class="chip" data-i="${i}">${esc(s.title)}</button>`).join('')}</div>
    <p class="muted">The droplet follows the mapped river line. Its speed is for illustration only: it is not a travel-time model. Elevation comes from the Copernicus DEM along the channel.${sea ? ` After the Krishna confluence the route continues ${fmt(sea.length_km)} km to the sea.` : ''}</p>`;

  const $ = s => box.querySelector(s), card = $('#jr-card');
  const chart = trackChart(new Chart($('#jr-prof'), {
    type: 'line',
    data: { datasets: [
      { data: J.profile.map(([x, y]) => ({ x, y })), borderColor: '#2b6f9e', backgroundColor: '#2b6f9e33', fill: true, pointRadius: 0, borderWidth: 2 },
      { data: [{ x: 0, y: J.profile[0][1] }], showLine: false, pointRadius: 7, pointBackgroundColor: '#2b9bd9', pointBorderColor: '#fff', pointBorderWidth: 2 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, parsing: false, plugins: { legend: { display: false }, tooltip: { enabled: false } },
      scales: { x: { type: 'linear', min: 0, max: J.length_km, title: { display: true, text: 'km from headwaters' } }, y: { title: { display: true, text: 'm' } } } },
  }));

  const elevAt = km => { const p = J.profile; let i = 1; while (i < p.length - 1 && p[i][0] < km) i++; const [x0, y0] = p[i - 1], [x1, y1] = p[i]; return x1 === x0 ? y0 : y0 + (y1 - y0) * Math.min(1, Math.max(0, (km - x0) / (x1 - x0))); };
  const locate = km => { // path index and interpolated coordinate at a distance along the river
    const K = J.km; let lo = 0, hi = K.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; K[m] <= km ? (lo = m) : (hi = m); }
    const f = K[hi] === K[lo] ? 0 : Math.min(1, Math.max(0, (km - K[lo]) / (K[hi] - K[lo])));
    const a = J.path[lo], b = J.path[hi];
    return { i: lo, c: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f] };
  };
  const render = km => {
    const { i, c } = locate(km), e = elevAt(km);
    setData('jr-drop', pt(c)); setData('jr-done', ln([...J.path.slice(0, i + 1), c]));
    $('#jr-km').textContent = `${fmt(km, 1)} km`; $('#jr-el').textContent = `${fmt(e)} m`;
    chart.data.datasets[1].data = [{ x: km, y: e }]; chart.update('none');
    return c;
  };
  const gauge = () => {
    if (res?.latest_pct == null) return '<p class="muted">Latest reservoir level not available (reservoirs.geojson not built).</p>';
    return `<div class="gauge" role="img" aria-label="${fmt(res.latest_pct, 1)} percent full"><div class="gfill" style="width:0%"></div><span>${fmt(res.latest_pct, 1)}% full</span></div><p class="muted">Latest reading${res.last ? `, ${esc(res.last)}` : ''}. Observed.</p>`;
  };
  const arrive = s => {
    card.innerHTML = `<b>${esc(s.title)}</b><br>${esc(s.sub)}<br><span class="muted">${fmt(s.km, 1)} km · ${fmt(s.elev)} m</span>${s.key === 'hidkal' ? gauge() : ''}`;
    if (s.key === 'hidkal' && res?.latest_pct != null) requestAnimationFrame(() => requestAnimationFrame(() => { const g = card.querySelector('.gfill'); if (g) g.style.width = `${Math.min(100, res.latest_pct)}%`; }));
  };

  let km = 0, si = 0, wait = 0, playing = false, last = 0, phase = 'river', seaT = 0;
  const total = J.length_km, speed = total / 38; // about 38 s end to end
  const btn = $('#jr-play');
  const setPlaying = on => { playing = on; btn.textContent = on ? '⏸ Pause' : (phase === 'done' ? '↻ Replay' : (km > 0 || seaT > 0 ? '▶ Resume' : '▶ Play the journey')); };
  const start = () => {
    const c = render(km); M.easeTo({ center: c, zoom: 10.5, pitch: reduce ? 0 : 45, duration: reduce ? 0 : 1000 });
  };
  const reset = () => { cancelAnimationFrame(raf); km = 0; si = 0; wait = 0; seaT = 0; phase = 'river'; setData('jr-sea', EMPTY); setPlaying(false); start(); arrive(stops[0]); };
  const seaLeg = () => {
    phase = 'sea'; seaT = 0;
    const all = [...J.path.slice(-1), ...sea.path];
    const b = all.reduce((q, c) => [[Math.min(q[0][0], c[0]), Math.min(q[0][1], c[1])], [Math.max(q[1][0], c[0]), Math.max(q[1][1], c[1])]], [[180, 90], [-180, -90]]);
    M.fitBounds(b, { padding: 50, pitch: 0, duration: reduce ? 0 : 1500 });
    card.innerHTML = `<b>On to the sea</b><br>The Krishna carries the water ${fmt(sea.length_km)} km further to the Bay of Bengal.`;
  };
  const frame = t => {
    if (!playing) return;
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (phase === 'river') {
      if (wait > 0) wait -= dt;
      else {
        km = Math.min(total, km + speed * dt);
        const s = stops[si];
        if (s && km >= s.km) { km = s.km; arrive(s); si++; wait = 2.8; if (si >= stops.length) phase = sea?.path?.length ? 'pre-sea' : 'finish'; }
        else if (km >= total) { phase = sea?.path?.length ? 'pre-sea' : 'finish'; wait = 1; }
      }
      M.jumpTo({ center: render(km) });
    } else if (phase === 'finish') {
      wait -= dt; if (wait <= 0) { phase = 'done'; setPlaying(false); return; }
    } else if (phase === 'pre-sea') {
      wait -= dt; if (wait <= 0) seaLeg();
    } else if (phase === 'sea') {
      seaT = Math.min(1, seaT + dt / 7);
      setData('jr-sea', ln([...J.path.slice(-1), ...sea.path.slice(0, Math.max(2, Math.round(sea.path.length * seaT)))]));
      if (seaT >= 1) { phase = 'done'; setPlaying(false); return; }
    }
    raf = requestAnimationFrame(frame);
  };
  btn.onclick = () => {
    if (playing) { setPlaying(false); cancelAnimationFrame(raf); return; }
    if (phase === 'done') reset();
    if (reduce) { // no animation: show the whole route at once
      km = total; si = stops.length; phase = 'done'; render(km);
      if (sea?.path?.length) setData('jr-sea', ln([...J.path.slice(-1), ...sea.path]));
      arrive(stops.at(-1)); setPlaying(false); return;
    }
    setPlaying(true); last = performance.now(); raf = requestAnimationFrame(frame);
  };
  $('#jr-reset').onclick = reset;
  box.querySelectorAll('#jr-stops-row .chip').forEach(b => b.onclick = () => {
    const s = stops[+b.dataset.i]; cancelAnimationFrame(raf); setPlaying(false); phase = 'river'; setData('jr-sea', EMPTY);
    km = s.km; si = +b.dataset.i + 1; wait = 0; M.easeTo({ center: render(km), duration: reduce ? 0 : 800 }); arrive(s);
  });
  reset();
  if (reduce) btn.textContent = 'Show the whole route';
}

// ---- Groundwater time-lapse ----------------------------------------------------------------
export function gwLapse(box, api, S) {
  M = api.map;
  const G = S.gw, [y0, y1] = G.years, years = Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i);
  const codes = Object.keys(G.wells);
  addSrc('gw-lapse', 'circle', {
    'circle-radius': 7, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.5, 'circle-opacity': 0.9,
    'circle-color': ['interpolate', ['linear'], ['get', 'd'], 0, '#2b6f9e', 5, '#9ecae1', 10, '#f6e8c3', 20, '#e08a3c', 40, '#b3402f'] });
  const at = y => { const i = y - y0; return { type: 'FeatureCollection', features: codes.filter(c => G.wells[c][i] != null).map(c => ({ type: 'Feature', properties: { d: G.wells[c][i], code: c }, geometry: { type: 'Point', coordinates: G.coords[c] } })) }; };

  box.innerHTML = `<p><span class="badge Observed">Observed</span> Pre-monsoon (April–June) depth to water, ${y0}–${y1}. Bigger numbers mean a deeper water table.</p>
    <div class="row"><button class="btn" id="gw-play">▶ Play ${y0}–${y1}</button></div>
    <p><b id="gw-year"></b></p>
    <input id="gw-slider" type="range" min="${y0}" max="${y1}" value="${y1}" style="width:100%" aria-label="Year">
    <div class="legend"><span>shallow</span><i></i><span>deep (m)</span></div>
    <div class="chartbox"><canvas id="gw-chart" aria-label="Basin median depth to water by year"></canvas></div>
    <p class="muted">Wells shown: the ${codes.length} with at least 3 pre-monsoon years. The median is plotted only for years with at least 10 wells reporting. Well coverage changes from year to year, so early and late medians use different wells.</p>`;
  const $ = s => box.querySelector(s);
  const chart = trackChart(new Chart($('#gw-chart'), {
    type: 'line',
    data: { labels: years, datasets: [
      { label: 'Median depth (m)', data: G.median, borderColor: '#b3402f', pointRadius: 2, spanGaps: false, borderWidth: 2 },
      { label: 'Selected year', data: years.map(() => null), showLine: false, pointRadius: 7, pointBackgroundColor: '#c47f17', pointBorderColor: '#fff' }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } },
      scales: { y: { reverse: true, title: { display: true, text: 'depth to water (m)' } }, x: { ticks: { maxTicksLimit: 9 } } } },
  }));
  const show = y => {
    const i = y - y0, n = codes.filter(c => G.wells[c][i] != null).length, m = G.median[i];
    setData('gw-lapse', at(y));
    $('#gw-year').textContent = `${y}: ${n} wells reporting${m == null ? ', too few for a median' : `, median depth ${fmt(m, 1)} m`}`;
    chart.data.datasets[1].data = years.map((_, k) => (k === i ? m : null)); chart.update('none');
    $('#gw-slider').value = y;
  };
  const slider = $('#gw-slider'), play = $('#gw-play');
  slider.oninput = () => { clearInterval(timer); timer = null; play.textContent = `▶ Play ${y0}–${y1}`; show(+slider.value); };
  play.onclick = () => {
    if (timer) { clearInterval(timer); timer = null; play.textContent = `▶ Play ${y0}–${y1}`; return; }
    if (reduce) return;
    let y = y0; play.textContent = '⏸ Pause';
    timer = setInterval(() => { show(y); if (++y > y1) { clearInterval(timer); timer = null; play.textContent = `▶ Replay`; } }, 500);
  };
  if (reduce) play.disabled = true;
  show(y1);
}
