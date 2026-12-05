// Layer registry for the Vrishabhavati valley explorer.
export const THEMES = ['Basin & terrain', 'Drains & typology', 'Water bodies & green', 'Flood & vulnerability'];

const fill = (c, o = 0.18) => ({ kind: 'fill', color: c, opacity: o });
const line = (c, w = 1.5) => ({ kind: 'line', color: c, width: w });
const dot = (c, r = 5) => ({ kind: 'circle', color: c, radius: r });
const raster = (imgKey, opacity = 0.7) => ({ kind: 'raster', imgKey, opacity });

export const LAYERS = [
  { id: 'basin', name: 'Vrishabhavati boundary', theme: THEMES[0], prov: 'Derived', file: 'basin.geojson', on: true, ...line('#c47f17', 2.6) },
  { id: 'watersheds', name: 'Upper & Lower Vrishabhavati', theme: THEMES[0], prov: 'Derived', file: 'watersheds.geojson', ...fill('#3a7d44', 0.12) },
  { id: 'subbasins', name: 'Bengaluru valley sub-basins', theme: THEMES[0], prov: 'Derived', file: 'subbasins.geojson', ...fill('#2b6f9e', 0.08) },
  { id: 'wards', name: 'GBA wards (with complaints)', theme: THEMES[0], prov: 'Reference', file: 'wards.geojson', ...fill('#7a6a58', 0.08) },
  { id: 'gba_boundary', name: 'GBA city boundary', theme: THEMES[0], prov: 'Reference', file: 'gba_boundary.geojson', ...line('#7a6a58', 1.3) },
  { id: 'slopes', name: 'Slope zones', theme: THEMES[0], prov: 'Derived', file: 'slopes.geojson', ...fill('#8a5a00', 0.16) },
  { id: 'dem', name: 'Terrain hillshade (DEM)', theme: THEMES[0], prov: 'Observed', file: 'img/dem.png', ...raster('dem', 0.65) },
  { id: 'worldcover', name: 'Land cover (WorldCover)', theme: THEMES[0], prov: 'Derived', file: 'img/worldcover.png', ...raster('worldcover', 0.55) },

  { id: 'rivers', name: 'Vrishabhavati river network', theme: THEMES[1], prov: 'Derived', file: 'rivers.geojson', on: true, ...line('#1d4f91', 2.4) },
  { id: 'primary_drains', name: 'Primary drains (Raja Kaluve)', theme: THEMES[1], prov: 'Reference', file: 'primary_drains.geojson', on: true, ...line('#2b6f9e', 1.8) },
  { id: 'secondary_drains', name: 'Secondary drains', theme: THEMES[1], prov: 'Reference', file: 'secondary_drains.geojson', ...line('#5a9bd4', 1.0) },
  { id: 'typology', name: 'Drain-edge typology', theme: THEMES[1], prov: 'Observed', file: 'typology.geojson', ...line('#b3402f', 2.0) },
  { id: 'bottlenecks', name: 'Audit bottlenecks & flood history', theme: THEMES[1], prov: 'Observed', file: 'bottlenecks.geojson', on: true, ...dot('#8b1e3f', 4.5) },

  { id: 'lakes_existing', name: 'Existing lakes (named)', theme: THEMES[2], prov: 'Reference', file: 'lakes_existing.geojson', on: true, ...fill('#1d6fa5', 0.55) },
  { id: 'lakes_lost', name: 'Lost / encroached lakes', theme: THEMES[2], prov: 'Reference', file: 'lakes_lost.geojson', on: true, ...fill('#8b4513', 0.45) },
  { id: 'waterbodies', name: 'All mapped lakes (KML)', theme: THEMES[2], prov: 'Reference', file: 'waterbodies.geojson', ...fill('#2b6f9e', 0.4) },
  { id: 'bbmp_lakes', name: 'BBMP lakes (points)', theme: THEMES[2], prov: 'Reference', file: 'bbmp_lakes.geojson', ...dot('#0b3c5d', 4.5) },
  { id: 'ponds', name: 'Ponds & kuntas', theme: THEMES[2], prov: 'Reference', file: 'ponds.geojson', ...fill('#48a3c4', 0.5) },
  { id: 'wetlands', name: 'Wetlands', theme: THEMES[2], prov: 'Reference', file: 'wetlands.geojson', ...fill('#0096a0', 0.45) },
  { id: 'parks', name: 'BBMP parks', theme: THEMES[2], prov: 'Reference', file: 'parks.geojson', ...dot('#3a7d44', 3) },
  { id: 'ecosensitive', name: 'Eco-sensitive zone (Bannerghatta)', theme: THEMES[2], prov: 'Reference', file: 'ecosensitive.geojson', ...fill('#2e7d32', 0.16) },

  { id: 'flood_prone', name: 'Flood-prone hotspots', theme: THEMES[3], prov: 'Observed', file: 'flood_prone.geojson', on: true, ...dot('#d7301f', 6) },
  { id: 'vulnerable', name: 'Vulnerable flood spots', theme: THEMES[3], prov: 'Observed', file: 'vulnerable.geojson', on: true, ...dot('#e08a00', 4.5) },
];

export function addLayer(map, L, data, bounds) {
  const vis = L.on ? 'visible' : 'none';
  const lay = { layout: { visibility: vis } };
  if (L.kind === 'raster') {
    const coords = bounds?.[L.imgKey];
    if (!coords) return false;
    map.addSource(L.id, { type: 'image', url: `data/${L.file}`, coordinates: coords });
    map.addLayer({ id: L.id, source: L.id, type: 'raster', ...lay, paint: { 'raster-opacity': L.opacity } });
    return true;
  }
  map.addSource(L.id, { type: 'geojson', data });
  if (L.kind === 'fill') {
    map.addLayer({ id: L.id, source: L.id, type: 'fill', ...lay, paint: { 'fill-color': L.color, 'fill-opacity': L.opacity } });
    map.addLayer({ id: `${L.id}-edge`, source: L.id, type: 'line', ...lay, paint: { 'line-color': '#fff', 'line-width': 0.5, 'line-opacity': 0.65 } });
  } else if (L.kind === 'line') {
    map.addLayer({ id: L.id, source: L.id, type: 'line', ...lay, paint: { 'line-color': L.color, 'line-width': L.width } });
  } else {
    map.addLayer({ id: L.id, source: L.id, type: 'circle', ...lay, paint: { 'circle-color': L.color, 'circle-radius': L.radius, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
  }
  return true;
}

export const layerIds = L => (L.kind === 'fill' ? [L.id, `${L.id}-edge`] : [L.id]);

export function setOpacity(map, L, v) {
  const t = { fill: 'fill-opacity', line: 'line-opacity', circle: 'circle-opacity', raster: 'raster-opacity' }[L.kind];
  map.setPaintProperty(L.id, t, v);
  if (L.kind === 'circle') map.setPaintProperty(L.id, 'circle-stroke-opacity', v);
}
