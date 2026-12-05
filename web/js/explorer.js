// Explorer: click a river reach to trace everything upstream (amber) and the path down to the
// Krishna (red); click a watershed or sub-basin and optionally include everything upstream.
// Uses the topology in data.js (README §5.2). Nothing here invents data: figures come from the
// properties that pipeline step 02 writes into rivers / watersheds / subbasins.geojson.
import { loadJSON, buildTopology, esc, fmt } from './data.js';

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const EMPTY = { type: 'FeatureCollection', features: [] };
let timer = null, topo = null, wsTopo = null, subTopo = null;

export function initTrace(map) {
  if (map.getSource('trace-up')) return;
  map.addSource('sel-area', { type: 'geojson', data: EMPTY });
  map.addSource('trace-up', { type: 'geojson', data: EMPTY });
  map.addSource('trace-down', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'sel-area', type: 'fill', source: 'sel-area', paint: { 'fill-color': '#c47f17', 'fill-opacity': 0.3 } });
  map.addLayer({ id: 'sel-area-edge', type: 'line', source: 'sel-area', paint: { 'line-color': '#c47f17', 'line-width': 2 } });
  map.addLayer({ id: 'trace-up', type: 'line', source: 'trace-up', paint: { 'line-color': '#c47f17', 'line-width': 3.5 }, layout: { 'line-cap': 'round' } });
  map.addLayer({ id: 'trace-down', type: 'line', source: 'trace-down', paint: { 'line-color': '#b3402f', 'line-width': 3.5 }, layout: { 'line-cap': 'round' } });
}

export function clearTrace(map) {
  clearInterval(timer); timer = null;
  for (const id of ['sel-area', 'trace-up', 'trace-down']) map.getSource(id)?.setData(EMPTY);
}

const fc = features => ({ type: 'FeatureCollection', features });
function bounds(features) {
  let b = null;
  (function walk(c) { if (typeof c[0] === 'number') b = b ? [[Math.min(b[0][0], c[0]), Math.min(b[0][1], c[1])], [Math.max(b[1][0], c[0]), Math.max(b[1][1], c[1])]] : [[c[0], c[1]], [c[0], c[1]]]; else c.forEach(walk); })(features.map(f => f.geometry.coordinates));
  return b;
}
const fit = (map, feats) => { const b = bounds(feats); if (b) map.fitBounds(b, { padding: 60, duration: reduce ? 0 : 900, maxZoom: 12 }); };

async function topology() {
  if (topo) return topo;
  const [rivers, ws, sub] = await Promise.all([loadJSON('rivers.geojson'), loadJSON('watersheds.geojson'), loadJSON('subbasins.geojson')]);
  topo = buildTopology(rivers, ws); wsTopo = topo; subTopo = buildTopology(null, sub);
  return topo;
}

export async function traceReach(map, props, panel) {
  const t = await topology();
  clearTrace(map);
  const up = t.upstreamReaches(props.id), downIds = t.downstreamReaches(props.id);
  const upFeats = up.map(u => ({ ...t.reach.get(u.id), depth: u.depth })).filter(f => f.geometry);
  const down = downIds.map(id => t.reach.get(id));
  const maxDepth = Math.max(0, ...up.map(u => u.depth));
  const draw = d => map.getSource('trace-up').setData(fc(upFeats.filter(f => f.depth <= d)));
  // Draw the upstream network outward from the click, then the path down to the Krishna.
  const showDown = () => map.getSource('trace-down').setData(fc(down));
  if (reduce) { draw(maxDepth); showDown(); } else {
    let d = 0; draw(0);
    timer = setInterval(() => { d++; draw(d); if (d >= maxDepth) { clearInterval(timer); timer = null; showDown(); } }, Math.max(25, Math.min(120, 2000 / (maxDepth + 1))));
  }
  fit(map, [...upFeats, ...down]);

  const w = t.weights(props.id);
  const wArea = w.reduce((s, x) => s + x.weight * (t.ws.get(x.ws)?.properties.area_km2 ?? 0), 0);
  const full = w.filter(x => x.weight >= 0.995).length;
  const p = t.reach.get(props.id)?.properties ?? props;
  panel.innerHTML = `<h2>${esc(p.name || `River reach ${p.id}`)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="badge Modelled">Modelled flow</span></p>
    <div class="kpis">
      <div class="kpi"><b>${fmt(p.up_km2)} km²</b><span>upstream area (HydroRIVERS)</span></div>
      <div class="kpi"><b>${fmt(p.q_mod, 2)} m³/s</b><span>modelled long-term mean flow</span></div>
      <div class="kpi"><b>${fmt(up.length)}</b><span>reaches upstream</span></div>
      <div class="kpi"><b>${fmt(p.to_mouth_km, 1)} km</b><span>to the Krishna confluence</span></div></div>
    <p class="muted"><span style="color:#c47f17">■</span> everything that drains to this reach &nbsp; <span style="color:#b3402f">■</span> path downstream (${fmt(down.length)} reaches)</p>
    <p>${fmt(w.length)} watersheds contribute (${fmt(full)} fully, ${fmt(w.length - full)} partly). Weighting each by the share that actually drains here gives <b>${fmt(wArea)} km²</b> of watershed area.</p>
    <p class="muted">Flow is a model estimate (WaterGAP via HydroSHEDS), not a measurement. Gauge-based flow is on the discharge gauges.</p>`;
}

export async function selectArea(map, layerId, props, panel, includeUp = false) {
  await topology();
  const isSub = layerId === 'subbasins', T = isSub ? subTopo : wsTopo;
  clearTrace(map);
  const ids = includeUp ? T.upstreamWatersheds(props.id).map(x => x.id) : [props.id];
  const feats = ids.map(id => T.ws.get(id)).filter(Boolean);
  map.getSource('sel-area').setData(fc(feats));
  if (includeUp) fit(map, feats);
  const area = feats.reduce((s, f) => s + (f.properties.area_km2 ?? 0), 0);
  const kind = isSub ? 'Sub-basin' : 'Watershed';
  panel.innerHTML = `<h2>${esc(props.name || `${kind} ${props.pfaf ?? props.id}`)}</h2>
    <p><span class="badge Derived">Derived</span> <span class="muted">${kind} (HydroBASINS)</span></p>
    <label class="lrow"><input type="checkbox" id="inc-up" ${includeUp ? 'checked' : ''}> Include everything upstream</label>
    <div class="kpis">
      <div class="kpi"><b>${fmt(area)} km²</b><span>${includeUp ? 'selected area' : 'area'}</span></div>
      <div class="kpi"><b>${fmt(feats.length)}</b><span>${kind.toLowerCase()}${feats.length === 1 ? '' : 's'} selected</span></div></div>
    <p class="muted">Rainfall, land cover and population statistics for a selection need the zonal-statistics files from pipeline step 04, which are not built yet.</p>`;
  panel.querySelector('#inc-up').onchange = e => selectArea(map, layerId, props, panel, e.target.checked);
}
