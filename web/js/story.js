// Water Journey: six chapters following rain -> terrain -> where rain goes -> rivers and
// reservoirs -> groundwater -> uses. Each chapter sets a map scene (layers + camera).
// Chapter 1 is fully data-driven from rain_summary.json. The other chapters switch their map
// layers on, and say clearly when the data behind them has not been built yet.
import { loadJSON, esc, fmt } from './data.js';
import { barChart, destroyCharts } from './panels.js';
import { droplet, gwLapse, stopJourney } from './journey.js';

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

let timer = null;
export function stopStory() { clearInterval(timer); timer = null; stopJourney(); destroyCharts(); }

export async function renderStory(el, api) {
  let i = api.state.chapter ?? 0;
  const [rain, sj] = await Promise.all([loadJSON('rain_summary.json'), loadJSON('story.json')]);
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
    const lapse = i === 4 && sj?.gw?.wells && Object.keys(sj.gw.wells).length;
    api.setScene(lapse ? ['basin'] : c.layers, c.camera);
    if (i === 0) rainChapter(el.querySelector('#ch-body'), rain);
    if (i === 3) {
      const body = el.querySelector('#ch-body');
      if (sj?.journey?.path?.length > 1) droplet(body, api, sj);
      else body.innerHTML = '<p class="muted">The droplet journey needs <code>story.json</code> (pipeline step 07, which reads the river network from step 02).</p>';
    }
    if (i === 4) {
      const body = el.querySelector('#ch-body');
      if (lapse) gwLapse(body, api, sj);
      else body.innerHTML = '<p class="muted">The 2000–2025 depth time-lapse needs <code>story.json</code> and the well series from pipeline steps 05 and 07.</p>';
    }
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
