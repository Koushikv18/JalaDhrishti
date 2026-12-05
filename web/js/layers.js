// Layer registry. Each entry maps to one GeoJSON file in web/data/. Layers whose file has not
// been built yet are listed as "not yet available" and are never drawn.
export const THEMES = ['Basin and terrain', 'Rain', 'Rivers and storage', 'Groundwater', 'Water use'];

const fill = (c, o = 0.15) => ({ kind: 'fill', color: c, opacity: o });
const line = (c, w = 1.5) => ({ kind: 'line', color: c, width: w });
const dot = (c, r = 5) => ({ kind: 'circle', color: c, radius: r });

export const LAYERS = [
  { id: 'basin', name: 'Basin boundary', theme: THEMES[0], prov: 'Derived', file: 'basin.geojson', on: true, ...line('#c47f17', 2.5) },
  { id: 'subbasins', name: 'Sub-basins', theme: THEMES[0], prov: 'Derived', file: 'subbasins.geojson', ...fill('#2b6f9e') },
  { id: 'watersheds', name: 'Watersheds', theme: THEMES[0], prov: 'Derived', file: 'watersheds.geojson', ...fill('#3a7d44', 0.1) },
  { id: 'districts', name: 'Districts', theme: THEMES[0], prov: 'Reference', file: 'districts.geojson', ...line('#7a6a58', 1) },
  { id: 'taluks', name: 'Taluks', theme: THEMES[0], prov: 'Reference', file: 'taluks.geojson', ...line('#a99a86', 0.8) },
  { id: 'chirps_grid', name: 'CHIRPS rainfall (normal)', theme: THEMES[1], prov: 'Estimated', file: 'chirps_grid.geojson', on: true, kind: 'choropleth', prop: 'normal', stops: [[400, '#f6e8c3'], [800, '#9ecae1'], [1500, '#3182bd'], [3000, '#08306b']], opacity: 0.6, legend: 'mm per year' },
  { id: 'rain_stations', name: 'Rain gauges (KWRIS)', theme: THEMES[1], prov: 'Observed', file: 'rain_stations.geojson', on: true, ...dot('#1d4f91') },
  { id: 'rivers', name: 'Rivers', theme: THEMES[2], prov: 'Derived', file: 'rivers.geojson', on: true, ...line('#2b6f9e', 1.5) },
  { id: 'waterbodies', name: 'Water bodies', theme: THEMES[2], prov: 'Reference', file: 'waterbodies.geojson', ...fill('#2b6f9e', 0.5) },
  { id: 'reservoirs', name: 'Reservoirs', theme: THEMES[2], prov: 'Observed', file: 'reservoirs.geojson', on: true, ...dot('#0b3c5d', 8) },
  { id: 'dams', name: 'Dams', theme: THEMES[2], prov: 'Reference', file: 'dams.geojson', ...dot('#5a3d1e', 6) },
  { id: 'discharge', name: 'Discharge gauges', theme: THEMES[2], prov: 'Observed', file: 'discharge.geojson', on: true, ...dot('#7a4fa0', 6) },
  { id: 'groundwater', name: 'Groundwater wells', theme: THEMES[3], prov: 'Observed', file: 'groundwater.geojson', on: true, ...dot('#b3402f', 4) },
  { id: 'command_areas', name: 'Irrigation command areas', theme: THEMES[4], prov: 'Reference', file: 'command_areas.geojson', ...fill('#3a7d44', 0.25) },
  { id: 'canals', name: 'Canals', theme: THEMES[4], prov: 'Reference', file: 'canals.geojson', ...line('#3a7d44', 1.2) },
  { id: 'settlements', name: 'Towns and villages', theme: THEMES[4], prov: 'Reference', file: 'settlements.geojson', ...dot('#333', 3) },
  { id: 'industry', name: 'Industry', theme: THEMES[4], prov: 'Reference', file: 'industry.geojson', ...dot('#8a5a00', 4) },
];

// Raster layers need pipeline step 04 (remote DEM / WorldCover / CHIRPS / WorldPop reads).
export const RASTERS = ['Elevation and hillshade', 'Slope', 'Flow accumulation', 'Land cover', 'Population density'];

export function addLayer(map, L, data) {
  map.addSource(L.id, { type: 'geojson', data });
  const vis = L.on ? 'visible' : 'none';
  const lay = { layout: { visibility: vis } };
  if (L.kind === 'fill' || L.kind === 'choropleth') {
    const color = L.kind === 'choropleth'
      ? ['interpolate', ['linear'], ['coalesce', ['get', L.prop], 0], ...L.stops.flat()]
      : L.color;
    map.addLayer({ id: L.id, source: L.id, type: 'fill', ...lay, paint: { 'fill-color': color, 'fill-opacity': L.opacity } });
    map.addLayer({ id: `${L.id}-edge`, source: L.id, type: 'line', ...lay, paint: { 'line-color': '#fff', 'line-width': 0.4, 'line-opacity': 0.6 } });
  } else if (L.kind === 'line') {
    map.addLayer({ id: L.id, source: L.id, type: 'line', ...lay, paint: { 'line-color': L.color, 'line-width': L.width } });
  } else {
    map.addLayer({ id: L.id, source: L.id, type: 'circle', ...lay, paint: { 'circle-color': L.color, 'circle-radius': L.radius, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
  }
}

export const layerIds = L => [L.id, `${L.id}-edge`];

export function setOpacity(map, L, v) {
  const t = { fill: 'fill-opacity', choropleth: 'fill-opacity', line: 'line-opacity', circle: 'circle-opacity' }[L.kind];
  map.setPaintProperty(L.id, t, v);
  if (L.kind === 'circle') map.setPaintProperty(L.id, 'circle-stroke-opacity', v);
}
