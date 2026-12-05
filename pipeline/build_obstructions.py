"""Stage 4: Detect road-drain crossings, buried/built-over drains, and obstruction candidates."""
from __future__ import annotations

import json
import math
from pathlib import Path

import pandas as pd
import rasterio
from shapely.geometry import LineString, Point, mapping, shape
from shapely.strtree import STRtree

from common import OUT, ROOT, SOURCE_DIR, write_geojson

OSM_ROADS_PATH = ROOT / "data_raw" / "osm" / "osm_roads.json"
DEFAULT_LAT = 12.95


def load_assumptions() -> dict[str, float]:
    p = OUT / "assumptions.json"
    defaults = {
        "crossing_cluster_radius_m": 15.0,
        "culvert_audit_radius_m": 30.0,
        "covered_centreline_min_built_frac": 0.50,
        "confirmed_obstruction_penalty_pct": 12.0,
    }
    if not p.exists():
        return defaults
    data = json.loads(p.read_text(encoding="utf-8"))
    for it in data.get("items", []):
        if "id" in it:
            defaults[it["id"]] = float(it["value"])
    return defaults


def deg_dist_m(p1: tuple[float, float], p2: tuple[float, float]) -> float:
    dx = (p1[0] - p2[0]) * 111320.0 * math.cos(math.radians(DEFAULT_LAT))
    dy = (p1[1] - p2[1]) * 111320.0
    return math.hypot(dx, dy)


def classify_osm_structure(tags: dict) -> str:
    bridge = str(tags.get("bridge", "")).strip().lower()
    tunnel = str(tags.get("tunnel", "")).strip().lower()
    bstruct = str(tags.get("bridge:structure", "")).strip().lower()
    if tunnel == "culvert" or bridge == "culvert" or "culvert" in bstruct:
        return "culvert"
    if bridge and bridge not in ("no", "false", "0"):
        return "bridge"
    return "crossing, structure unknown"


def load_osm_roads() -> tuple[list[LineString], list[dict], str]:
    if not OSM_ROADS_PATH.exists():
        return [], [], "OSM road cache data_raw/osm/osm_roads.json missing"
    osm = json.loads(OSM_ROADS_PATH.read_text(encoding="utf-8"))
    els = osm.get("elements", [])
    nodes = {
        e["id"]: (float(e["lon"]), float(e["lat"]))
        for e in els
        if e.get("type") == "node" and "lon" in e and "lat" in e
    }
    geoms, metas = [], []
    for e in els:
        if e.get("type") != "way":
            continue
        if "geometry" in e and isinstance(e["geometry"], list):
            coords = [(float(pt["lon"]), float(pt["lat"])) for pt in e["geometry"]]
        else:
            coords = [nodes[nid] for nid in e.get("nodes", []) if nid in nodes]
        if len(coords) < 2:
            continue
        geoms.append(LineString(coords))
        metas.append({"osm_id": e["id"], "tags": e.get("tags", {})})
    return geoms, metas, f"OSM Overpass cache ({len(geoms)} ways)"


def load_audited_culvert_points() -> list[dict]:
    pts = []
    bn_path = OUT / "bottlenecks.geojson"
    if bn_path.exists():
        for f in json.loads(bn_path.read_text(encoding="utf-8")).get("features", []):
            p = f.get("properties", {})
            issues = str(p.get("issues") or "")
            low = issues.lower()
            if "obstruct" in low or "culvert" in low or "stagnant" in low:
                lon, lat = f["geometry"]["coordinates"][:2]
                pts.append({
                    "lon": float(lon),
                    "lat": float(lat),
                    "label": p.get("name") or issues,
                    "source": p.get("source_form") or "bottlenecks.geojson",
                    "issues": issues,
                    "is_culvert_specific": ("obstruct" in low or "culvert" in low),
                })
    f1_path = SOURCE_DIR / "mod_extra" / "form-1.csv"
    if f1_path.exists():
        df = pd.read_csv(f1_path)
        sub = df[df["valley"].astype(str).str.contains("Vrish", case=False, na=False)]
        br = sub[sub["bridge_type"].astype(str).str.contains("Vehicular|Pedestrian", case=False, na=False)]
        for _, r in br.iterrows():
            bc = str(r.get("bridge_condition") or "")
            sw = str(r.get("solid_waste") or "").startswith("1")
            pk = str(r.get("parking") or "").startswith("1")
            brk = bc.strip().lower().startswith("broken")
            obs_ii = str(r.get("obstructed_ii") or "").startswith("1")
            if sw or pk or brk or obs_ii:
                try:
                    lat, lon = float(r["lat"]), float(r["long"])
                except Exception:
                    continue
                if not (12.7 <= lat <= 13.3 and 77.2 <= lon <= 77.9):
                    continue
                reasons = []
                if brk:
                    reasons.append(bc.strip())
                if sw:
                    reasons.append("solid waste at bridge")
                if pk:
                    reasons.append("parking obstructing bridge")
                if obs_ii:
                    reasons.append("obstructed culvert/path")
                pts.append({
                    "lon": lon,
                    "lat": lat,
                    "label": f"Form 1 Bridge ({r.get('swd_number') or 'unnumbered'})",
                    "source": "form-1.csv",
                    "issues": "; ".join(reasons),
                    "is_culvert_specific": True,
                })
    return pts


def centreline_built_stats(drains: list[dict]) -> dict[str, dict]:
    wc_path = SOURCE_DIR / "tif1.tif"
    stats = {}
    if not wc_path.exists():
        return stats
    with rasterio.open(wc_path) as src:
        band = src.read(1)
        h, w = band.shape
        for f in drains:
            did = f["properties"]["id"]
            ls = shape(f["geometry"])
            length_m = float(f["properties"].get("length_m") or 50.0)
            npts = max(4, min(200, int(round(length_m / 10.0))))
            built = 0
            tot = 0
            built_sample_pt = None
            for k in range(npts + 1):
                pt = ls.interpolate(k / npts, normalized=True)
                try:
                    r, c = src.index(pt.x, pt.y)
                    if 0 <= r < h and 0 <= c < w:
                        tot += 1
                        if int(band[r, c]) == 50:
                            built += 1
                            if built_sample_pt is None or k == npts // 2:
                                built_sample_pt = (pt.x, pt.y)
                except Exception:
                    pass
            frac = round(built / tot, 3) if tot else 0.0
            stats[did] = {
                "built_pixels": built,
                "sampled_pts": tot,
                "built_frac": frac,
                "sample_pt": built_sample_pt or (ls.interpolate(0.5, normalized=True).x, ls.interpolate(0.5, normalized=True).y),
            }
    return stats


def point_is_built_wc(wc_src, band, lon: float, lat: float) -> bool:
    try:
        r, c = wc_src.index(lon, lat)
        if 0 <= r < band.shape[0] and 0 <= c < band.shape[1]:
            return int(band[r, c]) == 50
    except Exception:
        pass
    return False


def main() -> None:
    a = load_assumptions()
    cluster_r_m = a["crossing_cluster_radius_m"]
    audit_r_m = a["culvert_audit_radius_m"]
    cov_min_frac = a["covered_centreline_min_built_frac"]

    reg = json.loads((OUT / "drain_registry.geojson").read_text(encoding="utf-8"))
    drains = reg["features"]
    cap_feats = json.loads((OUT / "drain_capacity.geojson").read_text(encoding="utf-8"))["features"]
    cap_by_id = {f["properties"]["id"]: f["properties"] for f in cap_feats}

    road_geoms, road_metas, road_src_desc = load_osm_roads()
    audit_pts = load_audited_culvert_points()
    wc_stats = centreline_built_stats(drains)

    # Index OSM crossings per drain, clustering nearby intersections on the same drain
    road_tree = STRtree(road_geoms) if road_geoms else None
    raw_count = 0
    dedup_crossings = []

    wc_path = SOURCE_DIR / "tif1.tif"
    wc_src = rasterio.open(wc_path) if wc_path.exists() else None
    wc_band = wc_src.read(1) if wc_src else None

    try:
        for df in drains:
            dp = df["properties"]
            did = dp["id"]
            dgeom = shape(df["geometry"])
            hits = []
            if road_tree is not None:
                for ridx in road_tree.query(dgeom, predicate="intersects"):
                    inter = dgeom.intersection(road_geoms[ridx])
                    parts = list(inter.geoms) if hasattr(inter, "geoms") else [inter]
                    for g in parts:
                        if g.geom_type == "Point":
                            pt = (float(g.x), float(g.y))
                        elif g.geom_type == "LineString" and g.length > 0:
                            mp = g.interpolate(0.5, normalized=True)
                            pt = (float(mp.x), float(mp.y))
                        else:
                            continue
                        raw_count += 1
                        hits.append((pt, road_metas[ridx]))

            # Cluster hits within cluster_r_m on this drain
            clusters: list[list[tuple[tuple[float, float], dict]]] = []
            for pt, meta in hits:
                placed = False
                for cl in clusters:
                    if deg_dist_m(pt, cl[0][0]) <= cluster_r_m:
                        cl.append((pt, meta))
                        placed = True
                        break
                if not placed:
                    clusters.append([(pt, meta)])

            for cl in clusters:
                # Choose most informative road tag (prefer bridge/culvert/named over unnamed service)
                def rank_hit(item):
                    st = classify_osm_structure(item[1]["tags"])
                    named = 1 if item[1]["tags"].get("name") else 0
                    known = 2 if st != "crossing, structure unknown" else 0
                    return (known, named)

                rep_pt, rep_meta = max(cl, key=rank_hit)
                tags = rep_meta["tags"]
                struct = classify_osm_structure(tags)
                dedup_crossings.append({
                    "drain_props": dp,
                    "pt": rep_pt,
                    "structure_type": struct,
                    "osm_id": rep_meta["osm_id"],
                    "road_name": tags.get("name") or tags.get("ref") or f"Unnamed {tags.get('highway', 'road')}",
                    "highway": tags.get("highway") or "unknown",
                    "osm_tags": {k: tags[k] for k in ("highway", "name", "bridge", "tunnel", "bridge:structure", "layer") if k in tags},
                    "at_built_wc": bool(wc_src and point_is_built_wc(wc_src, wc_band, rep_pt[0], rep_pt[1])),
                })
    finally:
        if wc_src is not None:
            wc_src.close()

    struct_counts = {"bridge": 0, "culvert": 0, "crossing, structure unknown": 0}
    for cx in dedup_crossings:
        struct_counts[cx["structure_type"]] = struct_counts.get(cx["structure_type"], 0) + 1

    # Evaluate flags and assemble candidates
    candidates = []
    drains_with_candidate = set()

    def nearest_audit(lon: float, lat: float):
        best, best_d = None, 1e9
        for ap in audit_pts:
            d = deg_dist_m((lon, lat), (ap["lon"], ap["lat"]))
            if d < best_d:
                best_d = d
                best = ap
        return best, best_d

    for cx in dedup_crossings:
        dp = cx["drain_props"]
        did = dp["id"]
        lon, lat = cx["pt"]
        cp = cap_by_id.get(did, {})
        wcs = wc_stats.get(did, {"built_pixels": 0, "sampled_pts": 0, "built_frac": 0.0})

        flags = []
        reasons = []
        def_lbl = cp.get("deficit_label_90mm") or cp.get("deficit_label") or "ok"
        def_ratio = cp.get("deficit_ratio_90mm") if cp.get("deficit_ratio_90mm") is not None else cp.get("deficit_ratio")
        ev = {
            "source": "osm_road_crossing",
            "osm_id": cx["osm_id"],
            "osm_tags": cx["osm_tags"],
            "drain_built_frac": wcs["built_frac"],
            "deficit_label": def_lbl,
            "deficit_ratio": def_ratio,
        }

        ap, ap_d = nearest_audit(lon, lat)
        if ap is not None and ap_d <= audit_r_m:
            flags.append("within_30m_audited_culvert")
            reasons.append(f"Within {ap_d:.1f} m of audited obstructed point ({ap['source']}: {ap['issues']})")
            ev["audit_dist_m"] = round(ap_d, 1)
            ev["audit_ref"] = ap["label"]
            ev["audit_issues"] = ap["issues"]

        if cx["at_built_wc"] or wcs["built_frac"] >= cov_min_frac:
            flags.append("built_up_on_centreline")
            reasons.append(
                f"WorldCover built-up pixels on drain centreline ({round(wcs['built_frac']*100)}% built-over — possibly covered or built over)"
            )

        if def_lbl in ("robust", "possible"):
            flags.append("on_capacity_deficit_segment")
            reasons.append(
                f"Crossing on {def_lbl} capacity-deficit segment ({def_ratio if def_ratio is not None else '?'}x demand/cap)"
            )

        if not flags:
            continue

        drains_with_candidate.add(did)
        reach_id = cp.get("reach_id")
        candidates.append({
            "lon": lon,
            "lat": lat,
            "kind": "road_crossing",
            "drain_id": did,
            "drain_name": dp.get("name") or did,
            "drain_class": dp.get("class") or "secondary",
            "reach_id": reach_id,
            "ward": dp.get("ward") or "not in our data",
            "subbasin": dp.get("subbasin"),
            "road_name": cx["road_name"],
            "highway": cx["highway"],
            "structure_type": cx["structure_type"],
            "flags": flags,
            "flag_count": len(flags),
            "reason": f"{cx['structure_type'].capitalize()} on {cx['road_name']}: " + "; ".join(reasons),
            "evidence": ev,
            "status": "needs field verification",
            "checklist_gaps": ["inlet adequacy"],
            "data_confidence": "medium" if "within_30m_audited_culvert" in flags else "low",
        })

    # Add dedicated covered-centreline candidates for stretches with heavy built-up pixels (>= cov_min_frac) lacking crossings
    covered_added = 0
    for df in drains:
        dp = df["properties"]
        did = dp["id"]
        wcs = wc_stats.get(did)
        if not wcs or wcs["built_frac"] < cov_min_frac:
            continue
        if did in drains_with_candidate:
            continue
        lon, lat = wcs["sample_pt"]
        cp = cap_by_id.get(did, {})
        def_lbl = cp.get("deficit_label_90mm") or cp.get("deficit_label") or "ok"
        def_ratio = cp.get("deficit_ratio_90mm") if cp.get("deficit_ratio_90mm") is not None else cp.get("deficit_ratio")
        flags = ["built_up_on_centreline"]
        reasons = [
            f"Drain centreline has {wcs['built_pixels']}/{wcs['sampled_pts']} ({round(wcs['built_frac']*100)}%) WorldCover built-up pixels — possibly covered or built over"
        ]
        if def_lbl in ("robust", "possible"):
            flags.append("on_capacity_deficit_segment")
            reasons.append(f"Segment has {def_lbl} capacity deficit ({def_ratio}x)")
        ap, ap_d = nearest_audit(lon, lat)
        if ap is not None and ap_d <= audit_r_m:
            flags.append("within_30m_audited_culvert")
            reasons.append(f"Within {ap_d:.1f} m of {ap['label']}")
        covered_added += 1
        candidates.append({
            "lon": float(lon),
            "lat": float(lat),
            "kind": "covered_centreline",
            "drain_id": did,
            "drain_name": dp.get("name") or did,
            "drain_class": dp.get("class") or "secondary",
            "reach_id": cp.get("reach_id"),
            "ward": dp.get("ward") or "not in our data",
            "subbasin": dp.get("subbasin"),
            "road_name": "N/A (drain centreline built-up)",
            "highway": "none",
            "structure_type": "covered_centreline",
            "flags": flags,
            "flag_count": len(flags),
            "reason": "; ".join(reasons),
            "evidence": {
                "source": "ESA WorldCover 10 m class 50 + drain centreline",
                "built_pixels": wcs["built_pixels"],
                "sampled_pts": wcs["sampled_pts"],
                "drain_built_frac": wcs["built_frac"],
                "deficit_label": def_lbl,
                "deficit_ratio": def_ratio,
            },
            "status": "needs field verification",
            "checklist_gaps": ["inlet adequacy"],
            "data_confidence": "low",
        })

    # Rank deterministically: audit-matched first, then flag_count, unknown structure, deficit ratio
    candidates.sort(
        key=lambda c: (
            -int("within_30m_audited_culvert" in c["flags"]),
            -c["flag_count"],
            -int(c["structure_type"] == "crossing, structure unknown"),
            -(float(c["evidence"].get("deficit_ratio") or 0.0)),
            c["drain_id"],
            round(c["lon"], 5),
        )
    )

    feats = []
    for i, c in enumerate(candidates, 1):
        cid = f"OBS_{i:04d}"
        feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(c["lon"], 6), round(c["lat"], 6)]},
            "properties": {
                "id": cid,
                "kind": c["kind"],
                "drain_id": c["drain_id"],
                "drain_name": c["drain_name"],
                "drain_class": c["drain_class"],
                "reach_id": c["reach_id"],
                "ward": c["ward"],
                "subbasin": c["subbasin"],
                "road_name": c["road_name"],
                "highway": c["highway"],
                "structure_type": c["structure_type"],
                "flags": c["flags"],
                "flag_count": c["flag_count"],
                "reason": c["reason"],
                "evidence": c["evidence"],
                "status": c["status"],
                "checklist_gaps": c["checklist_gaps"],
                "data_confidence": c["data_confidence"],
            },
        })

    meta = {
        "road_source": road_src_desc,
        "raw_road_drain_intersections": raw_count,
        "deduplicated_crossings": len(dedup_crossings),
        "crossing_cluster_radius_m": cluster_r_m,
        "culvert_audit_radius_m": audit_r_m,
        "covered_centreline_min_built_frac": cov_min_frac,
        "structure_breakdown_all_crossings": struct_counts,
        "candidates_total": len(feats),
        "candidates_crossing": sum(1 for f in feats if f["properties"]["kind"] == "road_crossing"),
        "candidates_covered_centreline": covered_added,
        "candidates_within_30m_audit": sum(1 for f in feats if "within_30m_audited_culvert" in f["properties"]["flags"]),
        "candidates_built_up_centreline": sum(1 for f in feats if "built_up_on_centreline" in f["properties"]["flags"]),
        "candidates_capacity_deficit": sum(1 for f in feats if "on_capacity_deficit_segment" in f["properties"]["flags"]),
        "candidates_structure_unknown": sum(1 for f in feats if f["properties"]["structure_type"] == "crossing, structure unknown"),
        "uncomputed_data_gaps": ["inlet adequacy (no municipal inlet/grate/catch-pit inventory or rainfall-inlet headloss model; marked for field check)"],
    }

    (OUT / "obstruction_candidates.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "metadata": meta, "features": feats}, separators=(",", ":")),
        encoding="utf-8",
    )
    print(json.dumps(meta, indent=2))


if __name__ == "__main__":
    main()
