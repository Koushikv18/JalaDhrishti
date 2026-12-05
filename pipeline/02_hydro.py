"""Basins, sub-basins, watersheds and the river network from HydroSHEDS.

Outputs (web/data):
  basin.geojson            Ghataprabha outline (HydroBASINS L7)
  basins_context.geojson   neighbouring L7 catchments
  subbasins.geojson        HydroBASINS L8 units inside the Ghataprabha (named after their main OSM river)
  watersheds.geojson       HydroBASINS L10 units (with NEXT_DOWN topology for upstream tracing)
  rivers.geojson           HydroRIVERS reaches draining to the Ghataprabha mouth (NEXT_DOWN topology)
  rivers_context.geojson   large rivers outside the basin (Krishna main stem, Malaprabha, ...)
"""
from collections import Counter, defaultdict

import shapefile
from shapely.geometry import LineString, shape
from shapely.strtree import STRtree

from common import (BASIN_NAME, CONTEXT_BBOX, HYBAS_L7_ID, HYBAS_PFAF_PREFIX, MOUTH_REACH_ID,
                    OUT, RAW, WORK, feature, read_json, write_geojson, write_json)

HS = RAW / "hydrosheds"


def in_bbox(b, bb=CONTEXT_BBOX):
    return not (b[2] < bb[0] or b[0] > bb[2] or b[3] < bb[1] or b[1] > bb[3])


def load_basins(level):
    r = shapefile.Reader(str(HS / f"hybas_as_lev{level}_v1c.shp"))
    out = {}
    for sr in r.iterShapeRecords():
        if in_bbox(sr.shape.bbox):
            d = sr.record.as_dict()
            d["geom"] = shape(sr.shape.__geo_interface__)
            out[d["HYBAS_ID"]] = d
    return out


def load_rivers():
    r = shapefile.Reader(str(HS / "HydroRIVERS_v10_as_shp" / "HydroRIVERS_v10_as.shp"))
    out = {}
    for sr in r.iterShapeRecords(bbox=list(CONTEXT_BBOX)):
        d = sr.record.as_dict()
        d["geom"] = LineString(sr.shape.points)
        out[d["HYRIV_ID"]] = d
    return out


def upstream(ids_next_down, start):
    """All ids whose downstream path passes through `start` (inclusive)."""
    children = defaultdict(list)
    for i, nd in ids_next_down.items():
        children[nd].append(i)
    seen, stack = set(), [start]
    while stack:
        cur = stack.pop()
        if cur in seen:
            continue
        seen.add(cur)
        stack.extend(children.get(cur, []))
    return seen


def osm_river_names():
    """Named OSM river/canal lines, used to label HydroRIVERS reaches and sub-basins."""
    data = read_json(RAW / "osm" / "waterways.json")
    lines = []
    for el in data["elements"]:
        name = el.get("tags", {}).get("name:en") or el.get("tags", {}).get("name")
        if el.get("tags", {}).get("waterway") != "river" or not name or "geometry" not in el:
            continue
        coords = [(p["lon"], p["lat"]) for p in el["geometry"]]
        if len(coords) > 1:
            lines.append((name.strip(), LineString(coords)))
    return lines


def main():
    print("Loading HydroBASINS ...")
    l7, l8, l10 = load_basins("07"), load_basins("08"), load_basins("10")
    basin = l7[HYBAS_L7_ID]
    basin_geom = basin["geom"]

    write_geojson(OUT / "basin.geojson", [feature(basin_geom.simplify(0.0005), {
        "name": BASIN_NAME, "hybas_id": HYBAS_L7_ID, "pfaf": basin["PFAF_ID"],
        "area_km2": basin["SUB_AREA"], "source": "HydroBASINS v1c level 7"})])

    ctx = []
    for u in l7.values():
        if u["HYBAS_ID"] == HYBAS_L7_ID:
            continue
        ctx.append(feature(u["geom"].simplify(0.002), {
            "hybas_id": u["HYBAS_ID"], "pfaf": u["PFAF_ID"], "area_km2": u["SUB_AREA"],
            "up_area_km2": u["UP_AREA"]}))
    write_geojson(OUT / "basins_context.geojson", ctx)

    print("Loading HydroRIVERS ...")
    rivers = load_rivers()
    up_ids = upstream({k: v["NEXT_DOWN"] for k, v in rivers.items()}, MOUTH_REACH_ID)
    mouth = rivers[MOUTH_REACH_ID]
    print(f"  {len(up_ids)} reaches drain to the mouth (upland {mouth['UPLAND_SKM']} km2)")

    # Label reaches with the nearest named OSM river (within ~600 m along most of the reach).
    named = osm_river_names()
    tree = STRtree([g for _, g in named])

    def reach_name(geom):
        votes = Counter()
        for pt in [geom.interpolate(f, normalized=True) for f in (0.2, 0.5, 0.8)]:
            idx = tree.query_nearest(pt, max_distance=0.006)
            if len(idx):
                votes[named[idx[0]][0]] += 1
        if votes:
            name, n = votes.most_common(1)[0]
            if n >= 2:
                return name
        return None

    # Assign each reach to the L10 watershed containing its midpoint.
    ws_units = {k: v for k, v in l10.items() if str(v["PFAF_ID"]).startswith(HYBAS_PFAF_PREFIX)}
    ws_ids = list(ws_units)
    ws_tree = STRtree([ws_units[i]["geom"] for i in ws_ids])

    def containing_ws(pt):
        for idx in ws_tree.query(pt, predicate="intersects"):
            return ws_ids[idx]
        return None

    river_feats, reach_ws = [], {}
    for rid in up_ids:
        r = rivers[rid]
        g = r["geom"]
        ws = containing_ws(g.interpolate(0.5, normalized=True))
        reach_ws[rid] = ws
        river_feats.append(feature(g, {
            "id": rid,
            "next": r["NEXT_DOWN"] if r["NEXT_DOWN"] in up_ids else 0,
            "ord": r["ORD_STRA"],
            "up_km2": r["UPLAND_SKM"],
            "catch_km2": r["CATCH_SKM"],
            "len_km": r["LENGTH_KM"],
            "to_mouth_km": round(r["DIST_DN_KM"] - mouth["DIST_DN_KM"] + mouth["LENGTH_KM"], 1),
            "q_mod": r["DIS_AV_CMS"],
            "ws": ws,
            "name": reach_name(g) if r["ORD_STRA"] >= 3 else None,
        }))
    # Propagate names downstream along reaches that join a named reach of the same river? Keep raw votes;
    # then fill gaps: an unnamed reach between two reaches of the same name inherits it.
    by_id = {f["properties"]["id"]: f["properties"] for f in river_feats}
    for p in by_id.values():
        if p["name"] is None and p["next"] in by_id:
            dn = by_id[p["next"]]["name"]
            ups = [q["name"] for q in by_id.values() if q["next"] == p["id"] and q["name"]]
            if dn and dn in ups:
                p["name"] = dn
    write_geojson(OUT / "rivers.geojson", river_feats, {
        "source": "HydroRIVERS v1.0", "mouth_reach": MOUTH_REACH_ID,
        "note": "q_mod is long-term average discharge modelled by HydroSHEDS (WaterGAP), not observed."})

    ctx_rivers = []
    for rid, r in rivers.items():
        if rid in up_ids or r["UPLAND_SKM"] < 1500:
            continue
        ctx_rivers.append(feature(r["geom"], {"id": rid, "ord": r["ORD_STRA"], "up_km2": r["UPLAND_SKM"],
                                              "name": reach_name(r["geom"])}))
    write_geojson(OUT / "rivers_context.geojson", ctx_rivers)

    # Sub-basins (L8): name after the river with the most reach length inside.
    sub_units = {k: v for k, v in l8.items() if str(v["PFAF_ID"]).startswith(HYBAS_PFAF_PREFIX)}
    sub_tree_ids = list(sub_units)
    sub_tree = STRtree([sub_units[i]["geom"] for i in sub_tree_ids])
    ws_parent = {}
    for wid, w in ws_units.items():
        rp = w["geom"].representative_point()
        for idx in sub_tree.query(rp, predicate="intersects"):
            ws_parent[wid] = sub_tree_ids[idx]
    sub_len = defaultdict(Counter)
    for f in river_feats:
        p = f["properties"]
        if p["name"] and p["ws"] in ws_parent:
            sub_len[ws_parent[p["ws"]]][p["name"]] += p["len_km"]
    towns = [(el["tags"]["name"], shape({"type": "Point", "coordinates": [el["lon"], el["lat"]]}))
             for el in read_json(RAW / "osm" / "places.json")["elements"]
             if el.get("tags", {}).get("place") in ("town", "city") and el["tags"].get("name")]

    def nearest_town(geom):
        c = geom.representative_point()
        inside = [(n, p) for n, p in towns if geom.contains(p)]
        return min(inside or towns, key=lambda t: t[1].distance(c))[0]

    sub_feats = []
    for sid, s in sorted(sub_units.items(), key=lambda kv: kv[1]["PFAF_ID"]):
        pf = str(s["PFAF_ID"])
        river = sub_len[sid].most_common(1)[0][0] if sub_len[sid] else None
        digit = int(pf[-1])
        # Pfafstetter: even digits are the four largest tributaries, odd digits main-stem interbasins,
        # 9 the headwater. HydroSHEDS treats the Hiranyakeshi as the main stem (larger upstream area).
        kind = "tributary" if digit % 2 == 0 else ("headwater" if digit == 9 else "main-stem interbasin")
        town = nearest_town(s["geom"])
        if town == BASIN_NAME:
            town = f"{town} town"
        if digit == 1:
            label = f"Lower {BASIN_NAME} (to Krishna confluence)"
        elif kind == "main-stem interbasin":
            label = f"{BASIN_NAME} main stem near {town} ({digit})"
        elif river == BASIN_NAME:
            label = f"Upper {BASIN_NAME} catchment"
        elif river:
            label = f"{river.replace(' River', '')} catchment"
        else:
            label = f"Tributary catchment near {town} ({digit})"
        lp = s["geom"].representative_point()
        sub_feats.append(feature(s["geom"].simplify(0.0005), {
            "id": sid, "pfaf": s["PFAF_ID"], "name": label, "river": river, "kind": kind,
            "lx": round(lp.x, 4), "ly": round(lp.y, 4),
            "area_km2": s["SUB_AREA"], "up_area_km2": s["UP_AREA"],
            "next": s["NEXT_DOWN"] if s["NEXT_DOWN"] in sub_units else 0}))
    write_geojson(OUT / "subbasins.geojson", sub_feats)

    ws_feats = []
    for wid, w in sorted(ws_units.items(), key=lambda kv: kv[1]["PFAF_ID"]):
        ws_feats.append(feature(w["geom"].simplify(0.0005), {
            "id": wid, "pfaf": w["PFAF_ID"], "area_km2": w["SUB_AREA"], "up_area_km2": w["UP_AREA"],
            "next": w["NEXT_DOWN"] if w["NEXT_DOWN"] in ws_units else 0, "sub": ws_parent.get(wid)}))
    write_geojson(OUT / "watersheds.geojson", ws_feats)

    # Watershed polygons in full resolution for raster zonal statistics in later steps.
    write_json(WORK / "zones.json", {
        "basin": basin_geom.__geo_interface__,
        "watersheds": {str(k): v["geom"].__geo_interface__ for k, v in ws_units.items()},
        "subbasins": {str(k): v["geom"].__geo_interface__ for k, v in sub_units.items()},
        "ws_parent": {str(k): v for k, v in ws_parent.items()},
    })


if __name__ == "__main__":
    main()
