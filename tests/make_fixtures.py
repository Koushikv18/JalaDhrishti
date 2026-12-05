"""Synthetic stand-in data for testing the web app offline.

NOT real data and never written to web/data/. It follows the schemas in README section 6.3 so the
map layers, the Explorer upstream trace, the droplet journey and the groundwater time-lapse can be
exercised without network access. Usage: python tests/make_fixtures.py <out_dir>
"""
import json, math, random, sys
from pathlib import Path

out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
random.seed(7)
X0, X1, Y0, Y1 = 74.0, 75.85, 15.75, 16.45
fc = lambda feats: {"type": "FeatureCollection", "features": feats}
F = lambda g, p: {"type": "Feature", "geometry": g, "properties": p}
Pt = lambda x, y: {"type": "Point", "coordinates": [x, y]}
def w(name, obj): (out / name).write_text(json.dumps(obj, separators=(",", ":")))

# Basin outline and a 3x3 grid of watersheds draining west -> east, then north-south into the mouth column.
box = lambda a, b, c, d: {"type": "Polygon", "coordinates": [[[a, b], [c, b], [c, d], [a, d], [a, b]]]}
w("basin.geojson", fc([F(box(X0, Y0, X1, Y1), {"name": "Ghataprabha (fixture)"})]))
cols, rows = 3, 3; dx, dy = (X1 - X0) / cols, (Y1 - Y0) / rows
ws = []
for r in range(rows):
    for c in range(cols):
        wid = 100 + r * cols + c
        nxt = wid + 1 if c < cols - 1 else (wid + cols if r < rows - 1 else 0)
        ws.append(F(box(X0 + c * dx, Y1 - (r + 1) * dy, X0 + (c + 1) * dx, Y1 - r * dy),
                    {"id": wid, "pfaf": 4536660000 + wid, "area_km2": 960.0, "next": nxt, "sub": 1}))
w("watersheds.geojson", fc(ws))

# River tree: a main stem along the middle row plus tributaries joining from north and south.
rivers, rid = [], 1000
def reach(coords, nxt, ws_id, order):
    global rid; rid += 1
    rivers.append(F({"type": "LineString", "coordinates": coords}, {"id": rid, "next": nxt, "ord": order, "ws": ws_id,
        "len_km": 5.0, "catch_km2": 40.0, "name": None}))
    return rid
mid = (Y0 + Y1) / 2; N = 24
main_ids = []
for k in reversed(range(N)):  # build downstream-first so `next` is known
    x_a, x_b = X0 + (X1 - X0) * k / N, X0 + (X1 - X0) * (k + 1) / N
    wcol = min(cols - 1, int((x_a - X0) / dx)); ws_id = 100 + 1 * cols + wcol
    main_ids.insert(0, reach([[x_a, mid + 0.02 * math.sin(k)], [x_b, mid + 0.02 * math.sin(k + 1)]], main_ids[0] if main_ids else 0, ws_id, 5))
for k in range(2, N, 3):
    for sign in (1, -1):
        prev, n_t = main_ids[k], 4
        ids = []
        for t in range(n_t):
            x = X0 + (X1 - X0) * k / N + 0.01 * t
            y_a, y_b = mid + sign * 0.06 * (t + 1), mid + sign * 0.06 * t
            ids.insert(0, reach([[x, y_a], [x, y_b]], ids[0] if ids else prev, 100 + (0 if sign > 0 else 2) * cols + min(cols - 1, int((x - X0) / dx)), 2))
for i, f in enumerate(rivers):
    p = f["properties"]; p["up_km2"] = 40.0 * (1 + (len(rivers) - i) % 17); p["to_mouth_km"] = round(5.0 * (len(rivers) - i) % 150, 1); p["q_mod"] = round(0.5 + (i % 9) * 3.1, 2)
w("rivers.geojson", fc(rivers))
# Main-stem name so search/cards have something to show.
zon = {str(100 + i): {"area_km2": 960.0, "elev": {"mean": 600 + 40 * i, "min": 500 + 40 * i, "max": 700 + 40 * i}, "slope": 3.1,
       "lc": {"40": 0.55, "10": 0.2, "50": 0.1}, "rain": {"normal": 700 + 80 * (8 - i), "annual": [700] * 35}, "pop": 20000 + 1000 * i} for i in range(9)}
w("zonal.json", {"years": [1991, 2025], "normal": [1991, 2020], "watersheds": zon})

# Story: journey path = main stem; profile falls monotonically.
path = [[X0 + (X1 - X0) * k / 60, mid + 0.02 * math.sin(k / 2.5)] for k in range(61)]
km = [round(276 * k / 60, 2) for k in range(61)]
prof = [[km[k], round(1040 - 295 * (k / 60) ** 0.7)] for k in range(61)]
stop = lambda key, title, k: {"key": key, "title": title, "sub": "fixture", "lon": path[k][0], "lat": path[k][1], "km": km[k], "elev": prof[k][1], "i": k}
gw_years = list(range(2000, 2026)); wells = {}; coords = {}
for n in range(14):
    code = f"W{n:02d}"; base = 8 + n * 1.6; wells[code] = [None if (n + y) % 7 == 0 else round(base + 0.35 * (y - 2000) * (0.5 + n % 3 * 0.3), 2) for y in gw_years]
    coords[code] = [X0 + 0.1 + (n % 7) * 0.25, Y0 + 0.1 + (n // 7) * 0.4]
med = [round(sorted(v for v in (row[i] for row in wells.values()) if v is not None)[len([1 for row in wells.values() if row[i] is not None]) // 2], 2) for i in range(len(gw_years))]
w("story.json", {"landmarks": {}, "journey": {"path": path, "km": km, "profile": prof, "length_km": 276.0, "drop_m": 295,
    "stops": [{"key": "source", "title": "Headwaters", "sub": "fixture", "lon": path[0][0], "lat": path[0][1], "km": 0.0, "elev": 1040, "i": 0},
              stop("hidkal", "Hidkal reservoir", 15), stop("gokak", "Gokak · Lolsur gauge", 30), stop("mudhol", "Mudhol", 45),
              {"key": "krishna", "title": "Krishna confluence", "sub": "fixture", "lon": path[-1][0], "lat": path[-1][1], "km": 276.0, "elev": 745, "i": 60}]},
    "to_sea": {"path": [[X1, mid], [76.5, 16.0], [78.0, 16.2], [80.5, 16.1]], "length_km": 854, "end": [80.5, 16.1], "reaches": 120},
    "gw": {"years": [2000, 2025], "wells": wells, "coords": coords, "median": med}})
w("groundwater.geojson", fc([F(Pt(*coords[c]), {"code": c, "block": f"Block {c}", "trend_m_yr": round(-0.3 + 0.07 * i, 3), "latest": 20}) for i, c in enumerate(coords)]))
w("reservoirs.geojson", fc([F(Pt(*path[15]), {"name": "Hidkal", "slug": "hidkal", "latest_pct": 63.4, "latest_gross": 31.2})]))
w("discharge.geojson", fc([F(Pt(*path[30]), {"code": "Q1", "name": "Lolsur", "mean_q": 41.7, "note": None})]))
print("fixtures written to", out)
