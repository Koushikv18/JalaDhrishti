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

# --- Study area: Vrishabhavati sub-basin (Arkavathi / Cauvery basin, Bengaluru, Karnataka) ---
BASIN_NAME = "Vrishabhavati"
PARENT_BASIN = "Cauvery (via Arkavathi)"
HYBAS_VRISH_IDS = [4121591230, 4121591400]  # HydroBASINS level-12 sub-basins (285.6 km2)
MOUTH_REACH_ID = 41351251                   # HydroRIVERS reach at the Vrishabhavati outlet

# Vrishabhavati bounds are approx (77.395, 12.859, 77.592, 13.042); keep a small margin for context.
BBOX = (77.37, 12.84, 77.62, 13.06)         # minx, miny, maxx, maxy
CONTEXT_BBOX = (77.25, 12.65, 77.82, 13.20)
SOURCE_DIR = ROOT / "Vrishabhavati-main"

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
