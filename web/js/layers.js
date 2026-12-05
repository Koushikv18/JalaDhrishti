// Layer registry for the Vrishabhavati valley explorer.
export const THEMES = ['Valley & land', 'Drains & what is beside them', 'Lakes & wetlands', 'Flood spots', 'More background layers'];

const fill = (c, o = 0.18) => ({ kind: 'fill', color: c, opacity: o });
const line = (c, w = 1.5) => ({ kind: 'line', color: c, width: w });
const dot = (c, r = 5) => ({ kind: 'circle', color: c, radius: r });
const raster = (imgKey, opacity = 0.7) => ({ kind: 'raster', imgKey, opacity });

export const LAYERS = [
  { id: 'basin', name: 'Vrishabhavati valley border', theme: THEMES[0], prov: 'Derived', file: 'basin.geojson', on: true, ...line('#9e5a00', 2.6) },
  { id: 'watersheds', name: 'Upper & Lower drainage areas', theme: THEMES[0], prov: 'Derived', file: 'watersheds.geojson', ...fill('#3a7d44', 0.12) },
  { id: 'wards', name: 'Bengaluru wards (2025 complaints)', theme: THEMES[0], prov: 'Reference', file: 'wards.geojson', ...fill('#7a6a58', 0.45) },
  { id: 'dem', name: 'Terrain shading (visual only)', theme: THEMES[0], prov: 'Reference', provLabel: 'Reference / visual only', file: 'img/dem.png', ...raster('dem', 0.65) },

  { id: 'rivers', name: 'Main river stretches', theme: THEMES[1], prov: 'Derived', file: 'rivers.geojson', on: true, ...line('#1d4f91', 2.4) },
  { id: 'drain_registry', name: 'Unified drain registry (DAG)', theme: THEMES[1], prov: 'Derived', file: 'drain_registry.geojson', ...line('#145374', 2.0) },
  { id: 'rajakaluve_health', name: 'Rajakaluve Health Index', theme: THEMES[1], prov: 'Derived', file: 'rajakaluve_health.geojson', ...line('#1f6a3a', 2.6) },
  { id: 'capacity_deficit', name: 'Drain capacity deficit (Manning vs Rational)', theme: THEMES[1], prov: 'Modelled', file: 'drain_capacity.geojson', ...line('#d97706', 2.8) },
  { id: 'buffer_pressure', name: 'Drain buffer pressure', theme: THEMES[1], prov: 'Derived', file: 'buffer_pressure.geojson', ...line('#c47f17', 3.0) },
  { id: 'primary_drains', name: 'Main storm drains (Raja Kaluves)', theme: THEMES[1], prov: 'Reference', file: 'primary_drains.geojson', on: true, ...line('#2b6f9e', 1.8) },
  { id: 'secondary_drains', name: 'Feeder street drains', theme: THEMES[1], prov: 'Reference', file: 'secondary_drains.geojson', ...line('#5a9bd4', 1.0) },
  { id: 'missing_roadside_drains', name: 'Possible missing roadside drains', theme: THEMES[1], prov: 'Estimated', file: 'missing_roadside_drains.geojson', ...line('#d97706', 1.4) },
  { id: 'typology', name: 'What is built along the drain', theme: THEMES[1], prov: 'Observed', file: 'typology.geojson', ...line('#b3402f', 2.0) },
  { id: 'bottlenecks', name: 'Blocked spots & past flooding', theme: THEMES[1], prov: 'Observed', file: 'bottlenecks.geojson', on: true, ...dot('#8b1e3f', 4.5) },
  { id: 'obstruction_candidates', name: 'Obstruction candidates (crossings & covered)', theme: THEMES[1], prov: 'Derived', file: 'obstruction_candidates.geojson', ...dot('#d97706', 5) },
  { id: 'connectivity_audit', name: 'Connectivity audit (orphans & breaks)', theme: THEMES[1], prov: 'Derived', file: 'connectivity_audit.geojson', ...dot('#b32400', 6) },

  { id: 'lakes_existing', name: 'Lakes that exist today', theme: THEMES[2], prov: 'Reference', file: 'lakes_existing.geojson', on: true, ...fill('#1d6fa5', 0.55) },
  { id: 'lakes_lost', name: 'Lost / built-over lakes', theme: THEMES[2], prov: 'Reference', file: 'lakes_lost.geojson', on: true, ...fill('#8b4513', 0.45) },
  { id: 'retention_candidates', name: 'Retention & recharge candidates', theme: THEMES[2], prov: 'Modelled', file: 'retention_candidates.geojson', ...fill('#0d9488', 0.50) },
  { id: 'wetlands', name: 'Wetlands', theme: THEMES[2], prov: 'Reference', file: 'wetlands.geojson', ...fill('#0096a0', 0.45) },

  { id: 'flood_prone', name: 'Known flood spots', theme: THEMES[3], prov: 'Observed', file: 'flood_prone.geojson', on: true, ...dot('#b32400', 6) },
  { id: 'vulnerable', name: 'At-risk low spots', theme: THEMES[3], prov: 'Observed', file: 'vulnerable.geojson', on: true, ...dot('#c47f17', 4.5) },
  { id: 'settlements', name: 'Settlements (WorldCover built-up)', theme: THEMES[3], prov: 'Derived', file: 'settlements.geojson', ...fill('#b45309', 0.28) },

  { id: 'subbasins', name: 'Bengaluru drainage areas (5 valleys)', theme: THEMES[4], prov: 'Derived', file: 'subbasins.geojson', ...fill('#2b6f9e', 0.24) },
  { id: 'gba_boundary', name: 'Bengaluru city boundary', theme: THEMES[4], prov: 'Reference', file: 'gba_boundary.geojson', ...line('#7a6a58', 1.3) },
  { id: 'slopes', name: 'Steep & flat slope zones', theme: THEMES[4], prov: 'Derived', file: 'slopes.geojson', ...fill('#8a5a00', 0.16) },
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
    const fc = L.id === 'subbasins'
      ? ['coalesce', ['get', 'fill_color'], L.color]
      : L.id === 'wards'
        ? ['interpolate', ['linear'], ['coalesce', ['get', 'water_complaints'], 0], 0, '#f6e8c3', 10, '#fdd49e', 25, '#e08a00', 50, '#b3402f']
        : L.id === 'retention_candidates'
          ? ['coalesce', ['get', 'site_color'], L.color]
          : L.color;
    map.addLayer({ id: L.id, source: L.id, type: 'fill', ...lay, paint: { 'fill-color': fc, 'fill-opacity': L.opacity } });
    map.addLayer({ id: `${L.id}-edge`, source: L.id, type: 'line', ...lay, paint: { 'line-color': '#fff', 'line-width': 0.8, 'line-opacity': 0.75 } });
  } else if (L.kind === 'line') {
    const lc = L.id === 'typology'
      ? ['match', ['get', 'code'], 't5', '#d7301f', 't8', '#8b0000', 't1', '#e08a00', 't3', '#b35a00', 't6', '#1d6fa5', 't10', '#3a7d44', 't11', '#66a61e', 't12', '#8c6d46', '#7a6a58']
      : L.id === 'drain_registry'
        ? ['match', ['get', 'class'], 'primary', '#145374', 'secondary', '#5a9bd4', 'tertiary_or_roadside', '#c47f17', L.color]
        : L.id === 'rajakaluve_health'
          ? ['coalesce', ['get', 'health_color'], L.color]
          : L.id === 'capacity_deficit'
            ? ['coalesce', ['get', 'deficit_color'], L.color]
            : L.id === 'buffer_pressure'
              ? ['coalesce', ['get', 'pressure_color'], L.color]
              : L.color;
    map.addLayer({ id: L.id, source: L.id, type: 'line', ...lay, paint: { 'line-color': lc, 'line-width': L.width } });
  } else {
    const cc = L.id === 'connectivity_audit'
      ? ['match', ['get', 'issue_type'], 'orphan_lake', '#1d6fa5', 'dead_end_drain', '#c47f17', 'broken_link', '#b32400', L.color]
      : L.id === 'obstruction_candidates'
        ? ['match', ['get', 'status'], 'confirmed obstruction', '#8b0000', 'verified OK', '#1f6a3a', ['case', ['>', ['coalesce', ['get', 'flag_count'], 1], 1], '#d7301f', L.color]]
        : L.color;
    map.addLayer({ id: L.id, source: L.id, type: 'circle', ...lay, paint: { 'circle-color': cc, 'circle-radius': L.radius, 'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
  }
  return true;
}

export const layerIds = L => (L.kind === 'fill' ? [L.id, `${L.id}-edge`] : [L.id]);

export function setOpacity(map, L, v) {
  const t = { fill: 'fill-opacity', line: 'line-opacity', circle: 'circle-opacity', raster: 'raster-opacity' }[L.kind];
  map.setPaintProperty(L.id, t, v);
  if (L.kind === 'circle') map.setPaintProperty(L.id, 'circle-stroke-opacity', v);
}
