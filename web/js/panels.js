// Side-panel content shared by the views: rain charts, the data-review table and feature details.
import { loadJSON, esc, fmt } from './data.js';

const charts = [];
export const trackChart = c => (charts.push(c), c);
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
