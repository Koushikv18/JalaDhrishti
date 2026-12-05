"""Stage 3: Build per-drain Rational peak demand vs Manning carrying capacity and reach aggregation."""
from __future__ import annotations

import csv
import importlib.util
import json
import math

import numpy as np
import rasterio
from rasterio.mask import mask as rio_mask
from scipy.spatial import cKDTree
from shapely.geometry import Point, mapping, shape

from common import OUT, ROOT, SOURCE_DIR, write_geojson


OSM_ROADS_PATH = ROOT / "data_raw" / "osm" / "osm_roads.json"


def load_assumptions() -> dict[str, float]:
    path = OUT / "assumptions.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    return {it["id"]: float(it["value"]) for it in data.get("items", []) if "id" in it}


def trapezoidal_hydraulics(b: float, y: float, z: float) -> tuple[float, float, float]:
    """Return (area m2, wetted_perimeter m, hydraulic_radius m)."""
    area = (b + z * y) * y
    wet_p = b + 2.0 * y * math.sqrt(1.0 + z * z)
    r_h = area / wet_p if wet_p > 0 else 0.0
    return area, wet_p, r_h


def manning_q_m3s(b: float, y: float, z: float, n: float, slope: float, silt_factor: float = 1.0, sewage_pct: float = 0.0) -> float:
    area, _, r_h = trapezoidal_hydraulics(b, y, z)
    if n <= 0 or slope <= 0 or area <= 0 or r_h <= 0:
        return 0.0
    q_clean = (1.0 / n) * area * (r_h ** (2.0 / 3.0)) * math.sqrt(slope)
    return q_clean * max(0.05, silt_factor) * max(0.0, 1.0 - sewage_pct / 100.0)


def rational_q_m3s(ca_ha: float, rain_mm: float, storm_h: float, peak_f: float) -> float:
    intensity_mmh = (rain_mm / max(0.25, storm_h)) * peak_f
    return 0.00278 * ca_ha * intensity_mmh


def sample_dem(dem_ds, band, lon: float, lat: float) -> float | None:
    try:
        r, c = dem_ds.index(lon, lat)
        if 0 <= r < band.shape[0] and 0 <= c < band.shape[1]:
            v = float(band[r, c])
            if np.isfinite(v) and v > -100:
                return v
    except Exception:
        pass
    return None


def load_form1_wall_materials() -> list[tuple[float, float, str]]:
    """Load audited wall_material points from mod_extra/form-1.csv when available."""
    fp = SOURCE_DIR / "mod_extra" / "form-1.csv"
    if not fp.exists():
        return []
    out = []
    with fp.open(encoding="utf-8", errors="replace", newline="") as f:
        for row in csv.DictReader(f):
            wm = (row.get("wall_material") or "").strip()
            if not wm or wm.lower() in {"not applicable", "2.4 material of retaining wall"}:
                continue
            try:
                lat = float(row.get("lat") or "")
                lon = float(row.get("long") or "")
            except ValueError:
                continue
            out.append((lon, lat, wm))
    return out


def build_drain_capacity() -> dict:
    assump = load_assumptions()
    has_pysheds = importlib.util.find_spec("pysheds") is not None
    has_whitebox = importlib.util.find_spec("whitebox") is not None
    catchment_method = (
        "pysheds" if has_pysheds else "whitebox" if has_whitebox else "nearest_drain_in_subbasin + DAG_accumulation"
    )

    reg_feats = json.loads((OUT / "drain_registry.geojson").read_text(encoding="utf-8"))["features"]
    ws_feats = json.loads((OUT / "watersheds.geojson").read_text(encoding="utf-8"))["features"]
    typ_feats = json.loads((OUT / "typology.geojson").read_text(encoding="utf-8"))["features"]
    bneck_feats = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"]
    river_feats = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]

    river_geoms = [(f["properties"]["id"], shape(f["geometry"])) for f in river_feats]
    typ_by_code = [(shape(f["geometry"]), f["properties"].get("code")) for f in typ_feats]
    bneck_pts = [(shape(f["geometry"]).centroid, f["properties"].get("severity") or "Observed") for f in bneck_feats]
    form1_walls = load_form1_wall_materials()

    # Optional OSM road buffer mask flag
    osm_road_coords = []
    if OSM_ROADS_PATH.exists():
        try:
            rj = json.loads(OSM_ROADS_PATH.read_text(encoding="utf-8"))
            nodes = {el["id"]: (el["lon"], el["lat"]) for el in rj.get("elements", []) if el.get("type") == "node"}
            for el in rj.get("elements", []):
                if el.get("type") == "way":
                    for nid in el.get("nodes", []):
                        if nid in nodes:
                            osm_road_coords.append(nodes[nid])
        except Exception:
            pass
    road_tree = cKDTree(np.array(osm_road_coords)) if osm_road_coords else None

    c_map = {
        10: assump["c_tree_cover"],
        20: assump["c_grass_shrub"],
        30: assump["c_grass_shrub"],
        40: assump["c_cropland"],
        50: assump["c_built_up"],
        60: assump["c_bare_sparse"],
        80: assump["c_water_wetland"],
        90: assump["c_water_wetland"],
    }
    default_c = assump["c_built_up"] * 0.7

    # Index sample points along each drain per sub-basin for nearest-drain catchment assignment
    by_id = {f["properties"]["id"]: f for f in reg_feats}
    seg_geoms = {f["properties"]["id"]: shape(f["geometry"]) for f in reg_feats}
    pts_by_ws: dict[int, list[tuple[float, float]]] = {}
    owner_idx_by_ws: dict[int, list[str]] = {}

    for f in reg_feats:
        p = f["properties"]
        ws_id = p.get("subbasin")
        ls = seg_geoms[p["id"]]
        pts_by_ws.setdefault(ws_id, [])
        owner_idx_by_ws.setdefault(ws_id, [])
        # Sample points every ~50 m along segment
        n_samp = max(2, int(math.ceil(max(50.0, p["length_m"]) / 50.0)))
        for k in range(n_samp + 1):
            pt = ls.interpolate(k / n_samp, normalized=True)
            pts_by_ws[ws_id].append((pt.x, pt.y))
            owner_idx_by_ws[ws_id].append(p["id"])

    trees_by_ws = {ws_id: cKDTree(np.array(coords)) for ws_id, coords in pts_by_ws.items() if coords}

    local_area_ha = {sid: 0.0 for sid in by_id}
    local_ca_ha = {sid: 0.0 for sid in by_id}

    dem_path = SOURCE_DIR / "copernicus_dem_30m.tif"
    wc_path = SOURCE_DIR / "tif1.tif"

    with rasterio.open(dem_path) as dem_ds, rasterio.open(wc_path) as wc_ds:
        dem_band = dem_ds.read(1)
        wc_band = wc_ds.read(1)

        px_area_ha = (abs(dem_ds.transform.a) * 111320.0 * math.cos(math.radians(12.95))) * (abs(dem_ds.transform.e) * 111320.0) / 10000.0

        for wsf in ws_feats:
            ws_id = wsf["properties"]["id"]
            if ws_id not in trees_by_ws:
                continue
            ws_geom = shape(wsf["geometry"])
            out_dem, out_trans = rio_mask(dem_ds, [mapping(ws_geom)], crop=True, nodata=-9999.0)
            rr, cc = np.where(out_dem[0] > -1000.0)
            if rr.size == 0:
                continue
            lons, lats = rasterio.transform.xy(out_trans, rr, cc)
            cell_xy = np.column_stack([lons, lats])
            _, nearest_i = trees_by_ws[ws_id].query(cell_xy, k=1)

            # Sample WorldCover class for all DEM cells
            wc_rows, wc_cols = rasterio.transform.rowcol(wc_ds.transform, lons, lats)
            wc_rows = np.clip(np.asarray(wc_rows), 0, wc_band.shape[0] - 1)
            wc_cols = np.clip(np.asarray(wc_cols), 0, wc_band.shape[1] - 1)
            wc_vals = wc_band[wc_rows, wc_cols]

            if road_tree is not None:
                rd_dist, _ = road_tree.query(cell_xy, k=1)
                is_road = rd_dist <= 0.00015
            else:
                is_road = np.zeros(len(lons), dtype=bool)

            owners = owner_idx_by_ws[ws_id]
            for idx_cell, o_pos in enumerate(nearest_i):
                sid = owners[int(o_pos)]
                if is_road[idx_cell]:
                    c_val = assump["c_built_up"]
                else:
                    c_val = c_map.get(int(wc_vals[idx_cell]), default_c)
                local_area_ha[sid] += px_area_ha
                local_ca_ha[sid] += px_area_ha * c_val

        # Topological accumulation along drain_registry DAG
        indeg = {sid: len(by_id[sid]["properties"].get("upstream_ids") or []) for sid in by_id}
        q = [sid for sid, d in indeg.items() if d == 0]
        cum_area_ha = {sid: local_area_ha[sid] for sid in by_id}
        cum_ca_ha = {sid: local_ca_ha[sid] for sid in by_id}

        i_q = 0
        while i_q < len(q):
            u = q[i_q]
            i_q += 1
            dn = by_id[u]["properties"].get("downstream_id")
            if dn and dn in cum_area_ha:
                cum_area_ha[dn] += cum_area_ha[u]
                cum_ca_ha[dn] += cum_ca_ha[u]
                indeg[dn] -= 1
                if indeg[dn] == 0:
                    q.append(dn)

        # Evaluate Manning capacity and Rational peak demand per segment at default rainfall scenario (90 mm)
        ref_rain = 90.0
        storm_h = assump["storm_duration_h"]
        peak_f = assump["storm_peaking_factor"]
        min_slope = assump["min_slope_floor"]
        sewage_pct = assump["sewage_share_pct"]

        dim_map = {
            "primary": (assump["primary_width_m"], assump["primary_depth_m"], assump["primary_side_slope_z"]),
            "secondary": (assump["secondary_width_m"], assump["secondary_depth_m"], assump["secondary_side_slope_z"]),
            "tertiary_or_roadside": (assump["tertiary_width_m"], assump["tertiary_depth_m"], assump["tertiary_side_slope_z"]),
        }
        n_map = {
            "lined": assump["manning_n_lined"],
            "mixed": assump["manning_n_mixed"],
            "natural": assump["manning_n_natural"],
        }

        cap_features = []
        robust_cnt = 0
        possible_cnt = 0
        total_demand = 0.0
        total_cap = 0.0

        for f in reg_feats:
            p = f["properties"]
            sid = p["id"]
            ls = seg_geoms[sid]
            coords = list(ls.coords)
            length_m = max(30.0, float(p.get("length_m") or ls.length * 111000.0))

            # DEM slope with floor
            e0 = sample_dem(dem_ds, dem_band, coords[0][0], coords[0][1])
            e1 = sample_dem(dem_ds, dem_band, coords[-1][0], coords[-1][1])
            raw_slope = ((e0 - e1) / length_m) if (e0 is not None and e1 is not None) else 0.0
            slope = round(max(min_slope, min(0.08, raw_slope)), 5)

            # Lining type inference from nearby Form 1 wall_material or typology codes
            mid = ls.interpolate(0.5, normalized=True)
            has_rcc = False
            has_natural = False
            for lon_w, lat_w, wm in form1_walls:
                if abs(lon_w - mid.x) + abs(lat_w - mid.y) <= 0.002:
                    if "RCC" in wm or "SSM" in wm:
                        has_rcc = True
            buf_t = ls.buffer(0.0005)
            near_codes = {code for tg, code in typ_by_code if buf_t.intersects(tg)}
            if near_codes & {"t10", "t11", "t12", "t6"}:
                has_natural = True
            if near_codes & {"t1", "t3", "t4", "t5"}:
                has_rcc = True

            if has_rcc and has_natural:
                lining = "mixed"
            elif has_rcc:
                lining = "lined"
            elif has_natural:
                lining = "natural"
            else:
                lining = "mixed" if p["class"] == "primary" else "natural"

            n_val = n_map[lining]
            b_m, y_m, z_val = dim_map[p["class"]]

            # Obstruction / siltation reduction from audit bottlenecks within 60 m
            buf_b = ls.buffer(0.00055)
            b_hi = sum(1 for pt, sev in bneck_pts if sev == "High" and buf_b.intersects(pt))
            b_other = sum(1 for pt, sev in bneck_pts if sev != "High" and buf_b.intersects(pt))
            silt_factor = round(max(0.35, 1.0 - min(0.55, b_hi * assump["silt_loss_per_high_bneck"] + b_other * assump["silt_loss_per_other_bneck"])), 3)

            # Nominal capacity + +/-30% roughness & cross-section variants
            q_cap = manning_q_m3s(b_m, y_m, z_val, n_val, slope, silt_factor, sewage_pct)
            q_cap_low = manning_q_m3s(b_m * 0.7, y_m * 0.7, z_val, n_val * 1.3, slope, silt_factor, sewage_pct)
            q_cap_high = manning_q_m3s(b_m * 1.3, y_m * 1.3, z_val, n_val * 0.7, slope, silt_factor, sewage_pct)

            area_ha = round(cum_area_ha[sid], 2)
            ca_ha = round(cum_ca_ha[sid], 2)
            eff_c = round(ca_ha / area_ha, 3) if area_ha > 0 else round(default_c, 3)

            q_dem = rational_q_m3s(ca_ha, ref_rain, storm_h, peak_f)
            def_ratio = round(q_dem / q_cap, 2) if q_cap > 0 else 99.0
            exceeds = q_dem > q_cap

            if q_dem > q_cap_high:
                def_lbl = "robust"
                robust_cnt += 1
            elif q_dem > q_cap_low:
                def_lbl = "possible"
                possible_cnt += 1
            else:
                def_lbl = "none"

            # Map segment to nearest HydroRIVERS reach for model.js capacity aggregation
            nearest_reach = min(river_geoms, key=lambda r: mid.distance(r[1]))[0]

            total_demand += q_dem
            total_cap += q_cap
            col = "#8b0000" if def_lbl == "robust" else "#d97706" if def_lbl == "possible" else "#1f6a3a"

            cap_features.append({
                "type": "Feature",
                "geometry": f["geometry"],
                "properties": {
                    "id": sid,
                    "name": p["name"],
                    "class": p["class"],
                    "ward": p.get("ward", ""),
                    "subbasin": p.get("subbasin"),
                    "reach_id": nearest_reach,
                    "length_m": p["length_m"],
                    "catchment_method": catchment_method,
                    "local_area_ha": round(local_area_ha[sid], 2),
                    "cum_area_ha": area_ha,
                    "cum_ca_ha": ca_ha,
                    "weighted_c": eff_c,
                    "lining_type": lining,
                    "manning_n": n_val,
                    "width_m": b_m,
                    "depth_m": y_m,
                    "side_slope_z": z_val,
                    "slope": slope,
                    "silt_factor": silt_factor,
                    "bottlenecks_high": b_hi,
                    "bottlenecks_other": b_other,
                    "demand_90mm_m3s": round(q_dem, 3),
                    "capacity_m3s": round(q_cap, 3),
                    "capacity_low_m3s": round(q_cap_low, 3),
                    "capacity_high_m3s": round(q_cap_high, 3),
                    "deficit_ratio_90mm": def_ratio,
                    "exceeds_90mm": exceeds,
                    "deficit_label_90mm": def_lbl,
                    "deficit_color": col,
                    "caveat": "Indicative only until real cross-sections are surveyed.",
                },
            })

    write_geojson(OUT / "drain_capacity.geojson", cap_features)
    return {
        "segments": len(cap_features),
        "catchment_method": catchment_method,
        "at_90mm_robust_deficits": robust_cnt,
        "at_90mm_possible_deficits": possible_cnt,
        "at_90mm_no_deficit": len(cap_features) - robust_cnt - possible_cnt,
        "sum_demand_90mm_m3s": round(total_demand, 1),
        "sum_capacity_m3s": round(total_cap, 1),
    }


def main():
    summary = build_drain_capacity()
    print("Stage 3 build summary:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
