"""Context layers: OSM water infrastructure, industry and settlements; district / taluk boundaries.

Outputs (web/data):
  canals.geojson, waterbodies.geojson, dams.geojson, industry.geojson, settlements.geojson
  districts.geojson, taluks.geojson   (geoBoundaries gbOpen ADM2 / ADM3)
"""
import requests
from pyproj import Geod
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, shape
from shapely.ops import linemerge, polygonize, unary_union
from shapely.strtree import STRtree

from common import BBOX, OUT, RAW, UA, WORK, feature, read_json, write_geojson

GEOD = Geod(ellps="WGS84")
zones = read_json(WORK / "zones.json")
basin = shape(zones["basin"])
near_basin = basin.buffer(0.03)  # ~3 km margin
ws_ids = list(zones["watersheds"])
ws_tree = STRtree([shape(g) for g in zones["watersheds"].values()])

rivers = read_json(OUT / "rivers.geojson")["features"]
major = [shape(f["geometry"]) for f in rivers if f["properties"]["ord"] >= 3]
river_tree = STRtree(major)


def ws_of(geom):
    hits = ws_tree.query(geom.representative_point(), predicate="intersects")
    return int(ws_ids[hits[0]]) if len(hits) else None


def area_ha(geom):
    return abs(GEOD.geometry_area_perimeter(geom)[0]) / 1e4


def dist_to_river_km(geom):
    p = geom.representative_point()
    idx = river_tree.query_nearest(p)
    seg = major[idx[0]]
    q = seg.interpolate(seg.project(p))
    return round(GEOD.inv(p.x, p.y, q.x, q.y)[2] / 1000, 2)


def osm_geom(el):
    """Shapely geometry for an Overpass element returned with `out geom`."""
    if el["type"] == "node":
        return Point(el["lon"], el["lat"])
    if el["type"] == "way":
        pts = [(p["lon"], p["lat"]) for p in el.get("geometry", [])]
        if len(pts) >= 4 and pts[0] == pts[-1]:
            return Polygon(pts)
        return LineString(pts) if len(pts) >= 2 else None
    if el["type"] == "relation":
        outer, inner = [], []
        for m in el.get("members", []):
            if m.get("type") != "way" or "geometry" not in m:
                continue
            ls = LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
            (inner if m.get("role") == "inner" else outer).append(ls)
        polys = list(polygonize(linemerge(outer))) if outer else []
        holes = list(polygonize(linemerge(inner))) if inner else []
        if not polys:
            return None
        g = unary_union(polys)
        if holes:
            g = g.difference(unary_union(holes))
        return g
    return None


def name_of(tags):
    return tags.get("name:en") or tags.get("name")


def elements(name):
    return read_json(RAW / "osm" / f"{name}.json")["elements"]


def canals():
    feats = []
    for el in elements("waterways"):
        t = el.get("tags", {})
        if t.get("waterway") != "canal":
            continue
        g = osm_geom(el)
        if g is None or not g.intersects(near_basin):
            continue
        feats.append(feature(g.simplify(0.0001), {"name": name_of(t), "osm": f"way/{el['id']}"}))
    write_geojson(OUT / "canals.geojson", feats, {"source": "OpenStreetMap (waterway=canal)"})


def waterbodies():
    feats = []
    for el in elements("waterbodies"):
        t = el.get("tags", {})
        g = osm_geom(el)
        if g is None or g.geom_type not in ("Polygon", "MultiPolygon") or not g.is_valid or not g.intersects(near_basin):
            continue
        a = area_ha(g)
        if a < 2:
            continue
        kind = t.get("water") or ("reservoir" if t.get("landuse") == "reservoir" else "lake")
        if kind == "river":
            continue
        feats.append(feature(g.simplify(0.00015), {"name": name_of(t), "kind": kind, "area_ha": round(a, 1),
                                                   "ws": ws_of(g), "osm": f"{el['type']}/{el['id']}"}))
    write_geojson(OUT / "waterbodies.geojson", feats, {"source": "OpenStreetMap (natural=water, landuse=reservoir)",
                                                       "note": "polygons >= 2 ha; small tanks are incomplete in OSM"})


def dams():
    feats = []
    for el in elements("dams"):
        t = el.get("tags", {})
        g = osm_geom(el)
        if g is None:
            continue
        p = g.representative_point() if g.geom_type != "Point" else g
        if not near_basin.contains(p):
            continue
        feats.append(feature(p, {"name": name_of(t), "kind": t.get("waterway") or t.get("man_made"),
                                 "ws": ws_of(p), "osm": f"{el['type']}/{el['id']}"}))
    write_geojson(OUT / "dams.geojson", feats, {"source": "OpenStreetMap (waterway=dam|weir, man_made=dam)"})


def industry():
    feats = []
    for el in elements("industry"):
        t = el.get("tags", {})
        g = osm_geom(el)
        if g is None:
            continue
        p = g.representative_point()
        if not basin.contains(p):
            continue
        poly = g.geom_type in ("Polygon", "MultiPolygon")
        props = {"name": name_of(t), "kind": t.get("industrial") or t.get("product") or t.get("man_made")
                 or t.get("landuse"), "area_ha": round(area_ha(g), 1) if poly else None,
                 "river_km": dist_to_river_km(g), "ws": ws_of(p), "osm": f"{el['type']}/{el['id']}"}
        feats.append(feature(p, props))  # points keep the layer light; area is in the attributes
    write_geojson(OUT / "industry.geojson", feats, {
        "source": "OpenStreetMap (landuse=industrial, man_made=works)",
        "note": "Mapped industrial sites only; presence does not indicate water withdrawal or discharge."})


def settlements():
    feats = []
    for el in elements("places"):
        t = el.get("tags", {})
        p = Point(el["lon"], el["lat"])
        if not near_basin.contains(p) or not name_of(t):
            continue
        pop = t.get("population")
        feats.append(feature(p, {"name": name_of(t), "place": t.get("place"),
                                 "population": int(pop) if pop and pop.isdigit() else None,
                                 "in_basin": basin.contains(p), "ws": ws_of(p)}))
    write_geojson(OUT / "settlements.geojson", feats, {"source": "OpenStreetMap (place=city|town|village)"})


def admin():
    view = Polygon.from_bounds(*BBOX)
    for level, name, out in (("ADM2", "District", "districts"), ("ADM3", "Taluk / sub-district", "taluks")):
        path = RAW / "geoboundaries" / f"geoBoundaries-IND-{level}_simplified.geojson"
        if not path.exists():
            path.parent.mkdir(parents=True, exist_ok=True)
            url = ("https://github.com/wmgeolab/geoBoundaries/raw/main/releaseData/gbOpen/IND/"
                   f"{level}/geoBoundaries-IND-{level}_simplified.geojson")
            r = requests.get(url, headers={"User-Agent": UA}, timeout=600)
            r.raise_for_status()
            path.write_bytes(r.content)
        feats = []
        for f in read_json(path)["features"]:
            g = shape(f["geometry"])
            if not g.intersects(view):
                continue
            g = g.intersection(view.buffer(0.2))
            if isinstance(g, (Polygon, MultiPolygon)) and not g.is_empty:
                feats.append(feature(g.simplify(0.0005), {"name": f["properties"].get("shapeName"), "level": name}))
        write_geojson(OUT / f"{out}.geojson", feats, {"source": f"geoBoundaries gbOpen IND {level}"})


if __name__ == "__main__":
    for step in (canals, waterbodies, dams, industry, settlements, admin):
        print(step.__name__)
        step()
