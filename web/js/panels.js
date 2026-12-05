// Side-panel content shared by the views: rain charts, the data-review table and feature details.
import { loadJSON, esc, fmt } from './data.js';

const charts = [];
export const track = c => (charts.push(c), c);
export function destroyCharts() { while (charts.length) charts.pop().destroy(); }

export function barChart(canvas, labels, values, { label, color = '#2b6f9e', highlight = null, hiColor = '#c47f17', unit = 'mm' } = {}) {
  const c = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label, data: values, backgroundColor: labels.map(l => (l === highlight ? hiColor : color)) }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: x => `${fmt(x.raw)} ${unit}` } } }, scales: { x: { ticks: { maxTicksLimit: 9 } } } },
  });
  charts.push(c);
  return c;
}

export async function renderReview(el) {
  const d = await loadJSON('rain_summary.json');
  if (!d) { el.innerHTML = '<div class="notice">Rainfall summary not built yet. Run <code>python pipeline/09_rain_summary.py</code>.</div>'; return; }
  el.innerHTML = `<h2>Data Review</h2>
    <p>The ${d.stations.length} KWRIS rain gauges, ranked by how much checking they need. <span class="badge Observed">Observed</span></p>
    <p class="muted">${esc(d.note)}</p>
    <div style="max-height:46vh;overflow:auto"><table><thead><tr><th>Gauge</th><th>Complete</th><th>Normal mm</th><th>Flags</th></tr></thead><tbody>
    ${d.stations.map(s => `<tr class="click" data-code="${esc(s.code)}"><td>${esc(s.name)}</td><td>${fmt(s.completeness_pct, 1)}%</td><td>${fmt(s.normal_mm)}</td><td>${s.flags.P1_duplicates + s.flags.P2_negative + s.flags.P3_over_ceiling}</td></tr>`).join('')}
    </tbody></table></div><div id="gauge-detail"></div>`;
  el.querySelectorAll('tr.click').forEach(tr => tr.onclick = () => showGauge(d, tr.dataset.code, el.querySelector('#gauge-detail')));
}

function showGauge(d, code, box) {
  const s = d.stations.find(x => x.code === code);
  const a = d.annual_mm[code];
  box.innerHTML = `<h3>${esc(s.name)} <small class="muted">${esc(s.code)}</small></h3>
    <p class="muted">Record ${esc(s.first_day)} to ${esc(s.last_day)} · wettest day ${s.wettest_day ? `${fmt(s.wettest_day.mm, 1)} mm on ${esc(s.wettest_day.d)}` : '–'}</p>
    <p class="muted">Flags: duplicates ${s.flags.P1_duplicates}, negative ${s.flags.P2_negative}, over ceiling ${s.flags.P3_over_ceiling}</p>
    <b>Annual rainfall (mm)</b><div class="chartbox"><canvas id="c-annual"></canvas></div>
    <b>Monthly normal (mm)</b><div class="chartbox"><canvas id="c-month"></canvas></div>`;
  destroyCharts();
  barChart(box.querySelector('#c-annual'), d.years, d.years.map(y => a[y] ?? null), { label: 'mm' });
  barChart(box.querySelector('#c-month'), ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'], s.monthly_mm, { label: 'mm', color: '#3a7d44' });
}

export function featureCard(layer, props) {
  const rows = Object.entries(props).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  return `<h2>${esc(props.name || props.Name || layer.name)}</h2>
    <p><span class="badge ${layer.prov}">${layer.prov}</span> <span class="muted">${esc(layer.name)}</span></p>
    <table><tbody>${rows}</tbody></table>`;
}

// ---- Explorer: river reach and watershed panels ----------------------------------------------
const stat = (v, label) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;

function statsBlock(s) {
  if (!s) return '<p class="muted">Per-watershed statistics (<code>zonal.json</code>) are not built yet, so only the network figures are shown.</p>';
  return `<div class="kpis">${[
    stat(fmt(s.area_km2), 'km² weighted area'), stat(s.rain_normal_mm == null ? '–' : `${fmt(s.rain_normal_mm)} mm`, 'rainfall normal (CHIRPS)'),
    stat(s.elev_mean_m == null ? '–' : `${fmt(s.elev_mean_m)} m`, 'mean elevation'), stat(fmt(s.population), 'people (WorldPop)'),
    stat(s.cropland_pct == null ? '–' : `${fmt(s.cropland_pct)}%`, 'cropland'), stat(s.watersheds.length, 'watersheds above 5% weight'),
  ].join('')}</div>`;
}

export function reachCard(p, trace, stats) {
  return `<h2>${esc(p.name || `River reach ${p.id}`)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="muted">HydroRIVERS reach ${esc(p.id)} · Strahler order ${esc(p.ord)}</span></p>
    <p><span class="swatch up"></span>Upstream network (${trace.up} reaches) <span class="swatch down"></span>Path to the Krishna (${trace.down} reaches, ${fmt(p.to_mouth_km, 1)} km)</p>
    <div class="kpis">${stat(`${fmt(p.up_km2)} km²`, 'exact upstream area')}${stat(p.q_mod == null ? '–' : `${fmt(p.q_mod, 1)} m³/s`, 'modelled long-term mean flow')}</div>
    <p class="muted">Flow is a global-model estimate (<span class="badge Modelled">Modelled</span>), not a measurement.</p>
    <h3>Upstream area statistics</h3>${statsBlock(stats)}
    <p class="muted">Each watershed counts in proportion to how much of it drains to this reach (README §5.2).</p>`;
}

export function watershedCard(p, z, upIds, upStats, includeUp) {
  const lc = z?.lc ? Object.entries(z.lc).sort((a, b) => b[1] - a[1]).slice(0, 4) : [];
  return `<h2>Watershed ${esc(p.id)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="muted">HydroBASINS level 10 · Pfafstetter ${esc(p.pfaf)}</span></p>
    <label class="lrow"><input type="checkbox" id="incl-up" ${includeUp ? 'checked' : ''}> Include everything upstream (${upIds.length - 1} more)</label>
    <div class="kpis">${stat(`${fmt(p.area_km2)} km²`, 'this watershed')}${includeUp ? stat(`${fmt(upStats.area_km2)} km²`, 'selected area') : stat(z?.rain?.normal == null ? '–' : `${fmt(z.rain.normal)} mm`, 'rainfall normal')}</div>
    ${includeUp ? statsBlock(upStats) : z ? `<p class="muted">Elevation ${z.elev ? `${fmt(z.elev.min)}–${fmt(z.elev.max)} m` : '–'} · slope ${fmt(z.slope, 1)}° · ${lc.length ? lc.map(([k, v]) => `${esc(k)}: ${fmt(v * 100)}%`).join(', ') : ''}</p>` : '<p class="muted">No zonal statistics built yet.</p>'}`;
}
