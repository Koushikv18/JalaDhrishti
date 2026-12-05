"""Stage 2: Build Rajakaluve Health Index, Connectivity Audit, and Multi-Width Buffer Pressure datasets."""
from __future__ import annotations

import json
import math

import numpy as np
import rasterio
from rasterio.mask import mask as rio_mask
from shapely.geometry import LineString, Point, mapping, shape

from common import OUT, SOURCE_DIR, write_geojson, write_json


def meters_to_deg(m: float) -> float:
    return float(m) / 110500.0


def load_assumptions() -> dict[str, float]:
    path = OUT / "assumptions.json"
    if not path.exists():
        return {
            "health_buffer_width_m": 50.0,
            "buffer_pressure_width_m": 50.0,
            "drain_snap_tolerance_m": 35.0,
            "drain_lake_connect_m": 60.0,
            "connectivity_break_max_m": 120.0,
        }
    data = json.loads(path.read_text(encoding="utf-8"))
    return {it["id"]: float(it["value"]) for it in data.get("items", []) if "id" in it}


def built_up_stats(wc_ds, wc_bounds, poly, px_area_ha: float) -> tuple[float, float]:
    """Return (built_up_share_0_1, built_up_ha) from WorldCover class 50 inside poly."""
    bx0, by0, bx1, by1 = poly.bounds
    if bx1 <= wc_bounds.left or bx0 >= wc_bounds.right or by1 <= wc_bounds.bottom or by0 >= wc_bounds.top:
        return 0.0, 0.0
    try:
        img, _ = rio_mask(wc_ds, [mapping(poly)], crop=True)
        vals = img[0]
        valid = vals[vals > 0]
        if valid.size == 0:
            return 0.0, 0.0
        built_cnt = int((valid == 50).sum())
        return float(built_cnt) / float(valid.size), round(built_cnt * px_area_ha, 2)
    except Exception:
        return 0.0, 0.0


def build_stage2_layers() -> dict:
    assump = load_assumptions()
    health_w_m = assump.get("health_buffer_width_m", 50.0)
    press_w_m = assump.get("buffer_pressure_width_m", 50.0)
    snap_tol_m = assump.get("drain_snap_tolerance_m", 35.0)
    lake_tol_m = assump.get("drain_lake_connect_m", 60.0)
    break_max_m = assump.get("connectivity_break_max_m", 120.0)

    reg_feats = json.loads((OUT / "drain_registry.geojson").read_text(encoding="utf-8"))["features"]
    typ_feats = json.loads((OUT / "typology.geojson").read_text(encoding="utf-8"))["features"]
    bneck_feats = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"]
    l_ex_feats = json.loads((OUT / "lakes_existing.geojson").read_text(encoding="utf-8"))["features"]
    river_feats = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]

    enc_typ_geoms = [shape(f["geometry"]) for f in typ_feats if f["properties"].get("code") in ("t4", "t8")]
    all_typ_geoms = [shape(f["geometry"]) for f in typ_feats]
    bneck_pts = [(shape(f["geometry"]).centroid, f["properties"].get("severity") or "Observed") for f in bneck_feats]
    river_geoms = [shape(f["geometry"]) for f in river_feats]

    health_deg = meters_to_deg(health_w_m)
    typ_match_deg = meters_to_deg(max(35.0, health_w_m))
    widths_m = [15, 30, 50, 75, 100]

    raw_health_rows = []
    pressure_features = []

    with rasterio.open(SOURCE_DIR / "tif1.tif") as wc:
        wc_bounds = wc.bounds
        px_area_ha = (abs(wc.transform.a) * 111320.0 * math.cos(math.radians(12.95))) * (abs(wc.transform.e) * 111320.0) / 10000.0

        for f in reg_feats:
            p = f["properties"]
            geom = shape(f["geometry"])
            length_km = max(0.05, float(p.get("length_m") or (geom.length * 111000.0)) / 1000.0)

            # 1) Encroached edge share (t4 / t8 typology segments along segment corridor)
            corr = geom.buffer(typ_match_deg)
            all_t_len = sum(corr.intersection(tg).length for tg in all_typ_geoms if corr.intersects(tg))
            enc_t_len = sum(corr.intersection(eg).length for eg in enc_typ_geoms if corr.intersects(eg))
            if all_t_len > 0:
                enc_share = min(1.0, enc_t_len / all_t_len)
            elif enc_t_len > 0:
                enc_share = min(1.0, (enc_t_len * 111.0) / (length_km * 2.0))
            else:
                enc_share = 0.0

            # 2) Bottlenecks per km within buffer width
            hbuf = geom.buffer(health_deg)
            b_cnt = sum(1 for pt, _ in bneck_pts if hbuf.intersects(pt))
            b_per_km = b_cnt / length_km

            # 3) Built-up share inside buffer from WorldCover class 50
            built_share, built_ha_health = built_up_stats(wc, wc_bounds, hbuf, px_area_ha)

            raw_health_rows.append({
                "feature": f,
                "enc_share": round(enc_share, 3),
                "b_cnt": int(b_cnt),
                "b_per_km": round(b_per_km, 2),
                "built_share": round(built_share, 3),
                "built_ha": built_ha_health,
            })

            # Multi-width buffer pressure metrics (15, 30, 50, 75, 100 m)
            width_metrics = {}
            for w_m in widths_m:
                wb = geom.buffer(meters_to_deg(w_m))
                b_sh, b_ha = built_up_stats(wc, wc_bounds, wb, px_area_ha)
                bn_w = sum(1 for pt, _ in bneck_pts if wb.intersects(pt))
                width_metrics[f"w{w_m}"] = {
                    "built_share": round(b_sh, 3),
                    "built_ha": b_ha,
                    "bottlenecks": int(bn_w),
                }

            w_def = width_metrics.get("w50") or next(iter(width_metrics.values()))
            p_col = "#8b0000" if w_def["built_share"] >= 0.7 else "#d7301f" if w_def["built_share"] >= 0.5 else "#c47f17" if w_def["built_share"] >= 0.25 else "#2b6f9e"
            pressure_features.append({
                "type": "Feature",
                "geometry": f["geometry"],
                "properties": {
                    "id": p["id"],
                    "name": p["name"],
                    "class": p["class"],
                    "ward": p.get("ward", ""),
                    "subbasin": p.get("subbasin"),
                    "length_m": p["length_m"],
                    "default_width_m": press_w_m,
                    "encroached_share": round(enc_share, 3),
                    "built_share_50m": w_def["built_share"],
                    "built_ha_50m": w_def["built_ha"],
                    "pressure_color": p_col,
                    "legal_note": "Buffer rules are under legal challenge and may change.",
                    "widths": width_metrics,
                },
            })

    # Scale bottlenecks_per_km across segments into [0, 1] using 95th percentile cap (or max)
    nonzero_b = sorted(r["b_per_km"] for r in raw_health_rows if r["b_per_km"] > 0)
    b_scale = max(1.0, nonzero_b[min(len(nonzero_b) - 1, int(0.95 * len(nonzero_b)))] if nonzero_b else 1.0)

    health_features = []
    for r in raw_health_rows:
        p = r["feature"]["properties"]
        s_enc = min(1.0, max(0.0, r["enc_share"]))
        s_bneck = min(1.0, max(0.0, r["b_per_km"] / b_scale))
        s_built = min(1.0, max(0.0, r["built_share"]))
        stress_idx = round((s_enc + s_bneck + s_built) / 3.0, 3)
        health_score = max(0, min(100, round(100.0 * (1.0 - stress_idx))))
        if stress_idx >= 0.65:
            tier, col = "Critical", "#8b0000"
        elif stress_idx >= 0.40:
            tier, col = "High", "#d7301f"
        elif stress_idx >= 0.20:
            tier, col = "Moderate", "#c47f17"
        else:
            tier, col = "Low", "#1f6a3a"

        health_features.append({
            "type": "Feature",
            "geometry": r["feature"]["geometry"],
            "properties": {
                "id": p["id"],
                "name": p["name"],
                "class": p["class"],
                "ward": p.get("ward", ""),
                "subbasin": p.get("subbasin"),
                "length_m": p["length_m"],
                "buffer_width_m": health_w_m,
                "encroached_share": r["enc_share"],
                "bottlenecks_count": r["b_cnt"],
                "bottlenecks_per_km": r["b_per_km"],
                "bottleneck_scaled_01": round(s_bneck, 3),
                "built_up_share": r["built_share"],
                "built_up_ha": r["built_ha"],
                "stress_index": stress_idx,
                "health_score": health_score,
                "health_tier": tier,
                "health_color": col,
            },
        })

    # Stage 2(b): Connectivity Audit (orphan lakes, dead-end drains, broken links)
    audit_features = []
    orphan_examples = []
    dead_examples = []
    broken_examples = []

    reg_by_id = {f["properties"]["id"]: shape(f["geometry"]) for f in reg_feats}
    lake_tol_deg = meters_to_deg(lake_tol_m)
    lake_geoms = [shape(lf["geometry"]).buffer(lake_tol_deg) for lf in l_ex_feats]

    # Orphan existing lakes (no drain connected within tolerance)
    connected_lake_refs = {ref for f in reg_feats for ref in (f["properties"].get("connected_lake_ids") or [])}
    orphan_cnt = 0
    for idx, lf in enumerate(l_ex_feats):
        lp = lf["properties"]
        if not lp.get("in_vrishabhavati"):
            continue
        lg = shape(lf["geometry"])
        lbuf = lg.buffer(lake_tol_deg)
        has_drain = any(ref.startswith(f"ex:{idx}:") for ref in connected_lake_refs) or any(lbuf.intersects(rg) for rg in reg_by_id.values())
        if not has_drain:
            orphan_cnt += 1
            c = lg.centroid
            min_d = min((lg.distance(rg) * 111000.0 for rg in reg_by_id.values()), default=None)
            ex = {
                "issue_type": "orphan_lake",
                "id": f"ORPHAN_LAKE_{idx}",
                "name": lp.get("name") or f"Lake #{idx}",
                "area_ha": lp.get("area_ha"),
                "dist_to_nearest_m": round(min_d, 1) if min_d is not None else None,
                "lat": round(c.y, 5),
                "lon": round(c.x, 5),
                "detail": f"No mapped drain connects within {lake_tol_m:.0f} m",
            }
            if len(orphan_examples) < 5:
                orphan_examples.append(ex)
            audit_features.append({"type": "Feature", "geometry": mapping(c), "properties": ex})

    # Dead-end drains & broken links
    river_tol_deg = meters_to_deg(max(snap_tol_m, 60.0))
    break_min_deg = meters_to_deg(snap_tol_m)
    break_max_deg = meters_to_deg(break_max_m)
    dead_cnt = 0
    broken_cnt = 0

    for f in reg_feats:
        p = f["properties"]
        if p.get("downstream_id") is not None:
            continue
        ls = shape(f["geometry"])
        end_pt = Point(ls.coords[-1])

        reaches_river = any(end_pt.distance(rg) <= river_tol_deg for rg in river_geoms)
        reaches_lake = any(end_pt.distance(lg) <= 0.0 for lg in lake_geoms)
        if reaches_river or reaches_lake:
            continue

        # Nearest downstream target (another drain or river)
        best_dist_m = None
        best_target = None
        for oid, ols in reg_by_id.items():
            if oid == p["id"]:
                continue
            d_m = end_pt.distance(ols) * 111000.0
            if best_dist_m is None or d_m < best_dist_m:
                best_dist_m = d_m
                best_target = oid
        for rg in river_geoms:
            d_m = end_pt.distance(rg) * 111000.0
            if best_dist_m is None or d_m < best_dist_m:
                best_dist_m = d_m
                best_target = "HydroRIVERS trunk"

        is_broken = best_dist_m is not None and best_dist_m <= break_max_m
        if is_broken:
            broken_cnt += 1
            detail = (
                f"Touches {best_target} without downstream link (possible reversed/cyclic junction)"
                if best_dist_m <= snap_tol_m
                else f"Gap of {best_dist_m:.0f} m to {best_target} (exceeds {snap_tol_m:.0f} m snap tolerance)"
            )
            ex = {
                "issue_type": "broken_link",
                "id": p["id"],
                "name": p["name"],
                "ward": p.get("ward", ""),
                "dist_to_nearest_m": round(best_dist_m, 1),
                "lat": round(end_pt.y, 5),
                "lon": round(end_pt.x, 5),
                "detail": detail,
            }
            if len(broken_examples) < 5:
                broken_examples.append(ex)
            audit_features.append({"type": "Feature", "geometry": mapping(end_pt), "properties": ex})
        else:
            dead_cnt += 1
            ex = {
                "issue_type": "dead_end_drain",
                "id": p["id"],
                "name": p["name"],
                "ward": p.get("ward", ""),
                "dist_to_nearest_m": round(best_dist_m, 1) if best_dist_m is not None else None,
                "lat": round(end_pt.y, 5),
                "lon": round(end_pt.x, 5),
                "detail": f"Ends without reaching a river or lake (nearest link {best_dist_m:.0f} m)" if best_dist_m else "Ends with no downstream outlet",
            }
            if len(dead_examples) < 5:
                dead_examples.append(ex)
            audit_features.append({"type": "Feature", "geometry": mapping(end_pt), "properties": ex})

    write_geojson(OUT / "rajakaluve_health.geojson", health_features)
    write_geojson(OUT / "connectivity_audit.geojson", audit_features)
    write_geojson(OUT / "buffer_pressure.geojson", pressure_features)

    audit_summary = {
        "placeholders": {
            "health_buffer_width_m": health_w_m,
            "buffer_pressure_width_m": press_w_m,
            "drain_snap_tolerance_m": snap_tol_m,
            "drain_lake_connect_m": lake_tol_m,
            "connectivity_break_max_m": break_max_m,
        },
        "health_tiers": {
            t: sum(1 for h in health_features if h["properties"]["health_tier"] == t)
            for t in ["Critical", "High", "Moderate", "Low"]
        },
        "counts": {
            "orphan_lakes": orphan_cnt,
            "dead_end_drains": dead_cnt,
            "broken_links": broken_cnt,
            "total_issues": orphan_cnt + dead_cnt + broken_cnt,
        },
        "examples": {
            "orphan_lakes": orphan_examples,
            "dead_end_drains": dead_examples,
            "broken_links": broken_examples,
        },
    }
    write_json(OUT / "connectivity_audit.json", audit_summary)
    return audit_summary


def main():
    summary = build_stage2_layers()
    print("Stage 2 build summary:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
