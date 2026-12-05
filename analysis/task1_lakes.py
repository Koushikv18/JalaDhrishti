"""Task 1: Verify lost-lake area and stormwater storage numbers in Vrishabhavati Valley."""
import csv
import json
import math
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import shape
from shapely.ops import transform, unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent
OUT_DIR.mkdir(parents=True, exist_ok=True)

TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True).transform


def load_utm_features(path, filter_fn=None):
    fc = json.loads(Path(path).read_text(encoding="utf-8"))
    feats = fc["features"]
    gtypes = sorted({f["geometry"]["type"] for f in feats})
    cols = sorted({k for f in feats for k in f["properties"].keys()})
    items = []
    for i, f in enumerate(feats):
        if filter_fn and not filter_fn(f):
            continue
        g = shape(f["geometry"])
        if not g.is_valid:
            g = make_valid(g)
        g_utm = transform(TO_UTM, g)
        if not g_utm.is_valid:
            g_utm = make_valid(g_utm)
        items.append((i, f["properties"], g_utm))
    return len(feats), gtypes, cols, items


def inspect_duplicates_and_shapes(items, label):
    geoms = [g for _, _, g in items]
    n = len(geoms)
    identical = 0
    within_other = 0
    overlapping_pairs = 0
    thin_shapes = 0
    tiny_slivers = 0

    for idx, g in enumerate(geoms):
        a = g.area
        p = g.length
        ipq = (4.0 * math.pi * a / (p * p)) if p > 0 else 0.0
        if ipq < 0.05:
            thin_shapes += 1
        if a < 500.0:  # < 0.05 ha
            tiny_slivers += 1

    for i in range(n):
        gi = geoms[i]
        ai = gi.area
        bi = gi.bounds
        is_inside = False
        is_ident = False
        for j in range(n):
            if i == j:
                continue
            gj = geoms[j]
            bj = gj.bounds
            if bi[2] < bj[0] or bi[0] > bj[2] or bi[3] < bj[1] or bi[1] > bj[3]:
                continue
            inter_a = gi.intersection(gj).area
            if inter_a <= 0:
                continue
            if i < j:
                overlapping_pairs += 1
            aj = gj.area
            union_a = ai + aj - inter_a
            if union_a > 0 and inter_a / union_a > 0.95:
                is_ident = True
            elif ai > 0 and inter_a / ai > 0.95 and aj > ai:
                is_inside = True
        if is_ident:
            identical += 1
        elif is_inside:
            within_other += 1

    print(f"  [{label}] quality checks across {n} features:")
    print(f"    Very thin shapes (Polsby-Popper < 0.05): {thin_shapes}")
    print(f"    Tiny slivers (< 0.05 ha):                {tiny_slivers}")
    print(f"    Overlapping feature pairs:               {overlapping_pairs}")
    print(f"    Near-identical shapes (Jaccard > 0.95):  {identical}")
    print(f"    Shapes >95% inside a larger shape:       {within_other}")
    return {
        "thin_shapes": thin_shapes,
        "tiny_slivers": tiny_slivers,
        "overlapping_pairs": overlapping_pairs,
        "near_identical": identical,
        "inside_larger": within_other,
    }


def main():
    lost_path = ROOT / "Vrishabhavati-main/mod_extra/lakes_lost.geojson"
    ex_path = ROOT / "Vrishabhavati-main/mod_extra/lakes_existing.geojson"
    val_path = ROOT / "Vrishabhavati-main/mod-foundation_valley_subbasins.geojson"

    n_lost_all, g_lost, c_lost, lost_items = load_utm_features(lost_path)
    n_ex_all, g_ex, c_ex, ex_items = load_utm_features(ex_path)
    n_val_all, g_val, c_val, val_items = load_utm_features(
        val_path, filter_fn=lambda f: f["properties"].get("valley") == "Vrishabhavati Valley"
    )

    print("=== 1. Dataset Schemas ===")
    print(f"lakes_lost.geojson:     features={n_lost_all}, geom_types={g_lost}, cols={c_lost}")
    print(f"lakes_existing.geojson: features={n_ex_all}, geom_types={g_ex}, cols={c_ex}")
    print(f"valley_subbasins (VV):  features={len(val_items)}/{n_val_all}, geom_types={g_val}")

    # Valley boundary in EPSG:32643
    valley_poly = unary_union([g for _, _, g in val_items])
    valley_km2 = valley_poly.area / 1e6
    print(f"\n=== 6. Valley Area (EPSG:32643) ===")
    print(f"Vrishabhavati valley area: {valley_km2:.4f} km2")

    # 3. Total area (all features in file, raw & dissolved)
    lost_raw_ha = sum(g.area for _, _, g in lost_items) / 1e4
    lost_dis_ha = unary_union([g for _, _, g in lost_items]).area / 1e4
    ex_raw_ha = sum(g.area for _, _, g in ex_items) / 1e4
    ex_dis_ha = unary_union([g for _, _, g in ex_items]).area / 1e4

    print("\n=== 3. All Features in File (entire dataset, EPSG:32643) ===")
    print(f"Lost lakes (all {n_lost_all}):     raw sum = {lost_raw_ha:.2f} ha | dissolved = {lost_dis_ha:.2f} ha")
    print(f"Existing lakes (all {n_ex_all}): raw sum = {ex_raw_ha:.2f} ha | dissolved = {ex_dis_ha:.2f} ha")

    print("\n=== 4. Duplicate / Buffer / Sliver Checks (all features) ===")
    dup_lost_all = inspect_duplicates_and_shapes(lost_items, "lost_all")
    dup_ex_all = inspect_duplicates_and_shapes(ex_items, "existing_all")

    # 5. Inside vs outside Vrishabhavati valley boundary
    def partition_valley(items, label):
        inside_intersect = []
        completely_within = []
        outside = []
        clipped_geoms = []
        for idx, props, g in items:
            if g.intersects(valley_poly):
                inter = g.intersection(valley_poly)
                if inter.area > 1.0:  # > 1 m2
                    inside_intersect.append((idx, props, g))
                    clipped_geoms.append(inter)
                    if g.within(valley_poly):
                        completely_within.append((idx, props, g))
                else:
                    outside.append((idx, props, g))
            else:
                outside.append((idx, props, g))

        raw_inter_ha = sum(g.area for _, _, g in inside_intersect) / 1e4
        dis_inter_ha = unary_union([g for _, _, g in inside_intersect]).area / 1e4 if inside_intersect else 0.0
        raw_clip_ha = sum(cg.area for cg in clipped_geoms) / 1e4
        dis_clip_ha = unary_union(clipped_geoms).area / 1e4 if clipped_geoms else 0.0
        within_dis_ha = unary_union([g for _, _, g in completely_within]).area / 1e4 if completely_within else 0.0

        print(f"\n  [{label}] Inside vs Outside Vrishabhavati boundary:")
        print(f"    Intersecting valley (>1 m2): {len(inside_intersect)} features (completely within: {len(completely_within)})")
        print(f"    Outside valley:              {len(outside)} features")
        print(f"    Raw sum (intersecting):      {raw_inter_ha:.2f} ha | Dissolved (full shapes): {dis_inter_ha:.2f} ha")
        print(f"    Clipped to valley raw sum:   {raw_clip_ha:.2f} ha | Dissolved & clipped:     {dis_clip_ha:.2f} ha")
        print(f"    Completely within dissolved: {within_dis_ha:.2f} ha")
        return {
            "count_intersect": len(inside_intersect),
            "count_within": len(completely_within),
            "count_outside": len(outside),
            "raw_intersect_ha": raw_inter_ha,
            "dissolved_intersect_ha": dis_inter_ha,
            "clipped_raw_ha": raw_clip_ha,
            "clipped_dissolved_ha": dis_clip_ha,
            "within_dissolved_ha": within_dis_ha,
            "items_inside": inside_intersect,
        }

    print("\n=== 5. Inside Vrishabhavati Valley Totals ===")
    v_lost = partition_valley(lost_items, "lakes_lost")
    v_ex = partition_valley(ex_items, "lakes_existing")

    print("\n=== 4b. Duplicate / Shape Checks INSIDE Valley ===")
    dup_lost_in = inspect_duplicates_and_shapes(v_lost["items_inside"], "lost_inside_valley")
    dup_ex_in = inspect_duplicates_and_shapes(v_ex["items_inside"], "existing_inside_valley")

    # 7, 8, 9. Storage and storm volume comparisons
    # 1 ha * 1 m = 10,000 m3 = 10,000,000 L = 0.01 billion litres
    # 100 mm rain (0.1 m) over V km2 = V * 1e6 m2 * 0.1 m = V * 1e5 m3 = V * 0.1 billion litres
    rain_100mm_bl = valley_km2 * 0.1
    runoff_coeffs = [0.4, 0.6, 0.8, 1.0]

    # Use dissolved & clipped inside-valley lost-lake area as the cleanest non-double-counted metric,
    # and also compute using dissolved full-intersecting shapes for full transparency.
    area_cases = [
        ("lost_inside_clipped_dissolved_ha", v_lost["clipped_dissolved_ha"]),
        ("lost_inside_full_dissolved_ha", v_lost["dissolved_intersect_ha"]),
        ("lost_inside_raw_intersect_ha", v_lost["raw_intersect_ha"]),
    ]

    print("\n=== 7-9. Lost-Lake Storage vs 100 mm Storm Runoff ===")
    print(f"100 mm rainfall volume over {valley_km2:.2f} km2 valley = {rain_100mm_bl:.3f} billion litres")
    for c in [0.4, 0.6, 0.8]:
        print(f"  Runoff (C={c}): {rain_100mm_bl * c:.3f} billion litres")

    rows = []
    summary_lines = []
    for metric_name, area_ha in area_cases:
        for depth_m in (1.0, 2.0):
            storage_bl = area_ha * depth_m * 0.01
            pcts = {c: 100.0 * storage_bl / (rain_100mm_bl * c) for c in runoff_coeffs}
            rows.append({
                "area_basis": metric_name,
                "lost_lake_area_ha": round(area_ha, 2),
                "depth_m": depth_m,
                "storage_billion_L": round(storage_bl, 4),
                "valley_area_km2": round(valley_km2, 3),
                "rain_100mm_billion_L": round(rain_100mm_bl, 3),
                "pct_of_runoff_C0.4": round(pcts[0.4], 2),
                "pct_of_runoff_C0.6": round(pcts[0.6], 2),
                "pct_of_runoff_C0.8": round(pcts[0.8], 2),
                "pct_of_gross_rain_C1.0": round(pcts[1.0], 2),
            })
            if metric_name == "lost_inside_clipped_dissolved_ha":
                summary_lines.append(
                    f"  Depth {depth_m:.0f}m ({storage_bl:.3f} BL): "
                    f"C=0.4 -> {pcts[0.4]:.2f}% | C=0.6 -> {pcts[0.6]:.2f}% | C=0.8 -> {pcts[0.8]:.2f}% | Gross rain -> {pcts[1.0]:.2f}%"
                )

    print(f"\nSummary for lost lakes inside valley (dissolved & clipped = {v_lost['clipped_dissolved_ha']:.2f} ha):")
    for line in summary_lines:
        print(line)

    out_csv = OUT_DIR / "lake_check.csv"
    with open(out_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    # Also save a key-value summary table
    meta_csv = OUT_DIR / "lake_summary.csv"
    meta_rows = [
        ("valley_area_km2", round(valley_km2, 3)),
        ("lost_all_features", n_lost_all),
        ("lost_all_raw_ha", round(lost_raw_ha, 2)),
        ("lost_all_dissolved_ha", round(lost_dis_ha, 2)),
        ("lost_inside_count_intersect", v_lost["count_intersect"]),
        ("lost_inside_count_within", v_lost["count_within"]),
        ("lost_outside_count", v_lost["count_outside"]),
        ("lost_inside_raw_ha", round(v_lost["raw_intersect_ha"], 2)),
        ("lost_inside_dissolved_full_ha", round(v_lost["dissolved_intersect_ha"], 2)),
        ("lost_inside_clipped_dissolved_ha", round(v_lost["clipped_dissolved_ha"], 2)),
        ("lost_inside_overlapping_pairs", dup_lost_in["overlapping_pairs"]),
        ("lost_inside_near_identical", dup_lost_in["near_identical"]),
        ("lost_inside_inside_larger", dup_lost_in["inside_larger"]),
        ("existing_all_features", n_ex_all),
        ("existing_all_raw_ha", round(ex_raw_ha, 2)),
        ("existing_all_dissolved_ha", round(ex_dis_ha, 2)),
        ("existing_inside_count_intersect", v_ex["count_intersect"]),
        ("existing_inside_count_within", v_ex["count_within"]),
        ("existing_outside_count", v_ex["count_outside"]),
        ("existing_inside_raw_ha", round(v_ex["raw_intersect_ha"], 2)),
        ("existing_inside_dissolved_full_ha", round(v_ex["dissolved_intersect_ha"], 2)),
        ("existing_inside_clipped_dissolved_ha", round(v_ex["clipped_dissolved_ha"], 2)),
        ("existing_inside_overlapping_pairs", dup_ex_in["overlapping_pairs"]),
        ("existing_inside_near_identical", dup_ex_in["near_identical"]),
        ("existing_inside_inside_larger", dup_ex_in["inside_larger"]),
        ("rain_100mm_valley_billion_L", round(rain_100mm_bl, 3)),
    ]
    with open(meta_csv, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["metric", "value"])
        w.writerows(meta_rows)

    print(f"\nSaved {out_csv.relative_to(ROOT)} and {meta_csv.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
