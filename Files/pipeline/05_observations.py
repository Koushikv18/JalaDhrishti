"""Station observations: KWRIS rainfall (+ quality checks), reservoirs, river discharge, groundwater.

Quality-check rule codes follow Inputs/Rainfall_Data_Validation_Guide.docx (Manual on Rainfall Data
Validation, NHP 2019). Flags mean "look again", never "wrong": original values are never changed.

Outputs (web/data):
  rain_stations.geojson   KWRIS gauges with record summary, QC counts and a review-priority score
  rain_annual.json        annual totals per gauge (null when the year is < 95 % complete) for map styling
  rain/<code>.json        daily series, annual/monthly summaries and QC flags for one gauge
  reservoirs.geojson + res/<slug>.json
  discharge.geojson  + q/<code>.json
  groundwater.geojson + gw/<code>.json
"""
import re
from collections import defaultdict
from datetime import date

import numpy as np
import pandas as pd
from shapely.geometry import Point, shape
from shapely.strtree import STRtree

from common import INPUTS, OUT, RAW, WORK, feature, read_json, write_geojson, write_json

START, END = date(1991, 1, 1), date(2025, 12, 31)
NORMAL = (1991, 2020)
COMPLETE = 0.95          # A3: share of days needed before a month/year total is used
P3_CEILING = 300.0       # mm/day placeholder until station-specific PMP ceilings (IMD atlas) are set
S2_RADIUS_KM, S2_ABS_MM = 25.0, 50.0
S5_MIN_RUN = 7           # consecutive monsoon zeros while neighbours average > 5 mm/day

zones = read_json(WORK / "zones.json")
basin = shape(zones["basin"])
ws_ids = list(zones["watersheds"])
ws_tree = STRtree([shape(g) for g in zones["watersheds"].values()])


def locate(lon, lat):
    p = Point(lon, lat)
    hits = ws_tree.query(p, predicate="intersects")
    ws = int(ws_ids[hits[0]]) if len(hits) else None
    return {"in_basin": bool(basin.contains(p)), "ws": ws,
            "sub": zones["ws_parent"].get(str(ws)) if ws else None}


def km(lat1, lon1, lat2, lon2):
    la1, la2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((la2 - la1) / 2) ** 2 + np.cos(la1) * np.cos(la2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return 6371 * 2 * np.arcsin(np.sqrt(a))


def r1(x):
    return None if x is None or (isinstance(x, float) and np.isnan(x)) else round(float(x), 1)


# ------------------------------------------------------------------ rainfall
def rainfall():
    print("Rainfall (KWRIS daily, 1991-2025) ...")
    meta = read_json(RAW / "nwdp" / "rain_stations.json")
    df = pd.read_excel(INPUTS / "GHATAPRABHA RF KWRIS 1991-2025.xlsx")
    df.columns = ["basin", "subbasin", "code", "name", "day", "rf"]
    df["day"] = pd.to_datetime(df["day"]).dt.date

    days = pd.date_range(START, END, freq="D").date
    codes = sorted(df["code"].unique(), key=lambda c: df.loc[df.code == c, "name"].iloc[0])
    nd = len(days)
    obs = np.full((len(codes), nd), np.nan)
    dup_count = {}
    for i, c in enumerate(codes):
        s = df[df.code == c]
        dup_count[c] = int(s["day"].duplicated().sum())                       # P1 repeated dates
        s = s.drop_duplicates("day", keep="first").set_index("day")["rf"]
        obs[i] = s.reindex(days).to_numpy(dtype=float)
    names = {c: df.loc[df.code == c, "name"].iloc[0] for c in codes}
    lat = np.array([float(meta[c]["Latitude"]) for c in codes])
    lon = np.array([float(meta[c]["Longitude"]) for c in codes])
    years = np.array([d.year for d in days])
    months = np.array([d.month for d in days])

    # S1: neighbours within 25 km, max 2 per quadrant, nearest first, up to 8.
    neigh = {}
    for i in range(len(codes)):
        d = km(lat[i], lon[i], lat, lon)
        quad_n = defaultdict(int)
        chosen = []
        for j in np.argsort(d):
            if j == i or d[j] > S2_RADIUS_KM:
                continue
            q = (lat[j] >= lat[i], lon[j] >= lon[i])
            if quad_n[q] < 2:
                quad_n[q] += 1
                chosen.append((j, d[j]))
            if len(chosen) == 8:
                break
        neigh[i] = chosen

    feats, annual_tbl = [], {}
    for i, c in enumerate(codes):
        x = obs[i]
        present = ~np.isnan(x)
        flags = []

        def flag(mask, rule, detail_fn):
            for k in np.nonzero(mask)[0]:
                flags.append({"d": days[k].isoformat(), "rule": rule, "v": r1(x[k]), **detail_fn(k)})

        flag(present & (x < 0), "P2", lambda k: {"msg": "negative rainfall"})
        flag(present & (x > P3_CEILING), "P3", lambda k: {"msg": f"above {P3_CEILING:.0f} mm/day ceiling"})
        # P4: monthly warning level = mean + 1.96 sd of daily values (dry days included)
        warn = {}
        for m in range(1, 13):
            v = x[present & (months == m)]
            warn[m] = float(v.mean() + 1.96 * v.std()) if v.size else np.inf
        p4 = present & (x <= P3_CEILING) & (x > np.array([warn[m] for m in months])) & (x >= 50)
        flag(p4, "P4", lambda k: {"msg": f"above monthly warning level {warn[months[k]]:.0f} mm"})

        # S2: inverse-distance-squared neighbour estimate
        est = np.full(nd, np.nan)
        if len(neigh[i]) >= 2:
            js = np.array([j for j, _ in neigh[i]])
            w = 1 / np.maximum(np.array([dd for _, dd in neigh[i]]), 1.0) ** 2
            nv = obs[js]
            ok = ~np.isnan(nv)
            wsum = (w[:, None] * ok).sum(0)
            est = np.where((ok.sum(0) >= 2), (np.nan_to_num(nv) * w[:, None]).sum(0) / np.where(wsum > 0, wsum, 1), np.nan)
            diff = x - est
            s2 = present & ~np.isnan(est) & (np.abs(diff) > S2_ABS_MM)
            flag(s2, "S2", lambda k: {"sign": "+" if diff[k] > 0 else "-", "est": r1(est[k]),
                                      "msg": f"{'higher' if diff[k] > 0 else 'lower'} than neighbour estimate {est[k]:.0f} mm"})
            # S5: runs of monsoon zeros while neighbours report rain
            monsoon = np.isin(months, [6, 7, 8, 9])
            zero = present & (x == 0) & monsoon
            k = 0
            while k < nd:
                if zero[k]:
                    e = k
                    while e + 1 < nd and zero[e + 1]:
                        e += 1
                    run = e - k + 1
                    ne = np.nanmean(est[k:e + 1]) if run else 0
                    if run >= S5_MIN_RUN and ne > 5:
                        flags.append({"d": days[k].isoformat(), "rule": "S5", "v": 0.0, "to": days[e].isoformat(),
                                      "msg": f"{run} dry days in monsoon while neighbours averaged {ne:.0f} mm/day"})
                    k = e + 1
                else:
                    k += 1

        # Annual / monthly compilation (A1, A3, A4)
        annual, rainy = {}, {}
        for y in range(START.year, END.year + 1):
            m = years == y
            frac = present[m].mean()
            annual[y] = r1(np.nansum(x[m])) if frac >= COMPLETE else None
            rainy[y] = int((x[m] >= 0.1).sum()) if frac >= COMPLETE else None
        clim = []
        for mth in range(1, 13):
            tots = []
            for y in range(NORMAL[0], NORMAL[1] + 1):
                m = (years == y) & (months == mth)
                if present[m].mean() >= COMPLETE:
                    tots.append(np.nansum(x[m]))
            clim.append(r1(np.mean(tots)) if tots else None)
        norm_vals = [annual[y] for y in range(NORMAL[0], NORMAL[1] + 1) if annual[y] is not None]
        normal = float(np.mean(norm_vals)) if len(norm_vals) >= 10 else None

        # S7: anomalous annual totals not shared by neighbours
        full = [v for v in annual.values() if v is not None]
        if len(full) >= 10 and len(neigh[i]) >= 2:
            mu, sd = np.mean(full), np.std(full)
            for y, v in annual.items():
                if v is None or mu - 1.645 * sd <= v <= mu + 1.96 * sd:
                    continue
                nz = []
                for j, _ in neigh[i]:
                    nvals = [np.nansum(obs[j][years == yy]) for yy in range(START.year, END.year + 1)
                             if (~np.isnan(obs[j][years == yy])).mean() >= COMPLETE]
                    m_j = years == y
                    if (~np.isnan(obs[j][m_j])).mean() >= COMPLETE and len(nvals) > 5:
                        nz.append((np.nansum(obs[j][m_j]) - np.mean(nvals)) / (np.std(nvals) or 1))
                same = nz and ((v > mu and np.mean(nz) > 1) or (v < mu and np.mean(nz) < -1))
                if not same:
                    flags.append({"d": f"{y}-01-01", "rule": "S7", "v": v,
                                  "msg": f"annual total {v:.0f} mm is unusual for this gauge and not matched by neighbours"})

        # Completeness is judged within the gauge's operating period, so a gauge opened in 2019
        # is not penalised for 1991-2018. A record that stops early is reported separately.
        i0, i1 = int(np.argmax(present)), nd - 1 - int(np.argmax(present[::-1]))
        first, last = days[i0], days[i1]
        span = i1 - i0 + 1
        missing = int((~present[i0:i1 + 1]).sum())
        stopped_days = nd - 1 - i1
        counts = defaultdict(int)
        for f in flags:
            counts[f["rule"]] += 1
        # Review priority (guide section 6): missing share, flag share, severity, recency.
        recent = sum(1 for f in flags if f["d"] >= "2019-01-01")
        severity = 3 * counts["P3"] + 2 * (counts["S5"] + counts["S7"]) + counts["S2"] + 0.5 * counts["P4"] + 3 * counts["P2"]
        score = round(100 * missing / span * 2 + severity / 10 + recent / 5 + dup_count[c] * 2
                      + (15 if stopped_days > 90 else 0), 1)
        full_years = [v for v in annual.values() if v is not None]

        loc = locate(lon[i], lat[i])
        mt = meta[c]
        props = {
            "code": c, "name": names[c], "taluk": mt.get("Taluk"), "district": mt.get("District"),
            "first": first.isoformat(), "last": last.isoformat(),
            "missing": missing, "completeness": round(100 * (1 - missing / span), 1),
            "stopped": stopped_days > 90,
            "normal": r1(normal), "mean_annual": r1(np.mean(full_years)) if full_years else None,
            "n_years": len(full_years), "max_day": r1(np.nanmax(x)), "flags": dict(counts),
            "n_flags": len(flags), "dups": dup_count[c], "score": score,
            "neighbours": [codes[j] for j, _ in neigh[i]], **loc,
            "loc_source": "NWDP Rainfall Manual Daily Karnataka (station metadata)",
        }
        feats.append(feature(Point(lon[i], lat[i]), props))
        annual_tbl[c] = [annual[y] for y in range(START.year, END.year + 1)]
        write_json(OUT / "rain" / f"{c}.json", {
            "code": c, "name": names[c], "start": START.isoformat(),
            "daily": [None if np.isnan(v) else round(float(v), 1) for v in x],
            "years": list(range(START.year, END.year + 1)),
            "annual": [annual[y] for y in range(START.year, END.year + 1)],
            "rainy_days": [rainy[y] for y in range(START.year, END.year + 1)],
            "monthly_normal": clim, "warn_levels": [round(warn[m], 1) for m in range(1, 13)],
            "flags": sorted(flags, key=lambda f: f["d"]),
        })

    ranked = sorted(feats, key=lambda f: -f["properties"]["score"])
    for r, f in enumerate(ranked, 1):
        f["properties"]["rank"] = r
    write_geojson(OUT / "rain_stations.geojson", feats, {
        "source": "KWRIS daily rainfall (Inputs/GHATAPRABHA RF KWRIS 1991-2025.xlsx)",
        "rules": {"P1": "repeated dates", "P2": "negative value", "P3": f"> {P3_CEILING:.0f} mm/day ceiling",
                  "P4": "above monthly warning level (mean + 1.96 sd), >= 50 mm",
                  "S2": f"differs from inverse-distance neighbour estimate by > {S2_ABS_MM:.0f} mm",
                  "S5": f">= {S5_MIN_RUN} monsoon zero days while neighbours report rain",
                  "S7": "annual total outside warning band and not matched by neighbours"}})
    write_json(OUT / "rain_annual.json", {"years": [START.year, END.year], "stations": annual_tbl})


# ------------------------------------------------------------------ reservoirs
RESERVOIR_SITES = {  # dam locations from the National Register of Large Dams (via India-WRIS); checked in 08_official.py
    "Hidkal Dam": {"lon": 74.64278, "lat": 16.14306, "loc_source": "NRLD KA06HH0107",
                   "aka": "Raja Lakhamagouda Dam", "river": "Ghataprabha"},
    "Markandeya Dam": {"lon": 74.64444, "lat": 16.01889, "loc_source": "NRLD KA06HH0233",
                       "aka": "Markandeya Dam, Shirur", "river": "Markandeya"},
}


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def parse_date(s):
    d, m, y = s[:10].split("-")
    return date(int(y), int(m), int(d))


def reservoirs():
    print("Reservoirs (NWDP Reservoir Data Manual Daily Karnataka) ...")
    recs = read_json(RAW / "nwdp" / "reservoirs.json")
    by = defaultdict(dict)
    for r in recs:
        by[r["Reservoir Name"]][parse_date(r["Monitoring Date"])] = r
    feats = []
    for name, rows in by.items():
        site = RESERVOIR_SITES.get(name)
        if not site:
            print(f"  no location for {name}, skipped")
            continue
        ds = sorted(rows)
        cols = {"pct": "Percentage Full", "level_ft": "Reservoir Level (ft)", "gross": "Gross Capacity (TMC)",
                "live": "Live Capacity (TMC)", "inflow": "Inflow (Cusecs)", "outflow": "Outflow to River (Cusecs)",
                "canal": "Canal Withdrawal (Cusecs)"}
        series = {k: [num(rows[d].get(v)) for d in ds] for k, v in cols.items()}
        last = rows[ds[-1]]
        design = num(last.get("Design Gross Capacity (TMC)"))
        # Fill % full from gross storage where the field is blank (older records)
        series["pct"] = [p if p is not None else (round(100 * g / design, 1) if g is not None and design else None)
                         for p, g in zip(series["pct"], series["gross"])]
        slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
        write_json(OUT / "res" / f"{slug}.json", {"name": name, "dates": [d.isoformat() for d in ds], **series,
                                                  "units": {"storage": "TMC (thousand million cubic feet)",
                                                            "flow": "cusecs"}})
        props = {"name": name, "slug": slug, **{k: v for k, v in site.items() if k not in ("lon", "lat")},
                 "design_tmc": design, "first": ds[0].isoformat(), "last": ds[-1].isoformat(), "n": len(ds),
                 "latest_pct": series["pct"][-1], "latest_gross": series["gross"][-1],
                 "latest_inflow": series["inflow"][-1], "latest_canal": series["canal"][-1],
                 **locate(site["lon"], site["lat"])}
        feats.append(feature(Point(site["lon"], site["lat"]), props))
    write_geojson(OUT / "reservoirs.geojson", feats, {"source": "NWDP / Karnataka Water Resources Department"})


# ------------------------------------------------------------------ discharge
# Neither the NWDP nor the WIMS position for Hudli lies on a mapped river; the others sit on their river.
LOC_NOTES = {"KKGBH3IBGM20": "Location approximate: the published coordinates are about 1.5 km from the nearest mapped river."}

def discharge():
    print("River discharge (NWDP Discharge Gauge Manual Daily Karnataka) ...")
    recs = read_json(RAW / "nwdp" / "discharge.json")
    by = defaultdict(dict)
    meta = {}
    for r in recs:
        v = num(r.get("Water Discharge"))
        by[r["Station Code"]][parse_date(r["Monitoring Date"])] = v
        meta[r["Station Code"]] = r
    feats = []
    for code, rows in by.items():
        m = meta[code]
        ds = sorted(rows)
        vals = [rows[d] for d in ds]
        arr = np.array([v for v in vals if v is not None])
        rounds = int(np.sum(arr == np.round(arr.max())) if arr.size else 0)
        write_json(OUT / "q" / f"{code}.json", {"code": code, "name": m["Location Name"],
                                                "dates": [d.isoformat() for d in ds], "q": vals,
                                                "units": "m3/s (as reported by NWDP)"})
        lon, lat = float(m["Longitude"]), float(m["Latitude"])
        props = {"code": code, "name": m["Location Name"], "district": m.get("District"),
                 "first": ds[0].isoformat(), "last": ds[-1].isoformat(), "n": len(ds),
                 "mean_q": r1(arr.mean()), "max_q": r1(arr.max()),
                 "note": (f"maximum {arr.max():.0f} occurs {rounds}x - possible rating-curve cap"
                          if rounds > 3 else None),
                 "loc_note": LOC_NOTES.get(code), **locate(lon, lat)}
        feats.append(feature(Point(lon, lat), props))
    write_geojson(OUT / "discharge.geojson", feats, {"source": "NWDP / KWRIS stream gauges"})


# ------------------------------------------------------------------ groundwater
def groundwater():
    print("Groundwater (NWDP Ground Water Level Manual Monthly Karnataka) ...")
    recs = read_json(RAW / "nwdp" / "groundwater.json")
    by = defaultdict(dict)
    meta = {}
    for r in recs:
        v = num(r.get("Ground Water Level"))
        if v is None:
            continue
        by[r["Station Code"]][parse_date(r["Monitoring Date"])] = v
        meta[r["Station Code"]] = r
    feats = []
    for code, rows in by.items():
        m = meta[code]
        ds = sorted(rows)
        vals = [rows[d] for d in ds]
        # Trend over the last 10 years of record (m/yr; positive = water table getting deeper)
        t = np.array([(d - ds[-1]).days / 365.25 for d in ds])
        recent = t >= -10
        trend = None
        if recent.sum() >= 24:
            trend = round(float(np.polyfit(t[recent], np.array(vals)[recent], 1)[0]), 3)
        pre = [rows[d] for d in ds if d.month == 5 and d.year == ds[-1].year] or \
              [rows[d] for d in ds if d.month == 5 and d.year == ds[-1].year - 1]
        lon, lat = float(m["Longitude"]), float(m["Latitude"])
        write_json(OUT / "gw" / f"{code}.json", {"code": code, "dates": [d.isoformat() for d in ds],
                                                 "level": vals, "units": "m below ground level"})
        props = {"code": code, "block": m.get("Block"), "gp": None if m.get("GP Name") in ("-", None) else m["GP Name"],
                 "district": m.get("District"), "first": ds[0].isoformat(), "last": ds[-1].isoformat(),
                 "n": len(ds), "latest": vals[-1], "latest_date": ds[-1].isoformat(),
                 "premonsoon": pre[0] if pre else None, "trend_m_yr": trend, **locate(lon, lat)}
        feats.append(feature(Point(lon, lat), props))
    write_geojson(OUT / "groundwater.geojson", feats, {"source": "NWDP / KWRIS groundwater monitoring"})


if __name__ == "__main__":
    rainfall()
    reservoirs()
    discharge()
    groundwater()
