// Side-panel content shared by views: rainfall & grievance review, feature cards, reach/watershed cards.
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
  const [rain, gr, wardsFC] = await Promise.all([
    loadJSON('rain_summary.json'),
    loadJSON('grievances_summary.json'),
    loadJSON('wards.geojson'),
  ]);
  if (!rain && !gr) {
    el.innerHTML = '<div class="notice">Summary files not built yet. Run <code>python pipeline/build_vrishabhavati.py</code>.</div>';
    return;
  }
  const rows = rain?.rows || [];
  const elNino = rows.filter(r => r.el_nino === 'Y' && r.total != null);
  const laNina = rows.filter(r => r.la_nina === 'Y' && r.total != null);
  const neutral = rows.filter(r => r.el_nino !== 'Y' && r.la_nina !== 'Y' && r.total != null);
  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b.total, 0) / arr.length : null);

  // Join ward area for per-km2 density ranking
  const normW = s => String(s || '').toLowerCase().replace(/^\d+\s*-\s*/, '').replace(/\bward\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const wardArea = new Map((wardsFC?.features || []).map(f => [normW(f.properties.name), f.properties.area_km2]));
  const rankedWards = (gr?.vrish_wards || []).map((w, idx) => {
    const a = wardArea.get(normW(w.ward));
    return { ...w, rank: idx + 1, area_km2: a, per_km2: a ? w.water_drain / a : null };
  });

  el.innerHTML = `<h2>Rain &amp; Grievances Analysis</h2>
    ${rain ? `<h3>El Niño / La Niña vs Neutral (1901–2025) <span class="badge Observed">Observed</span></h3>
      <div class="kpis">
        <div class="kpi"><b>${fmt(avg(elNino))} mm</b><span>El Niño mean (${elNino.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(avg(laNina))} mm</b><span>La Niña mean (${laNina.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(avg(neutral))} mm</b><span>Neutral mean (${neutral.length} yrs)</span></div>
        <div class="kpi"><b>${fmt(rain.lpa_mm)} mm</b><span>1991–2020 LPA</span></div>
      </div>
      <div class="chartbox"><canvas id="c-enso"></canvas></div>` : ''}
    ${gr ? `<h3>Monthly Rain Normal vs 2025 Water/Drain Complaints <span class="badge Derived">Comparison</span></h3>
      <p class="muted">Jan–Jun 2025 BBMP complaints (${fmt(gr.total_complaints)} total; ${fmt(gr.water_drain_complaints)} water/drain/lake) plotted against 1991–2020 monthly rainfall normal.</p>
      <div class="chartbox"><canvas id="c-gmonth"></canvas></div>
      <h3>Top water &amp; drain complaint types</h3>
      <table><thead><tr><th>Category / Sub-category</th><th>Count</th></tr></thead><tbody>
        ${gr.top_water_subcategories.map(r => `<tr><td>${esc(r.category)} · <small class="muted">${esc(r.sub_category)}</small></td><td>${fmt(r.count)}</td></tr>`).join('')}
      </tbody></table>
      <h3>Vrishabhavati Ward Ranking (${rankedWards.length} drain-matched wards)</h3>
      <p class="muted">Ranked by water/drain complaints; export any ward as a shareable PNG card.</p>
      <div style="max-height:36vh;overflow:auto"><table><thead><tr><th>#</th><th>Ward</th><th>Water/Drain</th><th>/km²</th><th>Closed</th><th>Card</th></tr></thead><tbody>
        ${rankedWards.map(w => `<tr><td>${w.rank}</td><td>${esc(w.ward)}</td><td>${fmt(w.water_drain)}</td><td>${w.per_km2 != null ? fmt(w.per_km2, 1) : '–'}</td><td>${fmt(w.closed_pct, 1)}%</td><td><button class="btn ghost ward-png" data-ward="${esc(w.ward)}" data-wd="${w.water_drain}" data-tot="${w.total}" data-cl="${w.closed_pct}" style="padding:2px 7px;font-size:11px">PNG</button></td></tr>`).join('')}
      </tbody></table></div>` : ''}`;

  el.querySelectorAll('.ward-png').forEach(btn => {
    btn.onclick = () => downloadWardCard({
      ward: btn.dataset.ward,
      water_drain: +btn.dataset.wd,
      total: +btn.dataset.tot,
      closed_pct: +btn.dataset.cl,
    });
  });

  destroyCharts();
  if (rain) {
    barChart(el.querySelector('#c-enso'), ['El Niño', 'Neutral', 'La Niña', '1991–2020 LPA'], [avg(elNino), avg(neutral), avg(laNina), rain.lpa_mm], { label: 'mm/yr', color: '#2b6f9e' });
  }
  if (gr && rain) {
    const rainJanJun = rain.monthly_normal_mm.slice(0, gr.months.length);
    const c = new Chart(el.querySelector('#c-gmonth'), {
      data: {
        labels: gr.months,
        datasets: [
          { type: 'bar', label: 'Water/drain complaints', data: gr.monthly_water, backgroundColor: '#b3402f', yAxisID: 'y' },
          { type: 'line', label: 'Monthly rain normal (mm)', data: rainJanJun, borderColor: '#2b6f9e', backgroundColor: '#2b6f9e', tension: 0.25, yAxisID: 'y1' },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: false,
        scales: {
          y: { position: 'left', title: { display: true, text: 'complaints' } },
          y1: { position: 'right', grid: { drawOnChartArea: false }, title: { display: true, text: 'rain normal (mm)' } },
        },
      },
    });
    charts.push(c);
  }
}

export function downloadWardCard({ ward, water_drain, total, closed_pct, corporation = 'BBMP / GBA' }) {
  const cv = document.createElement('canvas');
  cv.width = 760;
  cv.height = 400;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#f3ead8';
  ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#fffaf0';
  ctx.fillRect(24, 24, cv.width - 48, cv.height - 48);
  ctx.strokeStyle = '#c47f17';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 24, cv.width - 48, cv.height - 48);

  ctx.fillStyle = '#3b2a1a';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(`Vrishabhavati Ward Card · ${ward}`, 48, 78);
  ctx.fillStyle = '#7a6a58';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${corporation} · BBMP Grievances (Jan–Jun 2025)`, 48, 108);

  const cards = [
    ['Water & Drain Complaints', String(water_drain)],
    ['Total Civic Complaints', String(total)],
    ['Closure Rate', `${closed_pct ?? '–'}%`],
  ];
  cards.forEach(([lbl, val], idx) => {
    const x = 48 + idx * 224;
    ctx.fillStyle = '#f3ead8';
    ctx.fillRect(x, 140, 206, 120);
    ctx.fillStyle = '#2b6f9e';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(val, x + 16, 200);
    ctx.fillStyle = '#3b2a1a';
    ctx.font = '14px sans-serif';
    ctx.fillText(lbl, x + 16, 234);
  });

  ctx.fillStyle = '#7a6a58';
  ctx.font = '14px sans-serif';
  ctx.fillText('Generated client-side by JalaDrishti · Vrishabhavati AQUA CASCADE (Observed BBMP records)', 48, 336);
  const a = document.createElement('a');
  a.download = `ward-${String(ward).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
  a.href = cv.toDataURL('image/png');
  a.click();
}

export function featureCard(layer, props) {
  const badge = layer.provLabel || layer.prov;
  const rows = Object.entries(props).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  const wardBtn = layer.id === 'wards' && props.total_complaints != null
    ? `<p><button class="btn ghost" id="feat-ward-png">Download Ward Card (PNG)</button></p>` : '';
  const wardSummary = layer.id === 'wards' && props.local_risk_index != null
    ? `<div class="notice" style="padding:6px 10px"><b>Local waterlogging risk:</b> ${esc(props.local_risk_index)}/100 · Slope ${esc(props.slope_deg)}° · Built-up ${esc(props.built_up_pct)}%</div>` : '';
  return `<h2>${esc(props.name || props.Name || layer.name)}</h2>
    <p><span class="badge ${layer.prov}">${esc(badge)}</span> <span class="muted">${esc(layer.name)}</span></p>
    ${wardSummary}${wardBtn}
    <table><tbody>${rows}</tbody></table>`;
}

// ---- Explorer: river reach and watershed panels ----------------------------------------------
const stat = (v, label) => `<div class="kpi"><b>${v}</b><span>${label}</span></div>`;

function statsBlock(s, lcObj, z) {
  if (!s) return '<p class="muted">Per-watershed statistics (<code>zonal.json</code>) are not built yet.</p>';
  const built = lcObj?.['Built-up'] != null ? `${fmt(lcObj['Built-up'] * 100, 1)}%` : '–';
  return `<div class="kpis">${[
    stat(fmt(s.area_km2, 1), 'km² weighted area'),
    stat(s.rain_normal_mm == null ? '–' : `${fmt(s.rain_normal_mm)} mm`, 'rainfall normal (LPA)'),
    stat(s.elev_mean_m == null ? '–' : `${fmt(s.elev_mean_m, 1)} m`, 'mean elev (Copernicus 30 m)'),
    stat(fmt(s.population), 'people (WorldPop)'),
    stat(built, 'built-up (WorldCover)'),
    stat(z?.slope == null ? (s.cropland_pct == null ? '–' : `${fmt(s.cropland_pct, 1)}%`) : `${fmt(z.slope, 1)}°`, z?.slope == null ? 'cropland' : 'mean slope (Copernicus 30 m)'),
  ].join('')}</div>`;
}

export function reachCard(p, trace, stats, zonal) {
  const z = zonal?.watersheds?.[String(p.ws)];
  return `<h2>${esc(p.name || `River reach ${p.id}`)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="muted">HydroRIVERS reach ${esc(p.id)} · Strahler order ${esc(p.ord)}</span></p>
    <p><span class="swatch up"></span>Upstream network (${trace.up} reaches) <span class="swatch down"></span>Downstream path (${trace.down} reaches, ${fmt(p.to_mouth_km, 1)} km to valley outlet)</p>
    <div class="kpis">${stat(`${fmt(p.up_km2, 1)} km²`, 'exact upstream area')}${stat(p.q_mod == null ? '–' : `${fmt(p.q_mod, 2)} m³/s`, 'modelled long-term mean flow')}</div>
    <p class="muted">Flow is a global-model estimate (<span class="badge Modelled">Modelled</span>), not a gauge measurement.</p>
    <h3>Upstream area statistics</h3>${statsBlock(stats, z?.lc, z)}`;
}

// ---- AQUA CASCADE: SCS-CN Runoff Physics & Prioritisation Simulator ----------------------------
export function scsRunoffMm(rainMm, cn) {
  if (rainMm <= 0 || !cn || cn <= 0) return 0;
  const s = (25400 / cn) - 254;
  const ia = 0.2 * s;
  return rainMm <= ia ? 0 : ((rainMm - ia) ** 2) / (rainMm + 0.8 * s);
}

export function buildCascadeGraph(casc) {
  const byId = new Map(casc.nodes.map(n => [n.id, n]));
  const kids = new Map(casc.nodes.map(n => [n.id, []]));
  for (const n of casc.nodes) if (n.next && kids.has(n.next)) kids.get(n.next).push(n.id);
  const indeg = new Map(casc.nodes.map(n => [n.id, kids.get(n.id).length]));
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const topoOrder = [];
  for (let i = 0; i < queue.length; i++) {
    const u = queue[i];
    topoOrder.push(u);
    const nxt = byId.get(u)?.next;
    if (nxt && indeg.has(nxt)) {
      const rem = indeg.get(nxt) - 1;
      indeg.set(nxt, rem);
      if (rem === 0) queue.push(nxt);
    }
  }
  return { byId, kids, topoOrder };
}

export function simulateCascade(casc, graph, { rainMm, blockId = null, depthM = 1.0, restoredIds = new Set(), clearedIds = new Set(), desiltedIds = new Set() }) {
  const { byId, kids, topoOrder } = graph;
  const downHops = new Map();
  if (blockId && byId.has(blockId)) {
    let cur = byId.get(blockId).next, hop = 1;
    while (cur && byId.has(cur) && !downHops.has(cur)) {
      downHops.set(cur, hop++);
      cur = byId.get(cur).next;
    }
  }

  const routedM3 = new Map();
  const localM3 = new Map();
  const runoffMm = new Map();
  const storedM3 = new Map();
  const scores = new Map();

  for (const nid of topoOrder) {
    const n = byId.get(nid);
    const qMm = scsRunoffMm(rainMm, n.cn);
    const locM3 = qMm * (n.catch_km2 || 0) * 1000;
    const upM3 = (kids.get(nid) || []).reduce((acc, k) => acc + (routedM3.get(k) || 0), 0);

    const exRetFrac = Math.min(0.20, 0.02 * (n.existing_lakes || 0));
    const restoreCapM3 = restoredIds.has(nid) ? (n.lost_lake_ha || 0) * 10000 * depthM : 0;
    const grossM3 = locM3 + upM3;
    const retM3 = Math.min(grossM3 * 0.85, grossM3 * exRetFrac + restoreCapM3);
    const netM3 = Math.max(0, grossM3 - retM3);

    const effBottlenecks = clearedIds.has(nid) ? 0 : (n.bottlenecks || 0);
    const desiltFactor = desiltedIds.has(nid) ? 0.65 : 1.0;

    // Secondary 0-99 prioritisation index derived from routed SCS-CN runoff volume (primary) + slope & obstructions
    const q24M3s = netM3 / 86400;
    const volStress = 26.0 * Math.log1p(q24M3s / 4.0) * desiltFactor;
    const flatBonus = 5.0 / (1.0 + (n.slope_mpkm ?? 5.0) / 5.0);
    const bEff = effBottlenecks + 0.2 * Math.max(0, (n.audit_points || 0) - (n.bottlenecks || 0));
    const localStress = (
      11.0 * Math.log1p(bEff / 3.0)
      + 8.0 * Math.log1p(((n.flood_spots || 0) + 0.3 * (n.vulnerable_spots || 0)) / 3.0)
      + 5.0 * Math.log1p((n.typology_segments || 0) / 40.0)
    ) * Math.min(1.5, rainMm / 100);
    const blockSurge = nid === blockId ? 30.0 : downHops.has(nid) ? 18.0 * (0.72 ** (downHops.get(nid) - 1)) : 0.0;

    const raw = volStress + flatBonus + localStress + blockSurge;
    const score = Math.min(99, Math.round(100.0 * (1.0 - Math.exp(-raw / 55.0))));

    runoffMm.set(nid, qMm);
    localM3.set(nid, locM3);
    routedM3.set(nid, netM3);
    storedM3.set(nid, retM3);
    scores.set(nid, score);
  }
  return { runoffMm, localM3, routedM3, storedM3, scores };
}

function downstreamSet(byId, startId) {
  const s = new Set();
  let cur = startId;
  while (cur && byId.has(cur) && !s.has(cur)) {
    s.add(cur);
    cur = byId.get(cur).next;
  }
  return s;
}

function buildCandidates(casc) {
  const out = [];
  for (const n of casc.nodes) {
    if ((n.lost_lake_ha || 0) > 0) {
      const topName = n.lost_lake_top?.[0]?.name;
      out.push({
        key: `restore:${n.id}`, kind: 'restore', nodeId: n.id,
        label: `Restore lost lakes (${fmt(n.lost_lake_ha, 1)} ha${topName ? ` · e.g. ${topName}` : ''})`,
      });
    }
    if ((n.bottlenecks || 0) > 0) {
      out.push({
        key: `clear:${n.id}`, kind: 'clear', nodeId: n.id,
        label: `Clear ${n.bottlenecks} bottleneck(s) · Reach ${n.id}`,
      });
    }
    if (n.has_audit_data || (n.drains || 0) > 0) {
      out.push({
        key: `desilt:${n.id}`, kind: 'desilt', nodeId: n.id,
        label: `De-silt channel · Reach ${n.id}`,
      });
    }
  }
  return out;
}

const SUBVALLEY_STATIONS = [
  { id: 'peenya', name: 'Peenya (Upper VV_1)', lat: 13.028, lon: 77.519, reachId: 41350008 },
  { id: 'rajajinagar', name: 'Rajajinagar', lat: 12.960, lon: 77.544, reachId: 41350008 },
  { id: 'nayandahalli', name: 'Nayandahalli', lat: 12.935, lon: 77.527, reachId: 41350007 },
  { id: 'kengeri', name: 'Kengeri (Lower VV_2)', lat: 12.902, lon: 77.481, reachId: 41350665 },
];
const FORECAST_CACHE_KEY = 'aqua_subvalley_forecast_v2';

function istDateStr(isoUtc) {
  const d = new Date(isoUtc);
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return ist.toISOString().slice(0, 10);
}

async function fetchMetNoStation(st) {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${st.lat}&lon=${st.lon}`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`MET Norway HTTP ${resp.status}`);
  const json = await resp.json();
  const ts = json?.properties?.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error('Empty MET Norway timeseries');

  const byDay = new Map();
  let peakHrMm = 0;
  let peakHrTime = null;
  for (const row of ts) {
    const day = istDateStr(row.time);
    const h1 = row.data?.next_1_hours?.details?.precipitation_amount;
    const h6 = row.data?.next_6_hours?.details?.precipitation_amount;
    if (typeof h1 === 'number') {
      if (h1 > peakHrMm) { peakHrMm = h1; peakHrTime = row.time; }
      byDay.set(day, (byDay.get(day) || 0) + h1);
    } else if (typeof h6 === 'number') {
      // Only add 6h blocks on 6h boundaries beyond hourly range
      const hr = new Date(row.time).getUTCHours();
      if (hr % 6 === 0) byDay.set(day, (byDay.get(day) || 0) + h6);
    }
  }
  const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 7);
  return {
    id: st.id, name: st.name, reachId: st.reachId,
    peakHrMm: Math.round(peakHrMm * 10) / 10,
    peakHrTime,
    tomorrowMm: Math.round((days[1]?.[1] ?? days[0]?.[1] ?? 0) * 10) / 10,
    dailyTime: days.map(d => d[0]),
    dailySum: days.map(d => Math.round(d[1] * 10) / 10),
  };
}

async function fetchOpenMeteoFallback() {
  const lats = SUBVALLEY_STATIONS.map(s => s.lat).join(',');
  const lons = SUBVALLEY_STATIONS.map(s => s.lon).join(',');
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lats}&longitude=${lons}&hourly=precipitation&daily=precipitation_sum&timezone=Asia%2FKolkata&forecast_days=7`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Open-Meteo HTTP ${resp.status}`);
  const json = await resp.json();
  const list = Array.isArray(json) ? json : [json];
  return SUBVALLEY_STATIONS.map((st, idx) => {
    const item = list[idx] || list[0];
    const hrs = item?.hourly?.precipitation || [];
    const peakHrMm = hrs.length ? Math.max(...hrs.filter(v => typeof v === 'number')) : 0;
    const dailyTime = item?.daily?.time || [];
    const dailySum = item?.daily?.precipitation_sum || [];
    return {
      id: st.id, name: st.name, reachId: st.reachId,
      peakHrMm: Math.round(peakHrMm * 10) / 10,
      peakHrTime: null,
      tomorrowMm: Math.round(Number(dailySum[1] ?? dailySum[0] ?? 0) * 10) / 10,
      dailyTime,
      dailySum: dailySum.map(v => Math.round(Number(v || 0) * 10) / 10),
    };
  });
}

async function fetchForecast() {
  try {
    const cached = JSON.parse(localStorage.getItem(FORECAST_CACHE_KEY) || 'null');
    if (cached && (Date.now() - cached.fetchedAt) < 30 * 60 * 1000 && Array.isArray(cached.stations) && cached.stations.length) {
      return { ...cached, fromCache: true };
    }
  } catch { /* ignore storage errors */ }

  let stations, provider;
  try {
    stations = await Promise.all(SUBVALLEY_STATIONS.map(fetchMetNoStation));
    provider = 'MET Norway (api.met.no)';
  } catch (metErr) {
    try {
      stations = await fetchOpenMeteoFallback();
      provider = 'Open-Meteo (api.open-meteo.com)';
    } catch (omErr) {
      throw new Error(`${metErr.message}; ${omErr.message}`);
    }
  }
  const ref = stations[2] || stations[0];
  const payload = {
    provider,
    stations,
    daily: { time: ref.dailyTime, precipitation_sum: ref.dailySum },
    maxTomorrowMm: Math.max(...stations.map(s => s.tomorrowMm)),
    maxPeakHrMm: Math.max(...stations.map(s => s.peakHrMm)),
    fetchedAt: Date.now(),
    fromCache: false,
  };
  try { localStorage.setItem(FORECAST_CACHE_KEY, JSON.stringify(payload)); } catch { /* ignore */ }
  return payload;
}

export async function renderCascade(el, map) {
  const [casc, rivers] = await Promise.all([loadJSON('cascade.json'), loadJSON('rivers.geojson')]);
  if (!casc?.nodes?.length || !rivers?.features?.length) {
    el.innerHTML = '<div class="notice">Cascade graph not built yet. Run <code>python pipeline/build_vrishabhavati.py</code>.</div>';
    return;
  }
  const graph = buildCascadeGraph(casc);
  const sorted = [...casc.nodes].sort((a, b) => a.up_km2 - b.up_km2);
  const ls = casc.lake_storage;
  const lostHa = ls?.lost?.area_inside_basin_ha ?? 0;
  const lostBufHa = ls?.lost?.area_with_buffer_union_ha ?? 0;
  const candidates = buildCandidates(casc);
  const activeFixes = new Set();
  const riverFeatById = new Map(rivers.features.map(f => [f.properties.id, f]));
  let forecastRainMm = null;
  let forecastMeta = null;

  el.innerHTML = `<h2>AQUA CASCADE Simulator</h2>
    <p class="muted"><span class="badge Derived">SCS-CN Physics</span> <b>How to read this:</b> Pick a storm depth (or fetch tomorrow's forecast) and optionally block a reach to inspect two split outputs: <b>(1) Conveyance / routed downstream volume</b> (<code>ML</code>, 24-hour <code>m³/s</code> equivalent, and downstream conveyance priority) and <b>(2) Local waterlogging risk</b> (area-normalised local drivers, no upstream flow). Colours show priority from Low (green) to Critical (dark red); use the Top 10 table below to test single fixes.</p>
    <div class="notice" style="padding:7px 10px">
      <b id="c-lake-kpi">Lost lakes could have held about – billion litres.</b>
      <div class="muted" id="c-lake-sub"></div>
      <label class="lrow" style="margin-top:4px">Assumed depth (<b>assumption</b>): <b id="c-depth-val">1.0</b> m
        <input id="c-depth" type="range" min="0.5" max="2.0" step="0.1" value="1.0" aria-label="Assumed lake depth">
      </label>
    </div>
    <div class="row" style="align-items:center;flex-wrap:wrap">
      <button id="c-forecast-btn" class="btn">Use tomorrow's forecast</button>
      <button id="c-manual-btn" class="btn ghost" hidden>Back to slider</button>
    </div>
    <div id="c-forecast-box"></div>
    <details id="c-sensors-details" style="margin:6px 0"><summary>Chokepoint sensors &amp; sub-valley hourly triggers (Solution 3)</summary>
      <div><p class="muted" style="margin:0 0 6px">Demonstrates <b>Solution 3</b>: combining 4 sub-valley hourly forecast stations with simulated drain-level alerts (live ultrasonic IoT sensors require field deployment). Click an alert to simulate a >80% drain-capacity choke at that bridge:</p>
      <div class="row" style="flex-wrap:wrap;gap:6px;margin:4px 0" id="c-sensors">
        <button type="button" class="btn ghost sensor-btn" data-reach="41350008" style="padding:4px 8px;font-size:12px">Rajajinagar drain >80%</button>
        <button type="button" class="btn ghost sensor-btn" data-reach="41350007" style="padding:4px 8px;font-size:12px">Nayandahalli drain >80%</button>
        <button type="button" class="btn ghost sensor-btn" data-reach="41350665" style="padding:4px 8px;font-size:12px">Kengeri drain >80%</button>
        <button type="button" class="btn ghost sensor-btn" data-reach="" style="padding:4px 8px;font-size:12px">Clear alert</button>
      </div></div>
    </details>
    <p><b>Rainfall scenario: <span id="c-rain-val">90</span> mm/day</b></p>
    <input id="c-rain" type="range" min="40" max="200" step="10" value="90" style="width:100%" aria-label="Rainfall intensity">
    <p><b>Simulate channel blockage at:</b></p>
    <select id="c-block" style="width:100%;padding:6px;border-radius:6px;border:1px solid var(--line);font:inherit">
      <option value="">None (open channel)</option>
      ${sorted.map(n => `<option value="${n.id}">${esc(n.name)} (${n.id} · ${fmt(n.up_km2, 1)} km² · CN ${n.cn}${n.cn_assumed ? '*' : ''})</option>`).join('')}
    </select>
    <div id="c-out"></div>
    <details style="margin-top:10px"><summary>How this is computed (interventions &amp; SCS-CN)</summary>
      <div><p class="muted"><b>SCS-CN assumptions:</b> Hydrologic Soil Group C, Antecedent Moisture Condition II; reaches outside <code>tif1.tif</code> use assumed CN = ${casc.assumptions?.outside_wc_cn ?? 82} (*).</p>
      <ul class="muted" style="padding-left:18px;margin:4px 0">
        <li><b>Restore lost lake (assumption):</b> adds storage = <code>lost_lake_ha × 10,000 × depth_m</code> m³ at the reach (capped at 85% of reach inflow), cutting routed volume downstream.</li>
        <li><b>Clear bottleneck (assumption):</b> sets audited high-severity bottlenecks on the reach to 0, removing local obstruction stress.</li>
        <li><b>De-silt reach (assumption):</b> applies a 0.65 multiplier (35% reduction) to the reach's volume-stage conveyance stress.</li>
        <li><b>Local waterlogging risk (split metric):</b> 0–99 score per reach/ward built solely from area-normalised local drivers (slope, built-up %, bottleneck density, lost-lake fraction, drain-typology density, flood/vulnerable point density) with zero upstream runoff accumulation.</li>
      </ul>
      <table><thead><tr><th>WorldCover class</th><th>CN</th><th>Hydrologic rationale</th></tr></thead><tbody>
        ${(casc.cn_table || []).map(r => `<tr><td>${esc(r.class)}</td><td><b>${r.cn}</b></td><td><small class="muted">${esc(r.rationale)}</small></td></tr>`).join('')}
      </tbody></table></div>
    </details>`;

  const tierInfo = s => (
    s >= 75 ? { label: 'Critical', cls: 'crit', col: '#8b0000' }
      : s >= 50 ? { label: 'High', cls: 'high', col: '#d7301f' }
        : s >= 30 ? { label: 'Moderate', cls: 'mod', col: '#c47f17' }
          : { label: 'Low', cls: 'low', col: '#3a7d44' }
  );

  const zoomToReach = nid => {
    const rf = riverFeatById.get(nid);
    if (!rf) return;
    const cs = rf.geometry.coordinates;
    const mid = cs[Math.floor(cs.length / 2)];
    map.flyTo({ center: mid, zoom: 13 });
  };

  const run = () => {
    const sliderRain = +el.querySelector('#c-rain').value;
    const rain = forecastRainMm != null ? forecastRainMm : sliderRain;
    const depth = +el.querySelector('#c-depth').value;
    const blockId = +el.querySelector('#c-block').value || null;
    el.querySelector('#c-rain-val').textContent = forecastRainMm != null ? `${fmt(rain, 1)} (forecast)` : rain;
    el.querySelector('#c-depth-val').textContent = depth.toFixed(1);

    const blIn = (lostHa * 10000 * depth * 1000) / 1e9;
    const blBuf = (lostBufHa * 10000 * depth * 1000) / 1e9;
    el.querySelector('#c-lake-kpi').textContent = `Lost lakes could have held about ${blIn.toFixed(2)} billion litres.`;
    el.querySelector('#c-lake-sub').textContent = `${fmt(lostHa, 1)} ha inside valley × ${depth.toFixed(1)} m (${blBuf.toFixed(2)}B L w/ 1.3 km buffer, deduplicated).`;

    const refBaseline = simulateCascade(casc, graph, { rainMm: 90, blockId: null, depthM: depth });
    const baseSim = simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth });

    // Build active intervention sets
    const restoredIds = new Set(), clearedIds = new Set(), desiltedIds = new Set();
    for (const k of activeFixes) {
      const [kind, idStr] = k.split(':');
      const id = +idStr;
      if (kind === 'restore') restoredIds.add(id);
      if (kind === 'clear') clearedIds.add(id);
      if (kind === 'desilt') desiltedIds.add(id);
    }
    const sim = activeFixes.size
      ? simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth, restoredIds, clearedIds, desiltedIds })
      : baseSim;

    // Rank Top 10 single interventions by downstream risk reduction against baseline
    const ranked = candidates.map(c => {
      const rSet = c.kind === 'restore' ? new Set([c.nodeId]) : new Set();
      const cSet = c.kind === 'clear' ? new Set([c.nodeId]) : new Set();
      const dSet = c.kind === 'desilt' ? new Set([c.nodeId]) : new Set();
      const one = simulateCascade(casc, graph, { rainMm: rain, blockId, depthM: depth, restoredIds: rSet, clearedIds: cSet, desiltedIds: dSet });
      const ds = downstreamSet(graph.byId, c.nodeId);
      let riskDrop = 0;
      for (const id of ds) riskDrop += Math.max(0, (baseSim.scores.get(id) || 0) - (one.scores.get(id) || 0));
      const baseOutlet = [...baseSim.routedM3.values()].reduce((a, b) => Math.max(a, b), 0);
      const oneOutlet = [...one.routedM3.values()].reduce((a, b) => Math.max(a, b), 0);
      const storedML = Math.max(0, (one.storedM3.get(c.nodeId) || 0) - (baseSim.storedM3.get(c.nodeId) || 0)) / 1000;
      const conveyedDropML = Math.max(0, (baseOutlet - oneOutlet) / 1000);
      return { ...c, riskDrop, storedML, conveyedDropML, dsCount: ds.size };
    }).filter(x => x.riskDrop > 0 || x.storedML > 0).sort((a, b) => b.riskDrop - a.riskDrop || b.storedML - a.storedML).slice(0, 10);

    const colored = {
      type: 'FeatureCollection',
      features: rivers.features.map(f => {
        const s = sim.scores.get(f.properties.id) ?? 0;
        const t = tierInfo(s);
        return { ...f, properties: { ...f.properties, risk_score: s, risk_level: t.label, risk_color: t.col } };
      }),
    };
    if (map.getSource('cascade-net')) {
      map.getSource('cascade-net').setData(colored);
    }

    // Highlight blocked reach (hop 0) and downstream propagation hop-by-hop
    if (map.getSource('cascade-hops')) {
      const hopFeats = [];
      if (blockId && graph.byId.has(blockId)) {
        let cur = blockId, hop = 0;
        const seenH = new Set();
        while (cur && graph.byId.has(cur) && !seenH.has(cur)) {
          seenH.add(cur);
          const rf = riverFeatById.get(cur);
          if (rf) {
            hopFeats.push({
              ...rf,
              properties: { ...rf.properties, hop, hop_label: hop === 0 ? 'BLOCKED' : `Hop +${hop}` },
            });
          }
          cur = graph.byId.get(cur).next;
          hop++;
        }
      }
      map.getSource('cascade-hops').setData({ type: 'FeatureCollection', features: hopFeats });
    }

    const totalLocalML = [...sim.localM3.values()].reduce((a, b) => a + b, 0) / 1000;
    const outletNode = casc.nodes.find(n => n.next === 0) || casc.nodes.reduce((a, b) => (sim.routedM3.get(b.id) > sim.routedM3.get(a.id) ? b : a));
    const refOutletML = (refBaseline.routedM3.get(outletNode.id) || 0) / 1000;
    const refHighCnt = casc.nodes.filter(n => refBaseline.scores.get(n.id) >= 50).length;
    const refRiskSum = [...refBaseline.scores.values()].reduce((a, b) => a + b, 0);
    const baseOutletML = (baseSim.routedM3.get(outletNode.id) || 0) / 1000;
    const outletML = (sim.routedM3.get(outletNode.id) || 0) / 1000;
    const outletM3s = (sim.routedM3.get(outletNode.id) || 0) / 86400;
    const baseRiskSum = [...baseSim.scores.values()].reduce((a, b) => a + b, 0);
    const afterRiskSum = [...sim.scores.values()].reduce((a, b) => a + b, 0);
    const storedExtraML = ([...sim.storedM3.values()].reduce((a, b) => a + b, 0) - [...baseSim.storedM3.values()].reduce((a, b) => a + b, 0)) / 1000;

    const high = casc.nodes.filter(n => sim.scores.get(n.id) >= 50).sort((a, b) => sim.scores.get(b.id) - sim.scores.get(a.id));
    const crit = casc.nodes.filter(n => sim.scores.get(n.id) >= 75);
    const affectedWards = [...new Set(high.flatMap(n => n.wards))];
    const noAuditCount = casc.nodes.filter(n => !n.has_audit_data).length;
    const topReach = high[0] || [...casc.nodes].sort((a, b) => sim.scores.get(b.id) - sim.scores.get(a.id))[0];
    const topWardsTxt = affectedWards.length ? affectedWards.slice(0, 4).join(', ') : (topReach?.wards?.slice(0, 3).join(', ') || 'downstream corridor');
    const soWhat = topReach
      ? `Act first on <b>Reach ${topReach.id}</b> (priority ${sim.scores.get(topReach.id)}/100, routed ${fmt((sim.routedM3.get(topReach.id) || 0) / 1000, 0)} ML${topReach.bottlenecks ? `, ${topReach.bottlenecks} bottleneck(s)` : ''}${topReach.lost_lakes ? `, ${topReach.lost_lakes} lost lake(s)` : ''}) and wards <b>${esc(topWardsTxt)}</b> — ${blockId ? 'the simulated blockage amplifies downstream surge along the highlighted hops, while ' : ''}high urban CN (${topReach.cn}) and upstream convergence concentrate flow there.`
      : '';

    el.querySelector('#c-out').innerHTML = `
      <div class="stopcard" style="min-height:0;padding:8px 10px">
        <div><b>Baseline (90 mm open) vs Scenario:</b> Outlet <b>${fmt(refOutletML, 0)} → ${fmt(outletML, 0)} ML</b> · High+ reaches <b>${refHighCnt} → ${high.length}</b> · Risk sum <b>${refRiskSum} → ${afterRiskSum}</b></div>
        <div class="muted" style="margin-top:4px"><b>So what:</b> ${soWhat}</div>
      </div>
      <div class="kpis">
        <div class="kpi"><b>${fmt(totalLocalML, 0)} ML</b><span>total storm runoff (${fmt(totalLocalML / 1000, 2)}B L)</span></div>
        <div class="kpi"><b>${fmt(outletM3s, 1)} m³/s</b><span>outlet 24h eq. (${fmt(outletML, 0)} ML)</span></div>
        <div class="kpi"><b>${crit.length} / ${high.length}</b><span>critical (75+) / high+ (50+) reaches</span></div>
        <div class="kpi"><b>${affectedWards.length}</b><span>wards in priority corridor</span></div>
      </div>
      ${activeFixes.size ? `<div class="notice">
        <b>Active fixes (${activeFixes.size}):</b> Risk sum <b>${baseRiskSum} → ${afterRiskSum}</b> (${baseRiskSum - afterRiskSum} pts reduced) ·
        Outlet volume <b>${fmt(baseOutletML, 0)} → ${fmt(outletML, 0)} ML</b> · Extra stored: <b>${fmt(storedExtraML, 1)} ML</b>.
        <button id="c-clear-fixes" class="btn ghost" style="padding:3px 8px;font-size:12px;margin-left:6px">Reset fixes</button>
      </div>` : ''}
      <h3>What should we fix first? (Top 10)</h3>
      <p class="muted">Click a row to zoom to the reach; toggle fixes to test baseline vs after.</p>
      <div style="max-height:28vh;overflow:auto"><table><thead><tr><th>Fix</th><th>Intervention</th><th>Downstream drop</th></tr></thead><tbody>
        ${ranked.map(r => {
          const on = activeFixes.has(r.key);
          const extra = r.storedML > 0 ? `${fmt(r.storedML, 0)} ML stored` : `${r.dsCount} reaches`;
          return `<tr class="click" data-nid="${r.nodeId}">
            <td><input type="checkbox" data-fix="${esc(r.key)}" ${on ? 'checked' : ''} aria-label="Toggle ${esc(r.label)}"></td>
            <td>${esc(r.label)}<br><small class="muted">${extra}</small></td>
            <td class="ok">−${r.riskDrop} pts</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>
      <h3>Conveyance (routed volume) vs local waterlogging risk</h3>
      <table><thead><tr><th>Reach (CN)</th><th>Routed conveyance</th><th>Conveyance priority</th><th>Local risk</th></tr></thead><tbody>
        ${[...casc.nodes].sort((a, b) => sim.routedM3.get(b.id) - sim.routedM3.get(a.id)).slice(0, 8).map(n => {
          const s = sim.scores.get(n.id);
          const b = baseSim.scores.get(n.id);
          const t = tierInfo(s);
          const lr = n.local_risk_index ?? '–';
          const lt = typeof lr === 'number' ? tierInfo(lr) : { label: '–', cls: 'muted' };
          const rML = (sim.routedM3.get(n.id) || 0) / 1000;
          const rM3s = (sim.routedM3.get(n.id) || 0) / 86400;
          const delta = activeFixes.size && b !== s ? ` <small class="ok">(${s - b})</small>` : '';
          const audTag = n.has_audit_data ? '' : ' <span class="badge NoAudit" title="Outside BBMP drain &amp; field-audit footprint">No audit data</span>';
          return `<tr class="click" data-nid="${n.id}"><td>${esc(n.name)} <small class="muted">${n.id} · CN ${n.cn}${n.cn_assumed ? '*' : ''}</small>${audTag}</td><td><b>${fmt(rML, 0)} ML</b><br><small class="muted">${fmt(rM3s, 1)} m³/s · Q=${fmt(sim.runoffMm.get(n.id), 1)} mm</small></td><td class="${t.cls}">${s}/100${delta}<span class="tier ${t.cls}">${t.label}</span></td><td class="${lt.cls}">${lr}/100<span class="tier ${lt.cls}">${lt.label}</span></td></tr>`;
        }).join('')}
      </tbody></table>
      <p class="muted" style="margin-top:8px"><b>Caveat:</b> Uncalibrated SCS-CN screening model, not a calibrated hydraulic model. ${noAuditCount} of ${casc.nodes.length} reaches have no BBMP drain/field-audit coverage — their scores reflect hydrological accumulation only, not verified safety.</p>`;

    el.querySelector('#c-clear-fixes')?.addEventListener('click', () => { activeFixes.clear(); run(); });
    el.querySelectorAll('input[data-fix]').forEach(cb => {
      cb.onclick = e => e.stopPropagation();
      cb.onchange = () => {
        if (cb.checked) activeFixes.add(cb.dataset.fix);
        else activeFixes.delete(cb.dataset.fix);
        run();
      };
    });
    el.querySelectorAll('tr.click[data-nid]').forEach(tr => {
      tr.onclick = () => zoomToReach(+tr.dataset.nid);
    });

    if (forecastMeta) {
      const fBox = el.querySelector('#c-forecast-box');
      if (forecastMeta.error) {
        fBox.innerHTML = `<div class="notice">Forecast unavailable (${esc(forecastMeta.error)}). Using manual rainfall slider (${sliderRain} mm/day).</div>`;
      } else {
        const topWards = affectedWards.length ? affectedWards.slice(0, 4).join(', ') : (casc.nodes.find(n => n.wards?.length)?.wards.slice(0, 3).join(', ') || 'valley corridor');
        const topCulvertReaches = [...casc.nodes].filter(n => n.bottlenecks > 0).sort((a, b) => (sim.scores.get(b.id) - sim.scores.get(a.id))).slice(0, 3).map(n => `Reach ${n.id}`).join(', ');
        const times = forecastMeta.daily.time || [];
        const sums = forecastMeta.daily.precipitation_sum || [];
        const stHtml = (forecastMeta.stations || []).map(s => `<tr><td>${esc(s.name)}</td><td><b>${fmt(s.peakHrMm, 1)} mm/hr</b></td><td>${fmt(s.tomorrowMm, 1)} mm</td></tr>`).join('');
        fBox.innerHTML = `<div class="notice">
          <b>Forecast ${fmt(forecastRainMm, 1)} mm/day (peak ${fmt(forecastMeta.maxPeakHrMm, 1)} mm/hr):</b> priority wards (${esc(topWards)}); clear culverts along <b>${esc(topCulvertReaches || 'audited drains')}</b> today.
          ${stHtml ? `<table style="margin-top:6px"><thead><tr><th>Sub-valley station</th><th>Peak intensity</th><th>Tomorrow</th></tr></thead><tbody>${stHtml}</tbody></table>` : ''}
          <div class="muted" style="margin-top:4px">Next 7 days: ${sums.map((v, idx) => `${esc((times[idx] || '').slice(5))}: ${fmt(v, 1)} mm`).join(' · ')}</div>
          <div class="muted">Source: <span class="badge Estimated">${esc(forecastMeta.provider || 'Live Forecast')}</span> · Fetched ${esc(new Date(forecastMeta.fetchedAt).toLocaleString('en-IN'))}${forecastMeta.fromCache ? ' (cached)' : ''}</div>
        </div>`;
      }
    }
  };

  el.querySelector('#c-forecast-btn').onclick = async () => {
    const btn = el.querySelector('#c-forecast-btn');
    btn.disabled = true;
    btn.textContent = 'Fetching forecast…';
    try {
      const res = await fetchForecast();
      forecastMeta = res;
      forecastRainMm = Number(res.maxTomorrowMm ?? res.daily?.precipitation_sum?.[1] ?? 0);
      el.querySelector('#c-manual-btn').hidden = false;
    } catch (err) {
      forecastRainMm = null;
      forecastMeta = { error: err?.message || 'offline' };
    } finally {
      btn.disabled = false;
      btn.textContent = "Use tomorrow's forecast";
      run();
    }
  };
  el.querySelector('#c-manual-btn').onclick = () => {
    forecastRainMm = null;
    forecastMeta = null;
    el.querySelector('#c-forecast-box').innerHTML = '';
    el.querySelector('#c-manual-btn').hidden = true;
    run();
  };
  el.querySelector('#c-rain').oninput = () => {
    forecastRainMm = null;
    el.querySelector('#c-manual-btn').hidden = true;
    run();
  };
  el.querySelector('#c-depth').oninput = run;
  el.querySelector('#c-block').onchange = run;
  el.querySelectorAll('.sensor-btn').forEach(btn => {
    btn.onclick = () => {
      el.querySelector('#c-block').value = btn.dataset.reach || '';
      el.querySelectorAll('.sensor-btn').forEach(b => b.classList.toggle('active', b === btn && !!btn.dataset.reach));
      run();
    };
  });
  run();
}

export function watershedCard(p, z, upIds, upStats, includeUp, zonal) {
  const lc = z?.lc ? Object.entries(z.lc).filter(([k]) => k !== '40').sort((a, b) => b[1] - a[1]).slice(0, 5) : [];
  return `<h2>${esc(p.name || `Sub-basin ${p.id}`)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="muted">HydroBASINS level 12 · Pfafstetter ${esc(p.pfaf)}</span></p>
    <label class="lrow"><input type="checkbox" id="incl-up" ${includeUp ? 'checked' : ''}> Include everything upstream (${upIds.length - 1} more)</label>
    <div class="kpis">${stat(`${fmt(p.area_km2, 1)} km²`, 'this sub-basin')}${includeUp ? stat(`${fmt(upStats.area_km2, 1)} km²`, 'selected area') : stat(z?.rain?.normal == null ? '–' : `${fmt(z.rain.normal)} mm`, 'rainfall normal')}</div>
    ${includeUp ? statsBlock(upStats, z?.lc, z) : z ? `<p class="muted">Population ~${fmt(z.pop)} · Elevation ${z.elev ? `${fmt(z.elev.min, 1)}–${fmt(z.elev.max, 1)} m (mean ${fmt(z.elev.mean, 1)} m, Copernicus 30 m DEM)` : '–'}${z.slope != null ? ` · Mean slope ${fmt(z.slope, 1)}°` : ''} · ${lc.length ? lc.map(([k, v]) => `${esc(k)}: ${fmt(v * 100, 1)}%`).join(', ') : ''}</p>` : '<p class="muted">No zonal statistics built yet.</p>'}`;
}
