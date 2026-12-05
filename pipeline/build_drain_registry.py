"""Stage 1: Build unified drain registry, optional OSM roadside gaps, WorldCover settlements, and data dictionary."""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import rasterio
from rasterio.features import shapes
from rasterio.mask import mask as rio_mask
import requests
from scipy.ndimage import label
from shapely.geometry import LineString, MultiLineString, Point, mapping, shape
from shapely.ops import unary_union

from common import OUT, ROOT, SOURCE_DIR, write_geojson


OSM_DIR = ROOT / "data_raw" / "osm"
DOCS_DIR = ROOT / "docs"
OVERPASS_URL = "https://overpass-api.de/api/interpreter"


def load_assumptions() -> dict[str, float]:
    path = OUT / "assumptions.json"
    if not path.exists():
        return {
            "drain_snap_tolerance_m": 35.0,
            "drain_lake_connect_m": 60.0,
            "road_drain_gap_buffer_m": 20.0,
            "settlement_min_area_ha": 2.0,
            "settlement_exposure_radius_m": 250.0,
        }
    data = json.loads(path.read_text(encoding="utf-8"))
    return {it["id"]: float(it["value"]) for it in data.get("items", []) if "id" in it}


def deg_per_m(lat: float = 12.95) -> tuple[float, float]:
    dlat = 1.0 / 111320.0
    dlon = 1.0 / (111320.0 * math.cos(math.radians(lat)))
    return dlon, dlat


def meters_to_deg(m: float) -> float:
    return float(m) / 110500.0


def sample_elev(dem_ds, band, lon: float, lat: float) -> float | None:
    try:
        r, c = dem_ds.index(lon, lat)
        if 0 <= r < band.shape[0] and 0 <= c < band.shape[1]:
            v = float(band[r, c])
            if np.isfinite(v) and v > -100:
                return v
    except Exception:
        pass
    return None


def try_fetch_osm(bbox: tuple[float, float, float, float]) -> dict:
    """Attempt downloading OSM drains and roads into data_raw/osm/. Returns status metadata."""
    OSM_DIR.mkdir(parents=True, exist_ok=True)
    drains_cache = OSM_DIR / "osm_drains.json"
    roads_cache = OSM_DIR / "osm_roads.json"

    # Re-use local cache if already populated
    if drains_cache.exists() and roads_cache.exists():
        return {
            "available": True,
            "cached": True,
            "drains": json.loads(drains_cache.read_text(encoding="utf-8")),
            "roads": json.loads(roads_cache.read_text(encoding="utf-8")),
            "reason": "Loaded from local data_raw/osm/ cache",
        }

    minx, miny, maxx, maxy = bbox
    q_drains = f'[out:json][timeout:15];way["waterway"~"drain|ditch|canal"]({miny},{minx},{maxy},{maxx});out body;>;out skel qt;'
    q_roads = f'[out:json][timeout:15];way["highway"~"primary|secondary|tertiary|residential|unclassified|service"]({miny},{minx},{maxy},{maxx});out body;>;out skel qt;'
    try:
        r1 = requests.post(OVERPASS_URL, data={"data": q_drains}, timeout=4)
        r1.raise_for_status()
        d_json = r1.json()
        r2 = requests.post(OVERPASS_URL, data={"data": q_roads}, timeout=4)
        r2.raise_for_status()
        rd_json = r2.json()
        drains_cache.write_text(json.dumps(d_json), encoding="utf-8")
        roads_cache.write_text(json.dumps(rd_json), encoding="utf-8")
        return {"available": True, "cached": False, "drains": d_json, "roads": rd_json, "reason": "Downloaded from Overpass API"}
    except Exception as err:
        return {"available": False, "cached": False, "drains": None, "roads": None, "reason": f"Offline/unreachable ({type(err).__name__}: {err})"}


def osm_ways_to_lines(overpass_json: dict | None, basin_geom) -> list[dict]:
    if not overpass_json:
        return []
    elements = overpass_json.get("elements", [])
    nodes = {el["id"]: (el["lon"], el["lat"]) for el in elements if el.get("type") == "node" and "lon" in el and "lat" in el}
    out = []
    for el in elements:
        if el.get("type") != "way":
            continue
        coords = [nodes[nid] for nid in el.get("nodes", []) if nid in nodes]
        if len(coords) < 2:
            continue
        ls = LineString(coords)
        if ls.intersects(basin_geom):
            out.append({"osm_id": el["id"], "tags": el.get("tags", {}), "geom": ls})
    return out


def orient_downhill(ls: LineString, dem_ds, band) -> LineString:
    coords = list(ls.coords)
    e0 = sample_elev(dem_ds, band, coords[0][0], coords[0][1])
    e1 = sample_elev(dem_ds, band, coords[-1][0], coords[-1][1])
    if e0 is not None and e1 is not None and e1 > e0 + 0.5:
        return LineString(list(reversed(coords)))
    return ls


def builds_cycle(candidate_down: dict[str, str | None], u: str, v: str) -> bool:
    cur = v
    seen = set()
    while cur and cur not in seen:
        if cur == u:
            return True
        seen.add(cur)
        cur = candidate_down.get(cur)
    return False


def build_drain_registry_and_layers() -> dict:
    assump = load_assumptions()
    snap_tol_m = assump.get("drain_snap_tolerance_m", 35.0)
    lake_tol_m = assump.get("drain_lake_connect_m", 60.0)
    road_gap_m = assump.get("road_drain_gap_buffer_m", 20.0)
    min_settle_ha = assump.get("settlement_min_area_ha", 2.0)
    exp_rad_m = assump.get("settlement_exposure_radius_m", 250.0)

    basin_feats = json.loads((OUT / "basin.geojson").read_text(encoding="utf-8"))["features"]
    basin_geom = unary_union([shape(f["geometry"]) for f in basin_feats])
    p_feats = json.loads((OUT / "primary_drains.geojson").read_text(encoding="utf-8"))["features"]
    s_feats = json.loads((OUT / "secondary_drains.geojson").read_text(encoding="utf-8"))["features"]
    ws_feats = json.loads((OUT / "watersheds.geojson").read_text(encoding="utf-8"))["features"]
    ward_feats = json.loads((OUT / "wards.geojson").read_text(encoding="utf-8"))["features"]
    l_ex_feats = json.loads((OUT / "lakes_existing.geojson").read_text(encoding="utf-8"))["features"]
    l_lost_feats = json.loads((OUT / "lakes_lost.geojson").read_text(encoding="utf-8"))["features"]
    flood_feats = json.loads((OUT / "flood_prone.geojson").read_text(encoding="utf-8"))["features"]
    vuln_feats = json.loads((OUT / "vulnerable.geojson").read_text(encoding="utf-8"))["features"]
    bneck_feats = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"]

    ws_geoms = [(f["properties"]["id"], f["properties"].get("name", ""), shape(f["geometry"])) for f in ws_feats]
    ward_geoms = [(f["properties"].get("name", ""), shape(f["geometry"])) for f in ward_feats]
    lake_items = []
    for prefix, llist in [("ex", l_ex_feats), ("lost", l_lost_feats)]:
        for idx, lf in enumerate(llist):
            lname = lf["properties"].get("name") or f"{prefix}_lake_{idx}"
            lid = f"{prefix}:{idx}:{lname[:28]}"
            lake_items.append((lid, shape(lf["geometry"]).buffer(meters_to_deg(lake_tol_m))))

    # Optional OSM roadside / tertiary drains and road gaps
    osm_info = try_fetch_osm(basin_geom.bounds)
    osm_drains = osm_ways_to_lines(osm_info["drains"], basin_geom) if osm_info["available"] else []
    osm_roads = osm_ways_to_lines(osm_info["roads"], basin_geom) if osm_info["available"] else []

    dem_path = SOURCE_DIR / "copernicus_dem_30m.tif"
    segments = []

    with rasterio.open(dem_path) as dem_ds:
        dem_band = dem_ds.read(1)

        def add_lines(raw_feats, dclass: str, prefix: str, source_name: str, conf: str):
            seq = 0
            for f in raw_feats:
                geom = shape(f["geometry"])
                parts = list(geom.geoms) if isinstance(geom, MultiLineString) else [geom]
                p = f.get("properties", {})
                for part in parts:
                    if part.length <= 0:
                        continue
                    seq += 1
                    seg_id = f"{prefix}_{seq:04d}"
                    oriented = orient_downhill(part, dem_ds, dem_band)
                    pt = oriented.interpolate(0.5, normalized=True)
                    length_m = round(float(p.get("length_m") or (oriented.length * 111000.0)), 1)
                    wards_list = [w.strip() for w in str(p.get("ward") or "").split(",") if w.strip()]
                    if not wards_list:
                        wards_list = [wn for wn, wg in ward_geoms if oriented.intersects(wg)]
                    sub = None
                    for wid, wname, wg in ws_geoms:
                        if wg.contains(pt):
                            sub = wid
                            break
                    if sub is None and ws_geoms:
                        sub = min(ws_geoms, key=lambda x: pt.distance(x[2]))[0]
                    connected_lakes = [lid for lid, lbuf in lake_items if oriented.intersects(lbuf)]
                    segments.append({
                        "id": seg_id,
                        "class": dclass,
                        "drain_num": p.get("drain_num") or "",
                        "parent_primary_num": p.get("primary_drain") or "",
                        "name": p.get("name") or f"{dclass.capitalize()} Drain {seg_id}",
                        "length_m": length_m,
                        "subbasin": sub,
                        "wards": wards_list[:8],
                        "ward": ", ".join(wards_list[:4]),
                        "connected_lake_ids": connected_lakes,
                        "owner_agency": "unknown - verify",
                        "last_inspected": None,
                        "source": source_name,
                        "data_confidence": conf,
                        "geom": oriented,
                    })

        add_lines(p_feats, "primary", "P", "mod-foundation_primarydrains.geojson", "medium")
        add_lines(s_feats, "secondary", "S", "mod-foundation_secondarydrains.geojson", "medium")

        if osm_drains:
            osm_feats = [
                {
                    "geometry": mapping(w["geom"]),
                    "properties": {
                        "name": w["tags"].get("name") or f"OSM {w['tags'].get('waterway', 'drain')} {w['osm_id']}",
                        "drain_num": f"OSM_{w['osm_id']}",
                    },
                }
                for w in osm_drains
            ]
            add_lines(osm_feats, "tertiary_or_roadside", "T", "openstreetmap", "low")

    # Snap segment endpoints within tolerance (downhill start->end DAG, acyclic)
    tol_deg = meters_to_deg(snap_tol_m)
    by_id = {s["id"]: s for s in segments}
    downstream_map: dict[str, str | None] = {s["id"]: None for s in segments}
    # Index segments by drain_num for preferred secondary->primary link when spatially close
    by_drain_num: dict[str, list[dict]] = {}
    for s in segments:
        if s["drain_num"]:
            by_drain_num.setdefault(s["drain_num"], []).append(s)

    # Process secondary/tertiary first, then primary, preferring primary targets
    class_rank = {"primary": 0, "secondary": 1, "tertiary_or_roadside": 2}
    for s in segments:
        end_pt = Point(s["geom"].coords[-1])
        cands = []

        # Parent primary hint if secondary declares primary_drain within generous junction tolerance (3x tol)
        parent_num = s.get("parent_primary_num")
        if parent_num and parent_num in by_drain_num:
            for tgt in by_drain_num[parent_num]:
                if tgt["id"] == s["id"]:
                    continue
                d = end_pt.distance(tgt["geom"])
                if d <= tol_deg * 3.0:
                    cands.append((d * 0.5, tgt["id"]))

        for tgt in segments:
            if tgt["id"] == s["id"]:
                continue
            # Prefer connecting to equal or higher hierarchy (lower rank)
            if class_rank[tgt["class"]] > class_rank[s["class"]]:
                continue
            d_end_to_start = end_pt.distance(Point(tgt["geom"].coords[0]))
            d_end_to_line = end_pt.distance(tgt["geom"])
            d = min(d_end_to_start, d_end_to_line * 1.1)
            if d <= tol_deg:
                cands.append((d, tgt["id"]))

        cands.sort(key=lambda x: x[0])
        for _, tgt_id in cands:
            if not builds_cycle(downstream_map, s["id"], tgt_id):
                downstream_map[s["id"]] = tgt_id
                break

    upstream_map: dict[str, list[str]] = {s["id"]: [] for s in segments}
    for u, v in downstream_map.items():
        if v and v in upstream_map:
            upstream_map[v].append(u)

    reg_features = []
    for s in segments:
        did = downstream_map[s["id"]]
        ups = upstream_map[s["id"]]
        reg_features.append({
            "type": "Feature",
            "geometry": mapping(s["geom"]),
            "properties": {
                "id": s["id"],
                "class": s["class"],
                "drain_num": s["drain_num"],
                "name": s["name"],
                "length_m": s["length_m"],
                "subbasin": s["subbasin"],
                "wards": s["wards"],
                "ward": s["ward"],
                "upstream_ids": ups,
                "downstream_id": did,
                "next": did,  # Alias enabling existing web/js/data.js buildTopology tracing
                "connected_lake_ids": s["connected_lake_ids"],
                "owner_agency": s["owner_agency"],
                "last_inspected": s["last_inspected"],
                "source": s["source"],
                "data_confidence": s["data_confidence"],
            },
        })

    write_geojson(OUT / "drain_registry.geojson", reg_features)

    # Missing roadside drains (only populated if OSM roads were downloaded/cached)
    missing_features = []
    if osm_roads:
        all_drain_union = unary_union([s["geom"] for s in segments]).buffer(meters_to_deg(road_gap_m))
        for w in osm_roads:
            if not w["geom"].intersects(all_drain_union):
                missing_features.append({
                    "type": "Feature",
                    "geometry": mapping(w["geom"]),
                    "properties": {
                        "id": f"GAP_{w['osm_id']}",
                        "name": w["tags"].get("name") or f"Unmapped road {w['osm_id']}",
                        "highway": w["tags"].get("highway") or "road",
                        "label": "data gap, verify, not confirmed",
                        "source": "osm",
                        "data_confidence": "low",
                    },
                })
    write_geojson(OUT / "missing_roadside_drains.geojson", missing_features)

    # Settlements from WorldCover class 50 built-up clusters >= settlement_min_area_ha
    wc_path = SOURCE_DIR / "tif1.tif"
    exp_pts = [shape(f["geometry"]).centroid for f in flood_feats + vuln_feats + bneck_feats]
    exp_rad_deg = meters_to_deg(exp_rad_m)
    settlement_feats = []

    with rasterio.open(wc_path) as wc:
        out_img, out_trans = rio_mask(wc, [mapping(basin_geom)], crop=True)
        built = (out_img[0] == 50).astype(np.uint8)
        labeled, n_comp = label(built)
        # Pixel area in ha (WorldCover 10 m approx at 12.95 N)
        px_deg_x = abs(out_trans.a)
        px_deg_y = abs(out_trans.e)
        px_area_ha = (px_deg_x * 111320.0 * math.cos(math.radians(12.95))) * (px_deg_y * 111320.0) / 10000.0
        min_pixels = max(1, int(math.ceil(min_settle_ha / max(1e-6, px_area_ha))))
        counts = np.bincount(labeled.ravel())
        keep_ids = {cid for cid, cnt in enumerate(counts) if cid > 0 and cnt >= min_pixels}

        if keep_ids:
            # Extract shapes only for kept cluster IDs cleanly
            keep_mask = np.isin(labeled, list(keep_ids))
            masked_lbl = np.where(keep_mask, labeled, 0).astype(np.int32)
            cluster_geoms: dict[int, list] = {}
            for geom_dict, val in shapes(masked_lbl, mask=keep_mask, transform=out_trans):
                cid = int(val)
                if cid in keep_ids:
                    cluster_geoms.setdefault(cid, []).append(shape(geom_dict))

            s_seq = 0
            for cid, glist in sorted(cluster_geoms.items(), key=lambda kv: -counts[kv[0]]):
                poly = unary_union(glist).simplify(0.00035, preserve_topology=True)
                area_ha = round(float(counts[cid]) * px_area_ha, 2)
                if area_ha < min_settle_ha:
                    continue
                s_seq += 1
                centroid = poly.centroid
                ward_name = "not in our data"
                for wn, wg in ward_geoms:
                    if wg.contains(centroid):
                        ward_name = wn
                        break
                buf = poly.buffer(exp_rad_deg)
                exp_cnt = sum(1 for pt in exp_pts if buf.intersects(pt))
                settlement_feats.append({
                    "type": "Feature",
                    "geometry": mapping(poly),
                    "properties": {
                        "id": f"SET_{s_seq:03d}",
                        "name": f"Built-up cluster #{s_seq} ({area_ha:.1f} ha)",
                        "ward": ward_name,
                        "area_ha": area_ha,
                        "exposure_count": int(exp_cnt),
                        "source": "ESA WorldCover 10 m (class 50)",
                        "data_confidence": "derived",
                    },
                })

    write_geojson(OUT / "settlements.geojson", settlement_feats)

    # Generate docs/data_dictionary.md
    DOCS_DIR.mkdir(parents=True, exist_ok=True)
    counts_by_class = {
        k: sum(1 for f in reg_features if f["properties"]["class"] == k)
        for k in ["primary", "secondary", "tertiary_or_roadside"]
    }
    connected_links = sum(1 for f in reg_features if f["properties"]["downstream_id"] is not None)
    lake_links = sum(1 for f in reg_features if f["properties"]["connected_lake_ids"])

    md = f"""# JalaDrishti Drain Registry Data Dictionary (Stage 1)

Auto-generated by `pipeline/build_drain_registry.py`. Do not edit outputs manually.

## Summary Counts (Current Build)
- **Drain registry segments (`web/data/drain_registry.geojson`):** {len(reg_features)} total (`{counts_by_class['primary']}` primary, `{counts_by_class['secondary']}` secondary, `{counts_by_class['tertiary_or_roadside']}` tertiary/roadside)
- **Topology links (`downstream_id != null`):** {connected_links} snapped downstream connections (tolerance `{snap_tol_m} m`, acyclic downhill DAG)
- **Lake-connected segments:** {lake_links} intersecting or within `{lake_tol_m} m` of an existing/lost lake
- **OSM fetch (`data_raw/osm/`):** {osm_info['reason']}
- **Possible missing roadside drains (`web/data/missing_roadside_drains.geojson`):** {len(missing_features)} features (roads > `{road_gap_m} m` from mapped drains; labelled `"data gap, verify, not confirmed"`)
- **Settlements (`web/data/settlements.geojson`):** {len(settlement_feats)} WorldCover class-50 built-up clusters (`>= {min_settle_ha} ha`)

## Stage 1 Placeholder Parameters (`web/data/assumptions.json`)
- `drain_snap_tolerance_m`: `{snap_tol_m} m` *(placeholder: replace with BBMP survey / ward engineer input)*
- `drain_lake_connect_m`: `{lake_tol_m} m` *(placeholder)*
- `road_drain_gap_buffer_m`: `{road_gap_m} m` *(placeholder)*
- `settlement_min_area_ha`: `{min_settle_ha} ha` *(placeholder)*
- `settlement_exposure_radius_m`: `{exp_rad_m} m` *(placeholder)*

## `web/data/drain_registry.geojson` Schema

| Field | Type | Description / Provenance |
| --- | --- | --- |
| `id` | string | Unique segment ID (`P_0001..`, `S_0001..`, `T_0001..`) |
| `class` | string | `primary`, `secondary`, or `tertiary_or_roadside` |
| `drain_num` | string | Municipal drain code if mapped (empty string if missing) |
| `name` | string | Segment name from municipal layer or OSM tag |
| `length_m` | number | Length in metres |
| `subbasin` | integer/null | HydroBASINS L12 ID (`4121591230` Upper / `4121591400` Lower) |
| `wards` | array[string] | Intersecting GBA ward names |
| `ward` | string | Comma-separated display ward summary |
| `upstream_ids` | array[string] | Segment IDs whose downstream endpoints snap to this segment |
| `downstream_id` | string/null | Downhill target segment ID within `{snap_tol_m} m` tolerance |
| `next` | string/null | Compatibility alias for `downstream_id` used by `buildTopology()` |
| `connected_lake_ids` | array[string] | IDs of existing/lost lakes within `{lake_tol_m} m` |
| `owner_agency` | string | Defaults to `"unknown - verify"` (absent from raw datasets) |
| `last_inspected` | null | Always `null` (absent from drain vector layers) |
| `source` | string | Source filename or `"openstreetmap"` |
| `data_confidence` | string | `"medium"` for municipal drain layers, `"low"` for OSM |

## `web/data/settlements.geojson` Schema

| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Unique cluster ID (`SET_001..`) |
| `name` | string | Cluster label and area |
| `ward` | string | Ward containing centroid (`"not in our data"` if outside) |
| `area_ha` | number | Built-up area in hectares (`>= {min_settle_ha} ha`) |
| `exposure_count` | integer | Flood spots + vulnerable spots + bottlenecks within `{exp_rad_m} m` |
| `source` | string | `"ESA WorldCover 10 m (class 50)"` |
| `data_confidence` | string | `"derived"` |
"""
    (DOCS_DIR / "data_dictionary.md").write_text(md, encoding="utf-8")
    return {
        "drain_segments": len(reg_features),
        "counts_by_class": counts_by_class,
        "connected_links": connected_links,
        "lake_links": lake_links,
        "osm_status": osm_info["reason"],
        "missing_roadside_drains": len(missing_features),
        "settlements": len(settlement_feats),
    }


def main():
    summary = build_drain_registry_and_layers()
    print("Stage 1 build summary:", json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
