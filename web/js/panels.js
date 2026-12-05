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
  const [rain, gr] = await Promise.all([loadJSON('rain_summary.json'), loadJSON('grievances_summary.json')]);
  if (!rain && !gr) {
    el.innerHTML = '<div class="notice">Summary files not built yet. Run <code>python pipeline/build_vrishabhavati.py</code>.</div>';
    return;
  }
  const elNinoRows = (rain?.rows || []).filter(r => r.el_nino === 'Y');
  const laNinaRows = (rain?.rows || []).filter(r => r.la_nina === 'Y');
  const avg = arr => (arr.length ? arr.reduce((a, b) => a + b.total, 0) / arr.length : null);

  el.innerHTML = `<h2>Rain &amp; Grievances</h2>
    ${rain ? `<h3>Rainfall (1901–2025) <span class="badge Observed">Observed</span></h3>
      <p class="muted">${esc(rain.note)}</p>
      <div class="kpis">
        <div class="kpi"><b>${fmt(rain.lpa_mm)} mm</b><span>1991–2020 Long Period Average</span></div>
        <div class="kpi"><b>${fmt(rain.wettest_year?.mm)} mm</b><span>wettest year (${rain.wettest_year?.year})</span></div>
        <div class="kpi"><b>${fmt(avg(elNinoRows))} mm</b><span>mean in El Niño years (${elNinoRows.length})</span></div>
        <div class="kpi"><b>${fmt(avg(laNinaRows))} mm</b><span>mean in La Niña years (${laNinaRows.length})</span></div>
      </div>
      <b>Monthly normal (1991–2020 LPA, mm)</b><div class="chartbox"><canvas id="c-rmonth"></canvas></div>` : ''}
    ${gr ? `<h3>Civic Grievances (${esc(gr.date_range[0])} to ${esc(gr.date_range[1])}) <span class="badge Observed">Observed</span></h3>
      <div class="kpis">
        <div class="kpi"><b>${fmt(gr.total_complaints)}</b><span>total BBMP complaints</span></div>
        <div class="kpi"><b>${fmt(gr.water_drain_complaints)}</b><span>water, drain, lake &amp; stagnation</span></div>
        <div class="kpi"><b>${fmt(gr.vrish_ward_water_complaints)}</b><span>in matched Vrishabhavati wards</span></div>
        <div class="kpi"><b>${fmt(gr.water_closed_pct, 1)}%</b><span>water/drain closure rate</span></div>
      </div>
      <b>Water &amp; drain complaints by month</b><div class="chartbox"><canvas id="c-gmonth"></canvas></div>
      <h3>Top water &amp; drain complaint types</h3>
      <table><thead><tr><th>Category / Sub-category</th><th>Count</th></tr></thead><tbody>
        ${gr.top_water_subcategories.map(r => `<tr><td>${esc(r.category)} · <small class="muted">${esc(r.sub_category)}</small></td><td>${fmt(r.count)}</td></tr>`).join('')}
      </tbody></table>
      <h3>Matched Vrishabhavati wards</h3>
      <div style="max-height:36vh;overflow:auto"><table><thead><tr><th>Ward</th><th>Water/Drain</th><th>Total</th><th>Closed</th></tr></thead><tbody>
        ${gr.vrish_wards.map(w => `<tr><td>${esc(w.ward)}</td><td>${fmt(w.water_drain)}</td><td>${fmt(w.total)}</td><td>${fmt(w.closed_pct, 1)}%</td></tr>`).join('')}
      </tbody></table></div>` : ''}`;

  destroyCharts();
  if (rain) {
    barChart(el.querySelector('#c-rmonth'), ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'], rain.monthly_normal_mm, { label: 'mm', color: '#3a7d44' });
  }
  if (gr) {
    barChart(el.querySelector('#c-gmonth'), gr.months, gr.monthly_water, { label: 'Complaints', color: '#b3402f', unit: 'complaints' });
  }
}

export function featureCard(layer, props) {
  const badge = layer.provLabel || layer.prov;
  const rows = Object.entries(props).filter(([, v]) => v !== null && v !== '' && typeof v !== 'object')
    .map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join('');
  return `<h2>${esc(props.name || props.Name || layer.name)}</h2>
    <p><span class="badge ${layer.prov}">${esc(badge)}</span> <span class="muted">${esc(layer.name)}</span></p>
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

// ---- AQUA CASCADE: rule-based Prioritisation Simulator ----------------------------------------
export async function renderCascade(el, map) {
  const [casc, rivers] = await Promise.all([loadJSON('cascade.json'), loadJSON('rivers.geojson')]);
  if (!casc?.nodes?.length || !rivers?.features?.length) {
    el.innerHTML = '<div class="notice">Cascade graph not built yet. Run <code>python pipeline/build_vrishabhavati.py</code>.</div>';
    return;
  }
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
  const sorted = [...casc.nodes].sort((a, b) => a.up_km2 - b.up_km2);

  el.innerHTML = `<h2>AQUA CASCADE Prioritisation</h2>
    <p class="muted"><span class="badge Modelled">Prioritisation index</span> Screening index (0–100) combining HydroRIVERS accumulation, Copernicus 30 m slope, upstream propagation, and heuristic weights for field-audit bottlenecks &amp; lost lakes.</p>
    <p><b>Rainfall scenario: <span id="c-rain-val">90</span> mm/day</b></p>
    <input id="c-rain" type="range" min="40" max="200" step="10" value="90" style="width:100%" aria-label="Rainfall intensity">
    <p><b>Simulate channel blockage at:</b></p>
    <select id="c-block" style="width:100%;padding:6px;border-radius:6px;border:1px solid var(--line);font:inherit">
      <option value="">None (open channel)</option>
      ${sorted.map(n => `<option value="${n.id}">${esc(n.name)} (${n.id} · ${fmt(n.up_km2, 1)} km² · ${n.has_audit_data ? `${n.bottlenecks} bottlenecks` : 'no audit data'})</option>`).join('')}
    </select>
    <div id="c-out"></div>`;

  const tierInfo = s => (
    s >= 75 ? { label: 'Critical', cls: 'crit', col: '#8b0000' }
      : s >= 50 ? { label: 'High', cls: 'high', col: '#d7301f' }
        : s >= 30 ? { label: 'Moderate', cls: 'mod', col: '#c47f17' }
          : { label: 'Low', cls: 'low', col: '#3a7d44' }
  );

  const run = () => {
    const rain = +el.querySelector('#c-rain').value;
    const blockId = +el.querySelector('#c-block').value || null;
    el.querySelector('#c-rain-val').textContent = rain;

    // Downstream hop distances from blocked reach
    const downHops = new Map();
    if (blockId && byId.has(blockId)) {
      let cur = byId.get(blockId).next, hop = 1;
      while (cur && byId.has(cur) && !downHops.has(cur)) {
        downHops.set(cur, hop++);
        cur = byId.get(cur).next;
      }
    }

    // Non-saturating upstream-to-downstream cascade prioritisation index (0-99)
    const rainF = rain / 100.0;
    const accStress = new Map();
    const scores = new Map();
    for (const nid of topoOrder) {
      const n = byId.get(nid);
      const upIn = (kids.get(nid) || []).reduce((acc, k) => acc + (accStress.get(k) || 0), 0);
      const hydroArea = 10.0 * Math.log1p((n.up_km2 || 0) / 10.0);
      const flatBonus = 6.0 / (1.0 + (n.slope_mpkm ?? 5.0) / 5.0);
      const builtBonus = n.built_up_pct != null ? 4.0 * (n.built_up_pct / 100.0) : 1.5;
      const hydro = rainF * (hydroArea + flatBonus + builtBonus) + 0.35 * upIn;

      const bEff = (n.bottlenecks || 0) + 0.25 * Math.max(0, (n.audit_points || 0) - (n.bottlenecks || 0));
      const localP = (
        12.0 * Math.log1p(bEff / 3.0)
        + 11.0 * Math.log1p((n.lost_lakes || 0) / 2.0)
        + 12.0 * Math.log1p(((n.flood_spots || 0) + 0.3 * (n.vulnerable_spots || 0)) / 3.0)
        + 6.0 * Math.log1p((n.typology_segments || 0) / 40.0)
      ) * (0.30 + 0.70 * rainF);

      const retention = Math.min(0.25, 0.025 * (n.existing_lakes || 0));
      const blockSurge = nid === blockId ? 34.0 : downHops.has(nid) ? 22.0 * (0.72 ** (downHops.get(nid) - 1)) : 0.0;

      const raw = hydro + localP + blockSurge;
      const s = Math.min(99, Math.round(100.0 * (1.0 - Math.exp(-raw / 60.0))));
      scores.set(nid, s);
      accStress.set(nid, (0.30 * hydro + 0.40 * localP + 0.50 * blockSurge) * (1.0 - retention));
    }

    const colored = {
      type: 'FeatureCollection',
      features: rivers.features.map(f => {
        const s = scores.get(f.properties.id) ?? 0;
        const t = tierInfo(s);
        return { ...f, properties: { ...f.properties, risk_score: s, risk_level: t.label, risk_color: t.col } };
      }),
    };
    if (map.getSource('cascade-net')) {
      map.getSource('cascade-net').setData(colored);
    }

    const high = casc.nodes.filter(n => scores.get(n.id) >= 50).sort((a, b) => scores.get(b.id) - scores.get(a.id));
    const crit = casc.nodes.filter(n => scores.get(n.id) >= 75);
    const affectedWards = [...new Set(high.flatMap(n => n.wards))];
    const floodAtRisk = high.reduce((a, n) => a + n.flood_spots, 0);
    const noAuditCount = casc.nodes.filter(n => !n.has_audit_data).length;

    el.querySelector('#c-out').innerHTML = `
      <div class="kpis">
        <div class="kpi"><b>${crit.length} / ${high.length}</b><span>critical (75+) / high+ (50+) reaches</span></div>
        <div class="kpi"><b>${affectedWards.length}</b><span>wards in priority corridor</span></div>
      </div>
      <p class="muted"><b>Preventive actions:</b> clear solid-waste &amp; culvert bottlenecks in priority reaches; monitor ${floodAtRisk} nearby flood hotspots; protect remaining lake buffers.</p>
      ${affectedWards.length ? `<p class="muted"><b>Priority wards:</b> ${affectedWards.slice(0, 10).map(esc).join(', ')}</p>` : ''}
      <table><thead><tr><th>Reach</th><th>Priority</th><th>Bottlenecks</th><th>Lost lakes</th></tr></thead><tbody>
        ${[...casc.nodes].sort((a, b) => scores.get(b.id) - scores.get(a.id)).slice(0, 10).map(n => {
          const s = scores.get(n.id);
          const t = tierInfo(s);
          const audTag = n.has_audit_data ? '' : ' <span class="badge NoAudit" title="Outside BBMP drain &amp; field-audit footprint">No audit data</span>';
          return `<tr><td>${esc(n.name)} <small class="muted">${n.id}</small>${audTag}</td><td class="${t.cls}">${s}/100<span class="tier ${t.cls}">${t.label}</span></td><td>${n.has_audit_data ? n.bottlenecks : '–'}</td><td>${n.has_audit_data ? n.lost_lakes : '–'}</td></tr>`;
        }).join('')}
      </tbody></table>
      <p class="muted" style="margin-top:8px"><b>Index caveat:</b> Weights are uncalibrated heuristics for relative prioritisation, not physical flood-depth predictions. ${noAuditCount} of ${casc.nodes.length} reaches have no BBMP drain/field-audit coverage — their scores reflect hydrological accumulation only, not verified safety.</p>`;
  };

  el.querySelector('#c-rain').oninput = run;
  el.querySelector('#c-block').onchange = run;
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
