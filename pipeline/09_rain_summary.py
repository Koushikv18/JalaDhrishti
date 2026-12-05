"""Offline rainfall summary built only from Inputs/GHATAPRABHA RF KWRIS 1991-2025.xlsx.

Needs no network access. Writes web/data/rain_summary.json, which the web app uses for the
rainfall chapter and the Data Review view when the full pipeline (01-08) has not been run.
Quality rules here are a light subset of 05_observations.py (P1 duplicates, P2 negatives,
P3 ceiling); the full rule set and the CHIRPS cross-checks still come from step 05.
"""
import numpy as np
import pandas as pd
from common import INPUTS, OUT, write_json

P3_CEILING = 300.0  # mm/day placeholder, same as 05_observations.py
START, END = "1991-01-01", "2025-12-31"


def main():
    df = pd.read_excel(INPUTS / "GHATAPRABHA RF KWRIS 1991-2025.xlsx")
    df.columns = ["basin", "subbasin", "code", "name", "day", "rf"]
    df["day"] = pd.to_datetime(df["day"])
    days = pd.date_range(START, END, freq="D")
    nd = len(days)
    stations, annual = [], {}
    for code, g in df.groupby("code"):
        name = g["name"].iloc[0]
        dups = int(g["day"].duplicated().sum())
        s = g.drop_duplicates("day", keep="first").set_index("day")["rf"].reindex(days)
        present = s.notna()
        neg = int((s < 0).sum())
        over = int((s > P3_CEILING).sum())
        v = s.where((s >= 0) & (s <= P3_CEILING))
        yearly = v.groupby(v.index.year).sum(min_count=1)
        counts = v.groupby(v.index.year).count()
        full_years = [int(y) for y in yearly.index if counts[y] >= 330]
        monthly = v.groupby(v.index.month).sum(min_count=1) / max(len(full_years), 1)
        normal = float(yearly.loc[full_years].mean()) if full_years else None
        wet = v.idxmax() if v.notna().any() else None
        pts = neg + over + dups + int((~present).sum() > 0.1 * nd) * 5
        stations.append({
            "code": code, "name": name,
            "completeness_pct": round(100 * present.mean(), 1),
            "first_day": str(s.first_valid_index().date()) if present.any() else None,
            "last_day": str(s.last_valid_index().date()) if present.any() else None,
            "normal_mm": None if normal is None else round(normal, 0),
            "wettest_day": None if wet is None else {"d": str(wet.date()), "mm": round(float(v[wet]), 1)},
            "flags": {"P1_duplicates": dups, "P2_negative": neg, "P3_over_ceiling": over},
            "review_score": int(pts),
            "monthly_mm": [None if np.isnan(x) else round(float(x), 0) for x in monthly.reindex(range(1, 13))],
        })
        annual[code] = {int(y): (None if np.isnan(t) or counts[y] < 330 else round(float(t), 0)) for y, t in yearly.items()}
    stations.sort(key=lambda r: (-r["review_score"], r["completeness_pct"]))
    years = list(range(1991, 2026))
    basin_avg = []
    for y in years:
        vals = [a.get(y) for a in annual.values() if a.get(y) is not None]
        basin_avg.append(round(float(np.mean(vals)), 0) if len(vals) >= 5 else None)
    write_json(OUT / "rain_summary.json", {
        "source": "KWRIS daily rainfall (Inputs/GHATAPRABHA RF KWRIS 1991-2025.xlsx)",
        "provenance": "Observed",
        "note": "Annual totals use only years with at least 330 valid days. Station coordinates are not in the workbook, so gauges are listed but not mapped until pipeline step 03 has run.",
        "years": years, "basin_mean_mm": basin_avg, "stations": stations, "annual_mm": annual,
    })


if __name__ == "__main__":
    main()
