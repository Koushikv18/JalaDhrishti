"""Task 3: Check whether water/drain/lake complaints spike on heavy-rain days (Jan-Jun 2025)."""
import csv
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.dates as mdates
import numpy as np
import pandas as pd
import requests
from scipy.stats import pearsonr, spearmanr

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path(__file__).resolve().parent
OUT_DIR.mkdir(parents=True, exist_ok=True)


def main():
    csv_path = ROOT / "Vrishabhavati-main/grievnace.csv"
    df = pd.read_csv(
        csv_path,
        usecols=["Complaint ID", "Category", "Sub Category", "Grievance Date", "Ward Name"],
        low_memory=False,
    )
    print(f"Loaded {csv_path.relative_to(ROOT)} (note: not in mod_extra/): rows={len(df)}")
    print("Sample Grievance Date strings:", df["Grievance Date"].dropna().head(3).tolist())
    df["dt"] = pd.to_datetime(df["Grievance Date"], errors="coerce")
    df["date"] = df["dt"].dt.strftime("%Y-%m-%d")
    print(f"Date range: {df['dt'].min()} to {df['dt'].max()} (nulls: {df['dt'].isna().sum()})")

    cat = df["Category"].fillna("").astype(str)
    sub = df["Sub Category"].fillna("").astype(str)
    is_w = (
        cat.str.contains("Storm|Lake|Water", case=False)
        | sub.str.contains("drain|stagnation|leakage|lake|SWD|sewage|flood|overflow", case=False)
    )
    gw = df[is_w].copy()
    gw["wkey"] = gw["Ward Name"].fillna("").astype(str).str.strip().str.lower()

    # Valley ward lists:
    # (A) 24 matched Vrishabhavati wards from grievances_summary.json (drain shapefile ward_name match)
    gs = json.loads((ROOT / "web/data/grievances_summary.json").read_text(encoding="utf-8"))
    vrish_24 = {w["ward"].strip().lower() for w in gs["vrish_wards"]}
    # (B) 35 matched wards in web/data/wards.geojson with in_vrishabhavati=True (after stripping "<no> - ")
    wards_gj = json.loads((ROOT / "web/data/wards.geojson").read_text(encoding="utf-8"))["features"]
    vrish_35 = set()
    for f in wards_gj:
        if f["properties"].get("in_vrishabhavati"):
            nm = str(f["properties"]["name"])
            clean = nm.split(" - ", 1)[1].strip().lower() if " - " in nm else nm.strip().lower()
            vrish_35.add(clean)

    gw_v24 = gw[gw["wkey"].isin(vrish_24)]
    gw_v35 = gw[gw["wkey"].isin(vrish_35)]
    print(f"Water/drain/lake complaints total (city-wide): {len(gw)}")
    print(f"Water/drain/lake complaints in 24 drain-matched valley wards: {len(gw_v24)}")
    print(f"Water/drain/lake complaints in 35 polygon-matched valley wards: {len(gw_v35)}")

    # Fetch daily rainfall from Open-Meteo (1 Jan to 30 Jun 2025)
    r = requests.get(
        "https://archive-api.open-meteo.com/v1/archive",
        params={
            "latitude": 12.97,
            "longitude": 77.59,
            "start_date": "2025-01-01",
            "end_date": "2025-06-30",
            "daily": "precipitation_sum",
            "timezone": "Asia/Kolkata",
        },
        timeout=30,
    )
    r.raise_for_status()
    daily = r.json()["daily"]
    rain_df = pd.DataFrame({
        "date": daily["time"],
        "rain_mm": pd.to_numeric(daily["precipitation_sum"], errors="coerce"),
    })

    # Restrict to grievance coverage window (2025-01-01 to 2025-06-19)
    max_g_date = gw["date"].max()
    c_city = gw.groupby("date").size().rename("complaints_city")
    c_v24 = gw_v24.groupby("date").size().rename("complaints_v24")
    c_v35 = gw_v35.groupby("date").size().rename("complaints_v35")

    m = rain_df.merge(c_v24, on="date", how="left").merge(c_v35, on="date", how="left").merge(c_city, on="date", how="left")
    m = m[m["date"] <= max_g_date].copy()
    for col in ["complaints_v24", "complaints_v35", "complaints_city"]:
        m[col] = m[col].fillna(0).astype(int)

    print(f"\nMerged daily table: {len(m)} days (2025-01-01 to {max_g_date})")
    print(f"Open-Meteo total rain (Jan 1 - Jun 19): {m['rain_mm'].sum():.1f} mm; max day: {m['rain_mm'].max():.1f} mm")

    # 3. Top 10 rainiest days & Top 10 complaint days side by side
    top_rain = m.sort_values("rain_mm", ascending=False).head(10).reset_index(drop=True)
    top_v24 = m.sort_values("complaints_v24", ascending=False).head(10).reset_index(drop=True)
    top_city = m.sort_values("complaints_city", ascending=False).head(10).reset_index(drop=True)

    print("\n=== Top 10 Rainiest Days vs Top 10 Complaint Days (24 Valley Wards & City-wide) ===")
    print(f"{'Rank':<4} | {'Rain Date':<10} {'mm':>6} {'v24':>4} {'city':>5} | {'v24 Date':<10} {'v24':>4} {'mm':>6} | {'City Date':<10} {'city':>5} {'mm':>6}")
    print("-" * 88)
    for idx in range(10):
        tr, tv, tc = top_rain.iloc[idx], top_v24.iloc[idx], top_city.iloc[idx]
        print(
            f"{idx+1:<4} | {tr['date']} {tr['rain_mm']:6.1f} {tr['complaints_v24']:4d} {tr['complaints_city']:5d} | "
            f"{tv['date']} {tv['complaints_v24']:4d} {tv['rain_mm']:6.1f} | "
            f"{tc['date']} {tc['complaints_city']:5d} {tc['rain_mm']:6.1f}"
        )

    # 4. Lag 0, 1, 2 correlations
    print("\n=== Daily Rain vs Daily Complaints Correlations (Jan 1 - Jun 19, 2025) ===")
    for label, col in [
        ("24 drain-matched valley wards", "complaints_v24"),
        ("35 polygon-matched valley wards", "complaints_v35"),
        ("City-wide water/drain/lake", "complaints_city"),
    ]:
        print(f"  [{label}] (total={m[col].sum()}):")
        for lag in (0, 1, 2):
            y = m[col].shift(-lag)
            valid = m["rain_mm"].notna() & y.notna()
            x_v, y_v = m.loc[valid, "rain_mm"], y.loc[valid]
            sr, sp = spearmanr(x_v, y_v)
            pr, pp = pearsonr(x_v, y_v)
            print(f"    Lag {lag}d (n={valid.sum()}): Spearman r={sr:+.3f} (p={sp:.4g}) | Pearson r={pr:+.3f} (p={pp:.4g})")

    # 5. > 30 mm vs < 2 mm comparison
    hi_rain = m[m["rain_mm"] > 30.0]
    lo_rain = m[m["rain_mm"] < 2.0]
    mod_rain = m[m["rain_mm"] > 15.0]
    print("\n=== Heavy Rain (>30 mm) vs Dry (<2 mm) Days ===")
    print(f"Days with rain > 30 mm: n={len(hi_rain)} | dates={hi_rain['date'].tolist()}")
    print(f"Days with rain > 15 mm: n={len(mod_rain)} | Days with rain < 2 mm: n={len(lo_rain)}")
    for label, col in [
        ("24 valley wards", "complaints_v24"),
        ("35 valley wards", "complaints_v35"),
        ("City-wide", "complaints_city"),
    ]:
        hi_m = hi_rain[col].mean() if len(hi_rain) else float("nan")
        lo_m = lo_rain[col].mean()
        mod_m = mod_rain[col].mean() if len(mod_rain) else float("nan")
        ratio = hi_m / lo_m if lo_m > 0 else float("nan")
        print(f"  {label:16s}: >30mm mean={hi_m:.2f}/day (n={len(hi_rain)}) | >15mm mean={mod_m:.2f}/day (n={len(mod_rain)}) | <2mm mean={lo_m:.2f}/day (n={len(lo_rain)}) | >30/<2 ratio={ratio:.2f}x")

    # Save daily CSV
    daily_csv = OUT_DIR / "daily_rain_complaints.csv"
    m.to_csv(daily_csv, index=False)

    # 6. Plot Apr-Jun 2025 (two stacked panels: 24 valley wards & city-wide for clarity)
    sub_m = m[(m["date"] >= "2025-04-01") & (m["date"] <= max_g_date)].copy()
    dates = pd.to_datetime(sub_m["date"])

    fig, (ax1, ax2) = plt.subplots(2, 1, figsize=(12, 7.5), sharex=True)

    for ax, col, title, col_line in [
        (ax1, "complaints_v24", "24 Matched Vrishabhavati Wards: Daily Rainfall vs Water/Drain Complaints (Apr–Jun 2025)", "#b3402f"),
        (ax2, "complaints_city", "Bengaluru City-Wide (Context): Daily Rainfall vs Water/Drain Complaints (Apr–Jun 2025)", "#8b1e3f"),
    ]:
        ax_r = ax.twinx()
        ax_r.bar(dates, sub_m["rain_mm"], width=0.8, color="#2b6f9e", alpha=0.45, label="Open-Meteo Rain (mm)")
        ax.plot(dates, sub_m[col], color=col_line, linewidth=1.8, marker="o", markersize=3, label="Water/Drain Complaints")
        ax.set_ylabel("Complaints / day", color=col_line, fontweight="bold")
        ax_r.set_ylabel("Rainfall (mm / day)", color="#2b6f9e", fontweight="bold")
        ax.set_title(title, fontsize=11, fontweight="bold")
        ax.grid(axis="y", linestyle="--", alpha=0.3)
        ax.set_zorder(ax_r.get_zorder() + 1)
        ax.patch.set_visible(False)

    ax2.xaxis.set_major_locator(mdates.WeekdayLocator(interval=2))
    ax2.xaxis.set_major_formatter(mdates.DateFormatter("%b %d"))
    plt.xticks(rotation=30)
    fig.tight_layout()
    out_png = OUT_DIR / "rain_vs_complaints.png"
    fig.savefig(out_png, dpi=150)
    plt.close(fig)
    print(f"\nSaved {daily_csv.relative_to(ROOT)} and {out_png.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
