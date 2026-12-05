"""Shared paths, study-area constants and small helpers for the JalaDrishti data pipeline."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = Path(os.environ.get("JALA_RAW_DIR", ROOT / "data_raw"))
OUT = ROOT / "web" / "data"
INPUTS = ROOT / "Inputs"
WORK = RAW / "_work"  # intermediate products shared between steps

for d in (RAW, OUT, WORK):
    d.mkdir(parents=True, exist_ok=True)

# --- Study area: Ghataprabha sub-basin of the Krishna (KWRIS BasinID=7, SubbasinID=225) ---
BASIN_NAME = "Ghataprabha"
PARENT_BASIN = "Krishna"
KWRIS_BASIN_ID, KWRIS_SUBBASIN_ID = 7, 225
HYBAS_L7_ID = 4071097210      # HydroBASINS level-7 unit == whole Ghataprabha catchment (8,661 km2)
HYBAS_PFAF_PREFIX = "4536660"  # Pfafstetter code of that unit; nested L8/L10 units start with it
MOUTH_REACH_ID = 41285550      # HydroRIVERS reach just upstream of the Krishna confluence

# Basin bounds are (73.999, 15.741, 75.850, 16.454); keep a margin for context layers.
BBOX = (73.80, 15.55, 76.05, 16.65)        # minx, miny, maxx, maxy
CONTEXT_BBOX = (73.40, 15.00, 76.80, 17.20)  # wider window for neighbouring basins / Krishna main stem

UA = "JalaDrishti-hackathon/0.1 (sub-basin explorer)"


def rnd(coords, nd=5):
    """Recursively round coordinate arrays to keep GeoJSON small (5 dp ~ 1 m)."""
    if isinstance(coords, (int, float)):
        return round(coords, nd)
    return [rnd(c, nd) for c in coords]


def feature(geom, props):
    g = geom if isinstance(geom, dict) else geom.__geo_interface__
    g = {"type": g["type"], "coordinates": rnd(json.loads(json.dumps(g["coordinates"])))}
    return {"type": "Feature", "geometry": g, "properties": props}


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w") as f:
        json.dump(obj, f, separators=(",", ":"), allow_nan=False)
    print(f"  wrote {path.relative_to(ROOT)} ({path.stat().st_size / 1024:.0f} KB)")


def write_geojson(path, features, meta=None):
    fc = {"type": "FeatureCollection", "features": features}
    if meta:
        fc["metadata"] = meta
    write_json(path, fc)


def read_json(path):
    with open(path) as f:
        return json.load(f)
