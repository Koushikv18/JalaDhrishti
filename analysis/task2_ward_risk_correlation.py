"""Ward-level risk index and Spearman correlation against BBMP water/drain/lake complaints."""
import csv
import json
import re
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from pyproj import Transformer
from scipy.stats import spearmanr
from shapely.geometry import shape
from shapely.ops import transform
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent
OUT_DIR.mkdir(parents=True, exist_ok=True)
TO_UTM = Transformer.from_crs("EPSG:4326", "EPSG:32643", always_xy=True).transform


def norm_ward(s):
    s = str(s or "").strip().lower()
    s = re.sub(r"^\d+\s*[-–—.]\s*", "", s)
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def load_utm(path):
    feats = json.loads(Path(path).read_text(encoding="utf-8"))["features"]
    out = []
    for f in feats:
        g = shape(f["geometry"])
        if not g.is_valid:
            g = make_valid(g)
        gu = transform(TO_UTM, g)
        if not gu.is_valid:
            gu = make_valid(gu)
        out.append((f["properties"], gu))
    return out


def bootstrap_spearman_ci(x, y, n_boot=1000, seed=42):
    rng = np.random.default_rng(seed)
    n = len(x)
    vals = []
    for _ in range(n_boot):
        idx = rng.integers(0, n, size=n)
        r, _ = spearmanr(x[idx], y[idx])
        if np.isfinite(r):
            vals.append(r)
    lo, hi = np.percentile(vals, [2.5, 97.5])
    return float(lo), float(hi)


def main():
    # ------------------------------------------------------------------
    # 2. Complaints: list all categories & explain 6,352 vs 6,434
    # ------------------------------------------------------------------
    csv_path = ROOT / "Vrishabhavati-main/grievnace.csv"
    df = pd.read_csv(
        csv_path,
        usecols=["Complaint ID", "Category", "Sub Category", "Grievance Date", "Ward Name", "Grievance Status"],
        low_memory=False,
    )
    print(f"=== 2. Grievances ({csv_path.relative_to(ROOT)}) ===")
    print(f"Total rows: {len(df)}")
    print("\nAll 31 Complaint Categories (exact counts):")
    for cat_name, cnt in df["Category"].value_counts(dropna=False).items():
        print(f"  {cat_name!r}: {cnt}")

    cat = df["Category"].fillna("").astype(str)
    sub = df["Sub Category"].fillna("").astype(str)
    is_w = (
        cat.str.contains("Storm|Lake|Water", case=False)
        | sub.str.contains("drain|stagnation|leakage|lake|SWD|sewage|flood|overflow", case=False)
    )
    is_w_broad = (
        cat.str.contains("Storm|Lake|Water", case=False)
        | sub.str.contains("drain|stagnation|leakage|lake|SWD|sewage|flood|overflow|water|blockage", case=False)
    )
    diff_df = df[is_w_broad & ~is_w]
    print(f"\nPipeline water/drain/lake filter count: {int(is_w.sum())}")
    print("Counted Category x Sub Category pairs (n=6,352):")
    for (c, s), n in df[is_w].groupby(["Category", "Sub Category"]).size().sort_values(ascending=False).items():
        print(f"  {c} | {s}: {n}")

    print(f"\nWith '|water|blockage' added to Sub Category regex: {int(is_w_broad.sum())} (matches README's 6,434)")
    print("Exact +82 difference (excluded by pipeline regex):")
    for (c, s), n in diff_df.groupby(["Category", "Sub Category"]).size().sort_values(ascending=False).items():
        print(f"  {c} | {s}: {n}")

    # ------------------------------------------------------------------
    # 3. Ward matching (normalise lowercase, strip numeric prefix & punctuation)
    # ------------------------------------------------------------------
    df["wnorm"] = df["Ward Name"].map(norm_ward)
    gw = df[is_w].copy()
    w_tot = df.groupby("wnorm").size().to_dict()
    w_wat = gw.groupby("wnorm").size().to_dict()

    wards = load_utm(ROOT / "web/data/wards.geojson")
    gba_all = json.loads((ROOT / "Vrishabhavati-main/mod_extra/gba_wards.geojson").read_text(encoding="utf-8"))["features"]
    gba_norm_set = {norm_ward(f["properties"].get("ward_name")) for f in gba_all}

    # Build ward table for web/data/wards.geojson (204 wards, 164 in_vrishabhavati)
    matched_all_ids = []
    matched_valley_idx = []
    unmatched_valley = []
    for idx, (p, g) in enumerate(wards):
        wn = norm_ward(p.get("name"))
        is_m = wn in w_tot
        if is_m:
            matched_all_ids.append(idx)
            if p.get("in_vrishabhavati"):
                matched_valley_idx.append(idx)
        elif p.get("in_vrishabhavati"):
            unmatched_valley.append((p.get("ward_id"), p.get("name"), wn))

    # Share of complaints covered by matched wards
    matched_all_norms = {norm_ward(wards[i][0].get("name")) for i in matched_all_ids}
    matched_val_norms = {norm_ward(wards[i][0].get("name")) for i in matched_valley_idx}

    wat_cov_all = sum(w_wat.get(k, 0) for k in matched_all_norms)
    tot_cov_all = sum(w_tot.get(k, 0) for k in matched_all_norms)
    wat_cov_val = sum(w_wat.get(k, 0) for k in matched_val_norms)
    tot_cov_val = sum(w_tot.get(k, 0) for k in matched_val_norms)

    csv_raw_map = df.groupby("wnorm")["Ward Name"].first().to_dict()
    csv_unmatched = sorted(
        [(w_tot[k], w_wat.get(k, 0), csv_raw_map[k], k) for k in w_tot if k and k not in gba_norm_set],
        reverse=True,
    )

    print("\n=== 3. Ward Matching (normalised: lowercase, strip prefix & punctuation) ===")
    print(f"web/data/wards.geojson: {len(wards)} features ({sum(1 for p, _ in wards if p.get('in_vrishabhavati'))} inside valley)")
    print(f"Matched wards in web/data/wards.geojson (all 204): {len(matched_all_ids)} ({len(matched_all_norms)} unique names)")
    print(f"Matched wards inside valley (in_vrishabhavati=True): {len(matched_valley_idx)} ({len(matched_val_norms)} unique names)")
    print(f"  All matched wards cover {wat_cov_all:,} / {len(gw):,} water complaints ({100*wat_cov_all/len(gw):.1f}%) and {tot_cov_all:,} / {len(df):,} total ({100*tot_cov_all/len(df):.1f}%)")
    print(f"  Valley matched wards cover {wat_cov_val:,} / {len(gw):,} water complaints ({100*wat_cov_val/len(gw):.1f}%) and {tot_cov_val:,} / {len(df):,} total ({100*tot_cov_val/len(df):.1f}%)")

    print("\n20 unmatched in-valley GBA wards (in web/data/wards.geojson, absent in grievnace.csv):")
    for wid, raw, k in unmatched_valley[:20]:
        print(f"  ward_id={wid}: {raw!r} (norm={k!r})")

    print(f"\nTop 20 unmatched older BBMP wards in grievnace.csv (absent in all 369 gba_wards.geojson; total unmatched={len(csv_unmatched)}/199):")
    for tot_c, wat_c, raw, k in csv_unmatched[:20]:
        print(f"  {raw!r} (norm={k!r}): total={tot_c}, water={wat_c}")

    # ------------------------------------------------------------------
    # 1 & 4. Build ward-level risk score across all 164 in-valley wards (EPSG:32643)
    # ------------------------------------------------------------------
    flood_pts = load_utm(ROOT / "web/data/flood_prone.geojson")
    vuln_pts = load_utm(ROOT / "web/data/vulnerable.geojson")
    bneck_pts = load_utm(ROOT / "web/data/bottlenecks.geojson")
    lost_lakes = load_utm(ROOT / "Vrishabhavati-main/mod_extra/lakes_lost.geojson")
    typ_segs = load_utm(ROOT / "web/data/typology.geojson")

    # Encroached drain-edge codes: t4 (Property Adjacent Abutting Buildings), t8 (Inside Private Property / Campus)
    ENCROACHED_CODES = {"t4", "t8"}

    ward_rows = []
    for idx, (p, g) in enumerate(wards):
        if not p.get("in_vrishabhavati"):
            continue
        wn = norm_ward(p.get("name"))
        area_km2 = g.area / 1e6
        n_flood = sum(1 for _, pt in flood_pts if g.intersects(pt))
        n_vuln = sum(1 for _, pt in vuln_pts if g.intersects(pt))
        n_bneck = sum(1 for _, pt in bneck_pts if g.intersects(pt))
        lost_ha = sum(g.intersection(lg).area for _, lg in lost_lakes if g.intersects(lg)) / 1e4

        tot_typ_m = 0.0
        enc_typ_m = 0.0
        for tp, tg in typ_segs:
            if g.intersects(tg):
                seg_len = g.intersection(tg).length
                tot_typ_m += seg_len
                if tp.get("code") in ENCROACHED_CODES:
                    enc_typ_m += seg_len
        enc_share = (enc_typ_m / tot_typ_m) if tot_typ_m > 0 else 0.0

        is_matched = wn in w_tot
        wat_cnt = int(w_wat.get(wn, 0)) if is_matched else None
        tot_cnt = int(w_tot.get(wn, 0)) if is_matched else None
        wat_km2 = (wat_cnt / area_km2) if (is_matched and area_km2 > 0) else None

        ward_rows.append({
            "idx": idx,
            "ward_id": p.get("ward_id"),
            "name": p.get("name"),
            "norm_name": wn,
            "corporation": p.get("corporation"),
            "area_km2": round(area_km2, 4),
            "matched_csv": is_matched,
            "water_complaints": wat_cnt,
            "total_complaints": tot_cnt,
            "water_per_km2": round(wat_km2, 3) if wat_km2 is not None else None,
            "flood_prone_pts": n_flood,
            "vulnerable_pts": n_vuln,
            "bottleneck_pts": n_bneck,
            "lost_lake_ha": round(lost_ha, 3),
            "typology_total_m": round(tot_typ_m, 1),
            "typology_encroached_m": round(enc_typ_m, 1),
            "encroached_share": round(enc_share, 4),
        })

    wdf = pd.DataFrame(ward_rows)
    comps = ["flood_prone_pts", "vulnerable_pts", "bottleneck_pts", "lost_lake_ha", "encroached_share"]
    print("\n=== 1 & 4. Ward-Level Risk Score Components (across all n=164 in-valley wards, EPSG:32643) ===")
    for col in comps:
        mx = wdf[col].max()
        mn = wdf[col].min()
        wdf[f"norm_{col}"] = (wdf[col] - mn) / (mx - mn) if mx > mn else 0.0
        print(f"  {col:20s}: min={mn:.4f}, max={mx:.4f}, mean={wdf[col].mean():.4f}, nonzero={(wdf[col] > 0).sum()}/{len(wdf)}")

    wdf["risk_score"] = wdf[[f"norm_{c}" for c in comps]].mean(axis=1).round(4)
    print("\nFormula: ward_risk = (norm(flood_prone_pts) + norm(vulnerable_pts) + norm(bottleneck_pts) + norm(lost_lake_ha) + norm(encroached_share)) / 5")
    print(f"  ward_risk range: min={wdf['risk_score'].min():.4f}, max={wdf['risk_score'].max():.4f}, mean={wdf['risk_score'].mean():.4f}")

    # Save full ward risk table
    risk_csv = OUT_DIR / "ward_risk_scores.csv"
    wdf.sort_values("risk_score", ascending=False).to_csv(risk_csv, index=False)

    # ------------------------------------------------------------------
    # 5. Spearman correlation on matched wards inside valley
    # ------------------------------------------------------------------
    mdf = wdf[wdf["matched_csv"]].copy()
    print(f"\n=== 5. Spearman Correlations (Matched In-Valley Wards, n={len(mdf)}) ===")
    print("All matched in-valley wards:")
    for _, r in mdf.sort_values("risk_score", ascending=False).iterrows():
        print(
            f"  {r['name']:32s} | area={r['area_km2']:6.3f} km2 | risk={r['risk_score']:.3f} "
            f"(fl={r['flood_prone_pts']}, vl={r['vulnerable_pts']}, bn={r['bottleneck_pts']}, ll={r['lost_lake_ha']:.1f}ha, enc={r['encroached_share']:.2f}) "
            f"| water={int(r['water_complaints']):3d} | water/km2={r['water_per_km2']:6.2f}"
        )

    x = mdf["risk_score"].to_numpy()
    ya = mdf["water_per_km2"].to_numpy()
    yb = mdf["water_complaints"].to_numpy(dtype=float)

    ra, pa = spearmanr(x, ya)
    cia = bootstrap_spearman_ci(x, ya, n_boot=1000, seed=42)
    rb, pb = spearmanr(x, yb)
    cib = bootstrap_spearman_ci(x, yb, n_boot=1000, seed=42)

    print(f"\n(a) risk_score vs complaints per km2 (n={len(mdf)}): Spearman rho = {ra:+.4f}, p = {pa:.4g}, 95% bootstrap CI = [{cia[0]:+.4f}, {cia[1]:+.4f}]")
    print(f"(b) risk_score vs raw complaint count (n={len(mdf)}): Spearman rho = {rb:+.4f}, p = {pb:.4g}, 95% bootstrap CI = [{cib[0]:+.4f}, {cib[1]:+.4f}]")

    # Save correlation summary CSV
    corr_csv = OUT_DIR / "ward_correlation_summary.csv"
    pd.DataFrame([
        {"metric": "complaints_per_km2", "n": len(mdf), "spearman_rho": round(ra, 4), "p_value": pa, "ci95_low": round(cia[0], 4), "ci95_high": round(cia[1], 4)},
        {"metric": "raw_water_complaints", "n": len(mdf), "spearman_rho": round(rb, 4), "p_value": pb, "ci95_low": round(cib[0], 4), "ci95_high": round(cib[1], 4)},
    ]).to_csv(corr_csv, index=False)

    # Scatter plots
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(12.5, 5.2))
    for ax, yvals, ylabel, title, r, p, ci in [
        (ax1, ya, "Water/drain/lake complaints per km²", "(a) Ward Risk Score vs Complaints / km²", ra, pa, cia),
        (ax2, yb, "Raw water/drain/lake complaints", "(b) Ward Risk Score vs Raw Complaints", rb, pb, cib),
    ]:
        ax.scatter(x, yvals, s=55, color="#2b6f9e", alpha=0.82, edgecolors="#1b3a54")
        # Label top few points for readability
        top_idx = np.argsort(yvals)[-4:]
        for ti in top_idx:
            lbl = str(mdf.iloc[ti]["name"]).split(" - ", 1)[-1]
            ax.annotate(lbl, (x[ti], yvals[ti]), xytext=(5, 3), textcoords="offset points", fontsize=8, color="#3b2a1a")
        ax.set_xlabel("Ward Risk Score (0–1 equal average of 5 layers)")
        ax.set_ylabel(ylabel)
        ax.set_title(f"{title}\nn={len(mdf)} · Spearman ρ={r:+.3f} (p={p:.3g})\n95% boot CI [{ci[0]:+.3f}, {ci[1]:+.3f}]", fontsize=10.5, fontweight="bold")
        ax.grid(True, linestyle="--", alpha=0.35)

    fig.tight_layout()
    out_png = OUT_DIR / "ward_risk_vs_complaints.png"
    fig.savefig(out_png, dpi=150)
    plt.close(fig)
    print(f"\nSaved {risk_csv.relative_to(ROOT)}, {corr_csv.relative_to(ROOT)}, and {out_png.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
