"""Stage 6: Identify & score stormwater retention and recharge candidate sites."""
from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import shapes
from rasterio.mask import mask as rio_mask
from scipy.ndimage import label
from shapely.geometry import Point, mapping, shape
from shapely.ops import unary_union
from shapely.strtree import STRtree

from common import OUT, ROOT, SOURCE_DIR

DEFAULT_LAT = 12.95
DEG_M_LON = 111320.0 * math.cos(math.radians(DEFAULT_LAT))
DEG_M_LAT = 111320.0


def load_assumptions() -> dict[str, float]:
    p = OUT / "assumptions.json"
    defaults = {
        "retention_min_area_ha": 0.25,
        "retention_max_slope_deg": 5.0,
        "retention_max_dist_to_deficit_m": 500.0,
        "retention_pond_min_area_ha": 1.0,
        "retention_pond_max_slope_deg": 3.0,
        "retention_narrow_max_ratio": 0.35,
        "retention_pond_depth_m": 1.5,
        "retention_trench_depth_m": 1.0,
        "retention_bioswale_depth_m": 0.6,
        "retention_infiltration_factor": 0.25,
        "retention_fills_per_year": 12.0,
    }
    if p.exists():
        data = json.loads(p.read_text(encoding="utf-8"))
        for it in data.get("items", []):
            if "id" in it:
                defaults[it["id"]] = float(it["value"])
    return defaults


def geom_dist_m(g1, g2) -> float:
    p1 = g1.representative_point()
    p2 = g2.representative_point()
    # Quick lower-bound scaling around site latitude using shapely distance scaled cleanly
    dx = (g1.distance(g2))
    # Compute nearest points for accurate metric scale
    from shapely.ops import nearest_points
    q1, q2 = nearest_points(g1, g2)
    return math.hypot((q1.x - q2.x) * DEG_M_LON, (q1.y - q2.y) * DEG_M_LAT)


def geom_metrics_m(gm) -> tuple[float, float, float]:
    """Return (area_ha, perimeter_m, isoperimetric_ratio)."""
    area_m2 = gm.area * DEG_M_LON * DEG_M_LAT
    # Approximate perimeter in meters cleanly by segment-wise metric length on exterior/rings
    def ring_len_m(coords):
        tot = 0.0
        for i in range(len(coords) - 1):
            tot += math.hypot((coords[i + 1][0] - coords[i][0]) * DEG_M_LON, (coords[i + 1][1] - coords[i][1]) * DEG_M_LAT)
        return tot

    perim_m = 0.0
    polys = list(gm.geoms) if hasattr(gm, "geoms") else [gm]
    for poly in polys:
        if poly.geom_type == "Polygon":
            perim_m += ring_len_m(list(poly.exterior.coords))
    iso = (4.0 * math.pi * area_m2) / max(1.0, perim_m * perim_m) if perim_m > 0 else 1.0
    return area_m2 / 10000.0, perim_m, min(1.0, max(0.0, iso))


def sample_polygon_wc_built_frac(wc_src, gm) -> float:
    try:
        img, _ = rio_mask(wc_src, [mapping(gm)], crop=True)
        vals = img[0][img[0] > 0]
        if vals.size == 0:
            return 0.0
        return float((vals == 50).sum()) / float(vals.size)
    except Exception:
        return 0.0


def compute_full_slope_deg(dem_src) -> np.ndarray:
    band = dem_src.read(1).astype(np.float64)
    valid = (band > -500) & (band < 3000)
    gy, gx = np.gradient(np.where(valid, band, np.nan), 30.0, 30.0)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def sample_polygon_slope_deg(dem_src, full_slope: np.ndarray, gm) -> float | None:
    try:
        minx, miny, maxx, maxy = gm.bounds
        r0, c0 = dem_src.index(minx, maxy)
        r1, c1 = dem_src.index(maxx, miny)
        r_lo, r_hi = max(0, min(r0, r1)), min(full_slope.shape[0] - 1, max(r0, r1))
        c_lo, c_hi = max(0, min(c0, c1)), min(full_slope.shape[1] - 1, max(c0, c1))
        vals = []
        for r in range(r_lo, r_hi + 1):
            for c in range(c_lo, c_hi + 1):
                lon, lat = dem_src.xy(r, c)
                if gm.contains(Point(lon, lat)):
                    v = float(full_slope[r, c])
                    if np.isfinite(v):
                        vals.append(v)
        if vals:
            return float(np.mean(vals))
        rep = gm.representative_point()
        rr, cc = dem_src.index(rep.x, rep.y)
        if 0 <= rr < full_slope.shape[0] and 0 <= cc < full_slope.shape[1]:
            v = float(full_slope[rr, cc])
            return v if np.isfinite(v) else None
    except Exception:
        pass
    return None


def eval_overflow_reductions_node(reach_storage_pairs: list[tuple[int, float]]) -> dict[tuple[int, float], float]:
    """Call web/js/model.js via Node to compute exact 90 mm overflow reduction when storage is added to reach."""
    unique_pairs = sorted(set((int(r), round(float(s), 1)) for r, s in reach_storage_pairs if r is not None))
    if not unique_pairs:
        return {}
    js = f"""
import * as m from './web/js/model.js';
import fs from 'fs';
const casc = JSON.parse(fs.readFileSync('./web/data/cascade.json', 'utf8'));
const assump = JSON.parse(fs.readFileSync('./web/data/assumptions.json', 'utf8'));
const cap = JSON.parse(fs.readFileSync('./web/data/drain_capacity.geojson', 'utf8'));
const g = m.buildCascadeGraph(casc);
const base = m.runWaterBalance(casc, g, {{ rainMm: 90, assumptions: assump, drainCapacityData: cap }});
const pairs = {json.dumps(unique_pairs)};
const out = {{}};
for (const [rid, stM3] of pairs) {{
  const sim = m.runWaterBalance(casc, g, {{
    rainMm: 90, assumptions: assump, drainCapacityData: cap,
    extraRetentionM3ByReach: {{ [rid]: stM3 }}
  }});
  out[rid + ':' + stM3] = Math.max(0, Math.round((base.totalOverflowML - sim.totalOverflowML) * 100) / 100);
}}
console.log(JSON.stringify({{ baseOv: base.totalOverflowML, out, nodeOv: Object.fromEntries(sim_ov_entries(base, casc)) }}));
function sim_ov_entries(s, c) {{
  return c.nodes.map(n => [n.id, (s.overflowM3.get(n.id) || 0) / 1000]);
}}
"""
    proc = subprocess.run(["node", "--input-type=module", "-e", js], cwd=ROOT, capture_output=True, text=True, check=True)
    res = json.loads(proc.stdout.strip())
    mapping_out = {}
    for k, val in res["out"].items():
        r_s, m_s = k.split(":")
        mapping_out[(int(r_s), float(m_s))] = float(val)
    mapping_out[("__overflow_reaches__", 0.0)] = [int(k) for k, ov in res["nodeOv"].items() if ov > 0.1]
    return mapping_out


def main() -> None:
    a = load_assumptions()
    min_area_ha = a["retention_min_area_ha"]
    max_slope_deg = a["retention_max_slope_deg"]
    max_dist_m = a["retention_max_dist_to_deficit_m"]
    pond_min_ha = a["retention_pond_min_area_ha"]
    pond_max_slope = a["retention_pond_max_slope_deg"]
    narrow_ratio = a["retention_narrow_max_ratio"]
    d_pond = a["retention_pond_depth_m"]
    d_trench = a["retention_trench_depth_m"]
    d_swale = a["retention_bioswale_depth_m"]
    inf_fac = a["retention_infiltration_factor"]
    fills_yr = a["retention_fills_per_year"]

    basin = unary_union([shape(f["geometry"]) for f in json.loads((OUT / "basin.geojson").read_text(encoding="utf-8"))["features"]])
    esz_feats = json.loads((OUT / "ecosensitive.geojson").read_text(encoding="utf-8")).get("features", [])
    esz_geom = unary_union([shape(f["geometry"]) for f in esz_feats]) if esz_feats else None

    wards = [(f["properties"]["name"], shape(f["geometry"])) for f in json.loads((OUT / "wards.geojson").read_text(encoding="utf-8")).get("features", [])]
    ward_tree = STRtree([wg for _, wg in wards])

    # Load drains + capacity + bottleneck sewage/contamination flags
    cap_feats = json.loads((OUT / "drain_capacity.geojson").read_text(encoding="utf-8"))["features"]
    drains = [(f["properties"], shape(f["geometry"])) for f in cap_feats]
    drain_tree = STRtree([dg for _, dg in drains])

    # Overflowing HydroRIVERS reaches at 90mm baseline
    ov_res = eval_overflow_reductions_node([(41350816, 1000.0)])
    ov_reach_ids = set(ov_res.get(("__overflow_reaches__", 0.0), []))
    rivers = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]

    deficit_or_overflow = []
    for dp, dg in drains:
        if dp.get("deficit_label_90mm") in ("robust", "possible") or dp.get("reach_id") in ov_reach_ids:
            deficit_or_overflow.append((dp.get("id"), dp.get("reach_id"), dp.get("deficit_label_90mm"), dg))
    for rf in rivers:
        if rf["properties"]["id"] in ov_reach_ids:
            deficit_or_overflow.append((f"REACH_{rf['properties']['id']}", rf["properties"]["id"], "overflow_reach", shape(rf["geometry"])))
    def_tree = STRtree([g for _, _, _, g in deficit_or_overflow])

    # Sewage-risk points from bottlenecks (Unauthorised inlet / Stagnant flow / Solid waste)
    bn_sewage_pts = []
    for f in json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8")).get("features", []):
        iss = str(f["properties"].get("issues") or "").lower()
        if "inlet" in iss or "stagnant" in iss or "waste" in iss:
            bn_sewage_pts.append(shape(f["geometry"]))
    bn_tree = STRtree(bn_sewage_pts) if bn_sewage_pts else None

    # Gather raw candidate polygons: (name, land_type, geom, raw_built_excluded)
    raw_pool = []

    # 1. Lost lake beds
    for f in json.loads((OUT / "lakes_lost.geojson").read_text(encoding="utf-8")).get("features", []):
        gm = shape(f["geometry"])
        if gm.is_valid and gm.intersects(basin):
            raw_pool.append((f["properties"].get("name") or "Lost lake bed", "lost_lake_bed", gm, False))

    # 2. Surveyed park polygons (mod_extra/parks.geojson)
    parks_raw_path = SOURCE_DIR / "mod_extra" / "parks.geojson"
    if parks_raw_path.exists():
        for i, f in enumerate(json.loads(parks_raw_path.read_text(encoding="utf-8")).get("features", [])):
            gm = shape(f["geometry"])
            if not gm.is_valid:
                gm = gm.buffer(0)
            if gm.intersects(basin):
                raw_pool.append((f["properties"].get("Name") or f"Park #{i+1}", "park", gm, False))

    # 3. WorldCover grassland (30), bare/sparse (60), shrubland (20) — naturally excludes built-up class 50
    wc_src = rasterio.open(SOURCE_DIR / "tif1.tif")
    dem_src = rasterio.open(SOURCE_DIR / "copernicus_dem_30m.tif")
    full_slope = compute_full_slope_deg(dem_src)

    try:
        wc_img, wc_tf = rio_mask(wc_src, [mapping(basin)], crop=True)
        wc_band = wc_img[0]
        wc_classes = [(30, "wc_grassland", "WorldCover grassland"), (60, "wc_bare", "WorldCover bare/open"), (20, "wc_shrub", "WorldCover shrubland")]
        for code, ltype, label_prefix in wc_classes:
            arr = (wc_band == code).astype(np.uint8)
            lbl, n = label(arr, structure=np.ones((3, 3)))
            sizes = np.bincount(lbl.ravel())
            keep_ids = set(np.where(sizes >= max(15, int(min_area_ha * 100)))[0].tolist()) - {0}
            if not keep_ids:
                continue
            mask_keep = np.isin(lbl, list(keep_ids))
            idx_n = 0
            for gjson, val in shapes(lbl.astype(np.int32), mask=mask_keep, transform=wc_tf):
                if int(val) not in keep_ids:
                    continue
                gm = shape(gjson)
                if not gm.is_valid:
                    gm = gm.buffer(0)
                idx_n += 1
                raw_pool.append((f"{label_prefix} #{idx_n}", ltype, gm, True))

        # Deduplicate parks/WC that heavily overlap higher-priority lost lake beds (>= 50% overlap)
        lost_geoms = [g for _, lt, g, _ in raw_pool if lt == "lost_lake_bed"]
        lost_tree = STRtree(lost_geoms) if lost_geoms else None

        filtered_sites = []
        for nm, ltype, gm, built_already_excluded in raw_pool:
            if not gm.intersects(basin):
                continue
            gm_clipped = gm.intersection(basin)
            if gm_clipped.is_empty:
                continue
            area_ha, perim_m, iso = geom_metrics_m(gm_clipped)
            if area_ha < min_area_ha:
                continue

            # Exclude built-up pixels from lost lake beds / parks cleanly
            built_frac = 0.0 if built_already_excluded else sample_polygon_wc_built_frac(wc_src, gm_clipped)
            open_ha = round(area_ha * (1.0 - built_frac), 3)
            if open_ha < min_area_ha or built_frac >= 0.85:
                continue

            if ltype in ("wc_grassland", "wc_bare", "wc_shrub") and lost_tree is not None:
                dup = False
                for li in lost_tree.query(gm_clipped, predicate="intersects"):
                    if gm_clipped.intersection(lost_geoms[li]).area > 0.5 * gm_clipped.area:
                        dup = True
                        break
                if dup:
                    continue

            slope_deg = sample_polygon_slope_deg(dem_src, full_slope, gm_clipped)
            if slope_deg is None or slope_deg > max_slope_deg:
                continue

            # Distance to nearest deficit/overflow segment
            best_def_d = 1e9
            best_def_info = None
            for di in def_tree.query(gm_clipped.buffer(max_dist_m / 111000.0)):
                _, r_id, lbl, dg = deficit_or_overflow[di]
                d_m = geom_dist_m(gm_clipped, dg)
                if d_m < best_def_d:
                    best_def_d = d_m
                    best_def_info = (r_id, lbl)
            if best_def_d > max_dist_m or best_def_info is None:
                continue

            # Nearest drain & ward & ecosensitive check
            best_dr_d = 1e9
            best_dr_props = None
            best_dr_geom = None
            for dri in drain_tree.query(gm_clipped.buffer(0.015)):
                dp, dg = drains[dri]
                d_m = geom_dist_m(gm_clipped, dg)
                if d_m < best_dr_d:
                    best_dr_d = d_m
                    best_dr_props = dp
                    best_dr_geom = dg

            reach_id = best_dr_props.get("reach_id") if (best_dr_props and best_dr_props.get("reach_id")) else best_def_info[0]
            in_esz = bool(esz_geom is not None and gm_clipped.intersects(esz_geom))

            rep = gm_clipped.representative_point()
            ward_names = []
            for wi in ward_tree.query(gm_clipped, predicate="intersects"):
                ward_names.append(wards[wi][0])
            ward_str = ", ".join(sorted(set(ward_names))[:3]) if ward_names else "outside GBA wards"

            # Sewage-risk check along nearest drain / urban corridor
            has_sewage_indicator = False
            if best_dr_props:
                if best_dr_props.get("bottlenecks_high", 0) > 0 or best_dr_props.get("bottlenecks_other", 0) > 0:
                    has_sewage_indicator = True
            if bn_tree is not None and best_dr_geom is not None:
                if len(bn_tree.query(best_dr_geom.buffer(0.0005))) > 0:
                    has_sewage_indicator = True
            # Urban Bengaluru drains without continuous quality telemetry default to unknown/possible sewage
            may_carry_sewage = bool(has_sewage_indicator or best_dr_d <= 250.0)

            # Classify suggested type by simple rules
            if iso <= narrow_ratio and best_dr_d <= 120.0:
                sug_type = "bioswale or porous strip"
                iv_type = "bioswale_strip"
                depth_m = d_swale
                color = "#2e7d32"
            elif open_ha >= pond_min_ha and slope_deg <= pond_max_slope:
                sug_type = "detention or retention pond"
                iv_type = "retention_detention"
                depth_m = d_pond
                color = "#0d9488"
            else:
                sug_type = "recharge well or trench"
                iv_type = "recharge_structure"
                depth_m = d_trench
                color = "#1d6fa5"

            storage_m3 = round(open_ha * 10000.0 * depth_m, 1)
            storage_ml = round(storage_m3 / 1000.0, 2)
            recharge_m3_yr = round(storage_m3 * inf_fac * fills_yr, 1)
            recharge_ml_yr = round(recharge_m3_yr / 1000.0, 2)

            safety_flags = [
                "Recharge only from clean stormwater",
                "Needs hydrogeological check (water table and soil) — no groundwater data",
            ]
            if may_carry_sewage:
                safety_flags.append("Water quality unknown, test before recharge (inflow drain may carry sewage)")

            filtered_sites.append({
                "geom": gm_clipped,
                "name": nm,
                "land_type": ltype,
                "ward": ward_str,
                "lat": round(float(rep.y), 6),
                "lon": round(float(rep.x), 6),
                "area_ha": round(area_ha, 3),
                "built_up_frac": round(built_frac, 3),
                "open_area_ha": open_ha,
                "slope_deg": round(slope_deg, 2),
                "isoperimetric": round(iso, 3),
                "dist_to_deficit_m": round(best_def_d, 1),
                "dist_to_drain_m": round(best_dr_d, 1),
                "nearest_drain_id": best_dr_props.get("id") if best_dr_props else None,
                "nearest_drain_name": best_dr_props.get("name") if best_dr_props else None,
                "reach_id": int(reach_id),
                "subbasin": best_dr_props.get("subbasin") if best_dr_props else None,
                "in_ecosensitive_zone": in_esz,
                "ecosensitive_flag": "Inside Bannerghatta ESZ — environmental review required" if in_esz else None,
                "suggested_type": sug_type,
                "intervention_type": iv_type,
                "depth_m": depth_m,
                "storage_m3": storage_m3,
                "storage_ml": storage_ml,
                "indicative_recharge_m3_yr": recharge_m3_yr,
                "indicative_recharge_ml_yr": recharge_ml_yr,
                "may_carry_sewage": may_carry_sewage,
                "safety_flags": safety_flags,
                "site_color": color,
                "cobenefit": "Stormwater as a resource: reduces downstream flood peak while recharging shallow aquifers and urban blue-green spaces (indicative placeholders).",
            })
    finally:
        wc_src.close()
        dem_src.close()

    # Compute exact model overflow reductions in reach via model.js
    ov_lookup = eval_overflow_reductions_node([(s["reach_id"], s["storage_m3"]) for s in filtered_sites])
    max_ov_red = max([ov_lookup.get((s["reach_id"], round(s["storage_m3"], 1)), 0.0) for s in filtered_sites] + [0.01])

    land_weights = {"lost_lake_bed": 1.0, "park": 0.85, "wc_bare": 0.65, "wc_grassland": 0.60, "wc_shrub": 0.50}

    for s in filtered_sites:
        ov_red = ov_lookup.get((s["reach_id"], round(s["storage_m3"], 1)), 0.0)
        s["model_overflow_reduction_ml"] = ov_red
        closeness = max(0.0, 1.0 - s["dist_to_deficit_m"] / max_dist_m)
        ov_score = ov_red / max_ov_red if max_ov_red > 0 else 0.0
        area_score = min(1.0, math.log1p(s["open_area_ha"]) / math.log1p(15.0))
        lt_score = land_weights.get(s["land_type"], 0.5)
        sl_score = max(0.0, 1.0 - s["slope_deg"] / max_slope_deg)
        s["score_breakdown"] = {
            "closeness": round(closeness, 3),
            "overflow_reduction": round(ov_score, 3),
            "area": round(area_score, 3),
            "land_type": lt_score,
            "slope": round(sl_score, 3),
        }
        s["composite_score"] = round(100.0 * (0.25 * closeness + 0.30 * ov_score + 0.20 * area_score + 0.15 * lt_score + 0.10 * sl_score), 1)

    filtered_sites.sort(key=lambda s: (-s["composite_score"], -s["storage_ml"], s["name"]))

    features = []
    for i, s in enumerate(filtered_sites, 1):
        sid = f"RET_{i:04d}"
        props = {k: v for k, v in s.items() if k != "geom"}
        props["id"] = sid
        props["indicative_note"] = "Storage, recharge depth, infiltration factor, and fills/yr are uncalibrated placeholders — verify water table, soil & water quality."
        features.append({
            "type": "Feature",
            "geometry": mapping(s["geom"].simplify(0.00004, preserve_topology=True)),
            "properties": props,
        })

    meta = {
        "candidates_total": len(features),
        "by_land_type": {
            lt: sum(1 for f in features if f["properties"]["land_type"] == lt)
            for lt in ("lost_lake_bed", "park", "wc_grassland", "wc_bare", "wc_shrub")
        },
        "by_suggested_type": {
            st: sum(1 for f in features if f["properties"]["suggested_type"] == st)
            for st in ("detention or retention pond", "recharge well or trench", "bioswale or porous strip")
        },
        "in_ecosensitive_zone": sum(1 for f in features if f["properties"]["in_ecosensitive_zone"]),
        "total_open_area_ha": round(sum(f["properties"]["open_area_ha"] for f in features), 2),
        "total_storage_ml": round(sum(f["properties"]["storage_ml"] for f in features), 2),
        "total_indicative_recharge_ml_yr": round(sum(f["properties"]["indicative_recharge_ml_yr"] for f in features), 2),
        "placeholders_used": {
            "min_area_ha": min_area_ha,
            "max_slope_deg": max_slope_deg,
            "max_dist_to_deficit_m": max_dist_m,
            "infiltration_factor": inf_fac,
            "fills_per_year": fills_yr,
        },
    }

    (OUT / "retention_candidates.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "metadata": meta, "features": features}, separators=(",", ":")),
        encoding="utf-8",
    )
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
