"""Data for the guided "Water Journey": landmarks, the river path with its elevation profile,
the Krishna's route to the sea, and a pre-monsoon groundwater time-lapse.

Output: web/data/story.json
"""
from collections import defaultdict

import numpy as np
import shapefile
from pyproj import Geod
from rasterio.features import rasterize
from rasterio.transform import from_bounds
from shapely.geometry import LineString, Point, shape

from common import BBOX, MOUTH_REACH_ID, OUT, RAW, WORK, read_json, write_json

GEOD = Geod(ellps="WGS84")
RES = 1 / 1200
W = int(round((BBOX[2] - BBOX[0]) / RES))
H = int(round((BBOX[3] - BBOX[1]) / RES))
T = from_bounds(*BBOX, W, H)

dem = np.load(RAW / "rasters" / "dem_3s.npy")
basin = shape(read_json(WORK / "zones.json")["basin"])
inside = rasterize([(basin, 1)], out_shape=(H, W), transform=T, fill=0, dtype="uint8").astype(bool)
places = [(el["tags"]["name"], el["tags"].get("place"), Point(el["lon"], el["lat"]))
          for el in read_json(RAW / "osm" / "places.json")["elements"] if el.get("tags", {}).get("name")]


def rc_to_lonlat(r, c):
    return BBOX[0] + (c + 0.5) * RES, BBOX[3] - (r + 0.5) * RES


def elev_at(lon, lat):
    c, r = int((lon - BBOX[0]) / RES), int((BBOX[3] - lat) / RES)
    return float(dem[min(max(r, 0), H - 1), min(max(c, 0), W - 1)])


def km_between(a, b):
    return GEOD.inv(a[0], a[1], b[0], b[1])[2] / 1000


def nearest_place(lon, lat, kinds=("town", "city", "village")):
    p = Point(lon, lat)
    name, _, q = min((x for x in places if x[1] in kinds), key=lambda x: x[2].distance(p))
    return name, round(km_between((lon, lat), (q.x, q.y)), 1)


def landmark(kind, title, lon, lat, note=""):
    place, dist = nearest_place(lon, lat)
    return {"kind": kind, "title": title, "lon": round(lon, 5), "lat": round(lat, 5),
            "elev": round(elev_at(lon, lat)), "place": place, "place_km": dist, "note": note}


def landmarks():
    z = np.where(inside, dem, np.nan)
    r, c = np.unravel_index(np.nanargmax(z), z.shape)
    hi = landmark("high", "Highest point", *rc_to_lonlat(r, c))
    r, c = np.unravel_index(np.nanargmin(z), z.shape)
    lo = landmark("low", "Lowest point", *rc_to_lonlat(r, c))
    # The watershed divide is the basin outline; mark its highest stretch.
    ring = np.array(basin.exterior.coords)
    ev = np.array([elev_at(x, y) for x, y in ring])
    i = int(np.argmax(ev))
    divide = landmark("divide", "Watershed divide", ring[i][0], ring[i][1],
                      "Rain on one side flows into the Ghataprabha, on the other side away from it")
    return {"high": hi, "low": lo, "divide": divide}


def journey():
    rivers = {f["properties"]["id"]: f for f in read_json(OUT / "rivers.geojson")["features"]}
    subs = {f["properties"]["pfaf"]: f["properties"]["id"] for f in read_json(OUT / "subbasins.geojson")["features"]}
    ws_sub = {f["properties"]["id"]: f["properties"]["sub"] for f in read_json(OUT / "watersheds.geojson")["features"]}
    upper = subs[45366608]  # Upper Ghataprabha catchment (the river's namesake headwaters)
    cand = [f for f in rivers.values() if ws_sub.get(f["properties"]["ws"]) == upper]
    start = max(cand, key=lambda f: f["properties"]["to_mouth_km"])
    ids, cur = [], start["properties"]["id"]
    while cur:
        ids.append(cur)
        cur = rivers[cur]["properties"]["next"]
    coords = []
    for i in ids:
        cs = rivers[i]["geometry"]["coordinates"]
        coords.extend(cs if not coords else cs[1:])
    # Cumulative distance and elevation (minimum of a small window, to sit in the channel not on banks).
    dist = [0.0]
    for a, b in zip(coords[:-1], coords[1:]):
        dist.append(dist[-1] + km_between(a, b))
    elev = []
    for lon, lat in coords:
        cc, rr = int((lon - BBOX[0]) / RES), int((BBOX[3] - lat) / RES)
        elev.append(float(np.nanmin(dem[max(rr - 1, 0):rr + 2, max(cc - 1, 0):cc + 2])))
    elev = np.minimum.accumulate(np.array(elev))  # water only flows downhill along the channel
    total = dist[-1]

    def stop(key, title, sub, lon, lat):
        line = LineString(coords)
        d = line.project(Point(lon, lat))
        p = line.interpolate(d)
        i = int(np.argmin([(x - p.x) ** 2 + (y - p.y) ** 2 for x, y in coords]))
        return {"key": key, "title": title, "sub": sub, "lon": round(coords[i][0], 5), "lat": round(coords[i][1], 5),
                "km": round(dist[i], 1), "elev": round(float(elev[i])), "i": i,
                "off_km": round(km_between((lon, lat), coords[i]), 1)}

    src_place, _ = nearest_place(*coords[0])
    stops = [
        {"key": "source", "title": "Headwaters", "sub": f"Western Ghats, near {src_place}",
         "lon": round(coords[0][0], 5), "lat": round(coords[0][1], 5), "km": 0.0, "elev": round(float(elev[0])), "i": 0},
        stop("hidkal", "Hidkal reservoir", "Stored, then released to canals and the river", 74.642, 16.1445),
        stop("gokak", "Gokak · Lolsur gauge", "River flow is measured here", 74.8326, 16.1794),
        stop("mudhol", "Mudhol", "The river crosses the eastern plains", 75.2773, 16.3417),
        {"key": "krishna", "title": "Krishna confluence", "sub": "The Ghataprabha joins the Krishna",
         "lon": round(coords[-1][0], 5), "lat": round(coords[-1][1], 5), "km": round(total, 1),
         "elev": round(float(elev[-1])), "i": len(coords) - 1},
    ]
    stops = [s for s in stops if s.get("off_km", 0) < 6]

    # Down-sample the profile for the chart.
    step = max(1, len(coords) // 240)
    prof = [[round(dist[i], 2), round(float(elev[i]))] for i in range(0, len(coords), step)]
    if prof[-1][0] != round(total, 2):
        prof.append([round(total, 2), round(float(elev[-1]))])
    return {"path": [[round(x, 5), round(y, 5)] for x, y in coords], "km": [round(d, 2) for d in dist],
            "profile": prof, "length_km": round(total, 1), "drop_m": round(float(elev[0] - elev[-1])), "stops": stops}


def to_sea():
    """Follow HydroRIVERS NEXT_DOWN from the Ghataprabha mouth until the Krishna reaches the ocean."""
    r = shapefile.Reader(str(RAW / "hydrosheds" / "HydroRIVERS_v10_as_shp" / "HydroRIVERS_v10_as.shp"))
    recs = {}
    for sr in r.iterShapeRecords(bbox=[73.5, 14.0, 81.6, 18.5]):
        d = sr.record.as_dict()
        if d["UPLAND_SKM"] >= 8000:
            recs[d["HYRIV_ID"]] = (d, sr.shape.points)
    cur = recs[MOUTH_REACH_ID][0]["NEXT_DOWN"]
    coords, n = [], 0
    while cur and cur in recs:
        d, pts = recs[cur]
        coords.extend(pts if not coords else pts[1:])
        cur, n = d["NEXT_DOWN"], n + 1
    line = LineString(coords).simplify(0.01)
    length = sum(km_between(a, b) for a, b in zip(coords[:-1], coords[1:]))
    end = coords[-1]
    return {"path": [[round(x, 4), round(y, 4)] for x, y in line.coords], "length_km": round(length),
            "end": [round(end[0], 3), round(end[1], 3)], "reaches": n}


def groundwater_timelapse():
    """Pre-monsoon (April-June, latest reading) depth to water per well per year."""
    gw = read_json(OUT / "groundwater.geojson")["features"]
    years = list(range(2000, 2026))
    table, coords = {}, {}
    for f in gw:
        code = f["properties"]["code"]
        d = read_json(OUT / "gw" / f"{code}.json")
        per = defaultdict(list)
        for iso, v in zip(d["dates"], d["level"]):
            y, m = int(iso[:4]), int(iso[5:7])
            if 4 <= m <= 6 and v is not None:
                per[y].append(v)
        row = [round(float(np.mean(per[y])), 2) if per.get(y) else None for y in years]
        if sum(v is not None for v in row) >= 3:
            table[code] = row
            coords[code] = f["geometry"]["coordinates"]
    med = []
    for i in range(len(years)):
        vals = [row[i] for row in table.values() if row[i] is not None]
        med.append(round(float(np.median(vals)), 2) if len(vals) >= 10 else None)
    return {"years": [years[0], years[-1]], "wells": table, "coords": coords, "median": med}


if __name__ == "__main__":
    out = {"landmarks": landmarks(), "journey": journey(), "to_sea": to_sea(), "gw": groundwater_timelapse()}
    j = out["journey"]
    print(f"  journey {j['length_km']} km, drop {j['drop_m']} m, stops {[s['key'] for s in j['stops']]}")
    print(f"  to sea {out['to_sea']['length_km']} km, ends {out['to_sea']['end']}")
    print(f"  landmarks { {k: (v['elev'], v['place']) for k, v in out['landmarks'].items()} }")
    print(f"  gw wells in time-lapse {len(out['gw']['wells'])}")
    write_json(OUT / "story.json", out)
