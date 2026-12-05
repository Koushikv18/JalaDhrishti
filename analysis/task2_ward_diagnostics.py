"""Task 2 (Diagnostics & Blockers): Inspect grievance matching, ward areas, and missing inputs."""
import csv
import json
from pathlib import Path

import pandas as pd
from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent
OUT_DIR.mkdir(parents=True, exist_ok=True)
TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True).transform


def main():
    csv_path = ROOT / "Vrishabhavati-main/grievnace.csv"
    df = pd.read_csv(
        csv_path,
        usecols=["Complaint ID", "Category", "Sub Category", "Grievance Date", "Ward Name", "Grievance Status"],
        low_memory=False,
    )
    dt = pd.to_datetime(df["Grievance Date"], errors="coerce")
    print(f"Loaded {csv_path.relative_to(ROOT)} (note: not in mod_extra/): rows={len(df)}")
    print(f"Columns: {list(df.columns)}")
    print(f"Date range: {dt.min()} to {dt.max()}")

    cat = df["Category"].fillna("").astype(str)
    sub = df["Sub Category"].fillna("").astype(str)
    is_w = (
        cat.str.contains("Storm|Lake|Water", case=False)
        | sub.str.contains("drain|stagnation|leakage|lake|SWD|sewage|flood|overflow", case=False)
    )
    gw = df[is_w].copy()
    gw["wkey"] = gw["Ward Name"].fillna("").astype(str).str.strip().str.lower()
    w_water = gw.groupby("wkey").size().to_dict()
    w_total = df.assign(wkey=df["Ward Name"].fillna("").astype(str).str.strip().str.lower()).groupby("wkey").size().to_dict()

    print(f"Water/drain/lake complaints (pipeline rule): {len(gw)} across {len(w_water)} CSV ward names")

    wards_fc = json.loads((ROOT / "web/data/wards.geojson").read_text(encoding="utf-8"))
    wards = wards_fc["features"]
    exact_matches = 0
    stripped_matches = []
    for f in wards:
        p = f["properties"]
        raw = str(p.get("name", ""))
        if raw.strip().lower() in w_water:
            exact_matches += 1
        clean = raw.split(" - ", 1)[1].strip().lower() if " - " in raw else raw.strip().lower()
        if clean in w_water:
            g = shape(f["geometry"])
            if not g.is_valid:
                g = make_valid(g)
            area_km2 = transform(TO_UTM, g).area / 1e6
            stripped_matches.append({
                "ward_id": p.get("ward_id"),
                "name": raw,
                "clean_name": clean,
                "in_vrishabhavati": bool(p.get("in_vrishabhavati")),
                "area_km2": round(area_km2, 3),
                "water_complaints": int(w_water.get(clean, 0)),
                "total_complaints": int(w_total.get(clean, 0)),
            })

    in_v_matches = [r for r in stripped_matches if r["in_vrishabhavati"]]
    print(f"\nweb/data/wards.geojson total features: {len(wards)} (in_vrishabhavati=True: {sum(1 for f in wards if f['properties'].get('in_vrishabhavati'))})")
    print(f"Exact unstripped matches: {exact_matches} (stored water_complaints in wards.geojson are all 0 due to '<id> - ' prefix)")
    print(f"Stripped-prefix matches (all 204): {len(stripped_matches)}")
    print(f"Stripped-prefix matches (in_vrishabhavati=True): {len(in_v_matches)}")
    print("\nMatched in-valley wards (ID, name, area_km2, water_complaints):")
    for r in sorted(in_v_matches, key=lambda x: -x["water_complaints"]):
        print(f"  {r['ward_id']}: {r['name']} | area={r['area_km2']} km2 | water={r['water_complaints']}")

    out_csv = OUT_DIR / "ward_matching_diagnostics.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(stripped_matches[0].keys()))
        w.writeheader()
        w.writerows(sorted(stripped_matches, key=lambda x: (-int(x["in_vrishabhavati"]), -x["water_complaints"])))
    print(f"\nSaved {out_csv.relative_to(ROOT)}")

    casc = json.loads((ROOT / "web/data/cascade.json").read_text(encoding="utf-8"))["nodes"]
    print(f"\ncascade.json keys: {list(casc[0].keys())} (no precomputed ward risk score field)")
    print(f"data_raw/worldpop exists: {(ROOT / 'data_raw/worldpop').exists()}")


if __name__ == "__main__":
    main()
