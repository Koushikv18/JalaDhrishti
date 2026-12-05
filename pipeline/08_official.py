"""Official reference layers and cross-checks.

Fetches from India-WRIS (the Government of India's water resources information system):
  * the WSHED watershed atlas: the watersheds that make up the Ghataprabha (an official-source outline)
  * Water Resource Project command areas (irrigation commands) overlapping the basin
  * the National Register of Large Dams (NRLD) records for Hidkal and Markandeya
  * the WIMS station registry, to check our station codes and locations
and compares our data with them, with Central Water Commission (CWC) weekly reservoir bulletins,
and with NWDP's copy of the KWRIS rainfall record.

Outputs (web/data):
  wris_basin.geojson       official-source outline (union of India-WRIS watersheds) + its watersheds
  command_areas.geojson    irrigation command areas overlapping the basin
  validation.json          every check, its numbers and a plain-language verdict
"""
import io
import json
import math
import re

import numpy as np
import pandas as pd
import requests
from pyproj import Geod
from shapely.geometry import Point, mapping, shape
from shapely.ops import unary_union

from common import INPUTS, OUT, RAW, UA, feature, read_json, write_geojson, write_json

ARC = "https://arc.indiawris.gov.in/server/rest/services"
WSHED = f"{ARC}/HydrologicalData/Hydrological_Data/MapServer/3/query"
WRP = f"{ARC}/DataDownload/Water_Resource_Project_Data/MapServer"   # 3 = DAM (NRLD), 7 = WRPCOMMAND
WIMS = f"{ARC}/DataDownload/Water_Information_Management_System_WIMS_data/MapServer/5/query"
NWDP = "https://nwdp.nwic.gov.in/api/3/action/datastore_search"
CWC_BULLETINS = ["bulletin-08-05-2025.pdf", "fb-01052025.pdf", "fb-24042025.pdf"]

PUBLISHED_K3_KM2 = 8829      # Ghataprabha sub-basin (K3); SWAT study and IISc (see README §5.0)
PUBLISHED_HIDKAL_KM2 = 1412  # Hidkal catchment; peer-reviewed dam-break study (see README §5.0)
TMC_PER_MCM = 1 / 28.3168
FT, TMC_BCM = 0.3048, 0.0283168

CACHE = RAW / "indiawris"
GEOD = Geod(ellps="WGS84")
H = {"User-Agent": UA}


def area_km2(g):
    return abs(GEOD.geometry_area_perimeter(g)[0]) / 1e6


def km(a, b):
    return GEOD.inv(a[0], a[1], b[0], b[1])[2] / 1000


def cached_json(name, fn):
    path = CACHE / name
    if path.exists():
        return json.loads(path.read_text())
    CACHE.mkdir(parents=True, exist_ok=True)
    data = fn()
    path.write_text(json.dumps(data))
    return data


def arc_query(url, **params):
    p = {"f": "json", "outSR": 4326, "inSR": 4326, "returnGeometry": "false", **params}
    r = requests.get(url, params=p, headers=H, timeout=300)
    r.raise_for_status()
    d = r.json()
    if "error" in d:
        raise RuntimeError(f"{url}: {d['error']}")
    return d


basin = shape(read_json(OUT / "basin.geojson")["features"][0]["geometry"])
gauges = read_json(OUT / "rain_stations.geojson")["features"]
checks = []


def check(key, title, verdict, **numbers):
    checks.append({"key": key, "title": title, "verdict": verdict, **numbers})
    print(f"  [{key}] {verdict}")


# ------------------------------------------------------------------ 1. official-source outline
def official_outline():
    print("India-WRIS watersheds ...")
    fc = cached_json("wshed.geojson", lambda: requests.get(WSHED, params={
        "geometry": "73.8,15.55,76.05,16.65", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "outFields": "wsconc,area_sqkm", "returnGeometry": "true",
        "outSR": 4326, "f": "geojson"}, headers=H, timeout=300).json())
    # A watershed belongs to the Ghataprabha when most of it lies inside the derived outline.
    # (The split is clean: members are >= 98 % inside, all others <= 1 %.)
    members = []
    for f in fc["features"]:
        g = shape(f["geometry"]).buffer(0)
        if g.intersection(basin).area / g.area >= 0.5:
            members.append((f["properties"]["wsconc"], f["properties"]["area_sqkm"], g))
    members.sort()
    outline = unary_union([g for *_, g in members])
    inter, union = outline.intersection(basin), outline.union(basin)
    ring = max(outline.geoms, key=lambda p: p.area).exterior if outline.geom_type == "MultiPolygon" else outline.exterior
    offs = [basin.exterior.distance(Point(c)) * 111.32 for c in ring.coords[::3]]
    feats = [feature(outline.simplify(0.0005), {"kind": "outline", "source": "India-WRIS WSHED",
                                                 "watersheds": [c for c, *_ in members],
                                                 "area_km2": round(area_km2(outline))})]
    feats += [feature(g.simplify(0.0005), {"kind": "watershed", "code": c, "area_km2": round(a)}) for c, a, g in members]
    write_geojson(OUT / "wris_basin.geojson", feats, {"source": "India-WRIS Hydrological_Data / WSHED"})
    ours, wris = area_km2(basin), area_km2(outline)
    inside = sum(outline.contains(shape(g["geometry"])) for g in gauges)
    check("boundary", "Basin outline against India-WRIS watersheds",
          f"{100 * area_km2(inter) / area_km2(union):.1f}% overlap; median boundary offset {np.median(offs) * 1000:.0f} m",
          iou=round(100 * area_km2(inter) / area_km2(union), 1), offset_median_m=round(float(np.median(offs)) * 1000),
          offset_p95_m=round(float(np.percentile(offs, 95)) * 1000), ours_km2=round(ours), wris_km2=round(wris),
          watersheds=f"{members[0][0]}–{members[-1][0]}", n_watersheds=len(members))
    check("area", "Basin area against the published K3 area",
          f"{round(ours):,} km² derived, {round(wris):,} km² India-WRIS, {PUBLISHED_K3_KM2:,} km² published",
          ours_km2=round(ours), wris_km2=round(wris), published_km2=PUBLISHED_K3_KM2,
          diff_pct=round(100 * (ours - PUBLISHED_K3_KM2) / PUBLISHED_K3_KM2, 1))
    check("gauges_inside", "Rain gauges inside the outline",
          f"{inside} of {len(gauges)} inside the India-WRIS outline; {sum(g['properties']['in_basin'] for g in gauges)} inside the derived one",
          wris=inside, derived=sum(g["properties"]["in_basin"] for g in gauges), total=len(gauges))


# ------------------------------------------------------------------ 2. command areas
def command_areas():
    print("India-WRIS command areas ...")
    fc = cached_json("command.geojson", lambda: requests.get(f"{WRP}/7/query", params={
        "geometry": "73.99,15.74,75.86,16.46", "geometryType": "esriGeometryEnvelope", "inSR": 4326,
        "spatialRel": "esriSpatialRelIntersects", "outFields": "cname,type,status,area_ha", "returnGeometry": "true",
        "outSR": 4326, "f": "geojson"}, headers=H, timeout=300).json())
    feats = []
    for f in fc["features"]:
        g = shape(f["geometry"]).buffer(0)
        share = g.intersection(basin).area / g.area if g.area else 0
        if share < 0.05:
            continue
        p = f["properties"]
        feats.append(feature(g.simplify(0.0008), {"name": (p.get("cname") or "").strip(), "type": p.get("type"),
                                                   "status": p.get("status"), "area_km2": round((p.get("area_ha") or 0) / 100, 1),
                                                   "in_basin_pct": round(100 * share)}))
    write_geojson(OUT / "command_areas.geojson", feats, {
        "source": "India-WRIS Water Resource Project data (WRPCOMMAND)",
        "note": "Designed command areas of irrigation projects, not the area actually irrigated in a given year."})
    tot = {}
    for f in feats:
        tot[f["properties"]["name"]] = tot.get(f["properties"]["name"], 0) + f["properties"]["area_km2"]
    print("   ", {k: round(v) for k, v in sorted(tot.items(), key=lambda kv: -kv[1])[:6]})


# ------------------------------------------------------------------ 3. dams: NRLD against NWDP and our locations
def dams():
    print("NRLD dam records ...")
    d = cached_json("nrld.json", lambda: arc_query(f"{WRP}/3/query", where="dm_name IN ('Hidkal Dam','Markandeya Dam')",
                                                   outFields="nrld_no,dm_name,dm_lat,dm_long,frl,grs_stor_c,dm_height,dm_cmp_yr"))
    used = {f["properties"]["name"]: f for f in read_json(OUT / "reservoirs.geojson")["features"]}
    rows = []
    for rec in d["features"]:
        a = rec["attributes"]
        f = used.get(a["dm_name"])
        if not f:
            continue
        nrld_tmc = a["grs_stor_c"] * TMC_PER_MCM
        off = km(f["geometry"]["coordinates"], (a["dm_long"], a["dm_lat"]))
        rows.append({"dam": a["dm_name"], "nrld_no": a["nrld_no"], "nrld_gross_tmc": round(nrld_tmc, 2),
                     "nwdp_design_tmc": f["properties"]["design_tmc"], "frl_m": a["frl"], "location_offset_m": round(off * 1000)})
    check("dams", "Reservoir capacity and location against the National Register of Large Dams",
          "; ".join(f"{r['dam']}: {r['nrld_gross_tmc']} TMC (NRLD) vs {r['nwdp_design_tmc']} TMC (NWDP), map point {r['location_offset_m']} m from NRLD" for r in rows),
          rows=rows)
    # Area draining to Hidkal from HydroRIVERS at the NRLD dam point.
    hid = next(r for r in d["features"] if r["attributes"]["dm_name"] == "Hidkal Dam")["attributes"]
    rivers = read_json(OUT / "rivers.geojson")["features"]
    p = Point(hid["dm_long"], hid["dm_lat"])
    reach = min((f for f in rivers if f["properties"]["ord"] >= 4), key=lambda f: shape(f["geometry"]).distance(p))
    up = reach["properties"]["up_km2"]
    check("hidkal_catchment", "Area draining to Hidkal",
          f"{up:,.0f} km² derived (HydroRIVERS at the NRLD dam point) vs {PUBLISHED_HIDKAL_KM2:,} km² published "
          f"({100 * (up - PUBLISHED_HIDKAL_KM2) / PUBLISHED_HIDKAL_KM2:+.1f}%)",
          derived_km2=round(up), published_km2=PUBLISHED_HIDKAL_KM2)


# ------------------------------------------------------------------ 4. CWC bulletins against NWDP (Hidkal)
def cwc():
    print("CWC weekly bulletins ...")
    from pypdf import PdfReader
    (RAW / "cwc").mkdir(parents=True, exist_ok=True)
    nwdp = {}
    for r in read_json(RAW / "nwdp" / "reservoirs.json"):
        if r["Reservoir Name"] == "Hidkal Dam":
            dd = r["Monitoring Date"][:10]
            nwdp[f"{dd[6:10]}-{dd[3:5]}-{dd[0:2]}"] = r
    rows = []
    for name in CWC_BULLETINS:
        path = RAW / "cwc" / name
        if not path.exists():
            path.write_bytes(requests.get(f"https://cwc.gov.in/sites/default/files/{name}", headers=H, timeout=300).content)
        text = "\n".join(p.extract_text() or "" for p in PdfReader(io.BytesIO(path.read_bytes())).pages)
        # Summary-table row: "<n> GHATAPRABHA <FRL> <level> <live cap FRL> <live now> <dd.mm.yyyy> <% of live> ..."
        m = re.search(r"\bGHATAPRABHA\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(\d\d)\.(\d\d)\.(\d{4})\s+([\d.]+)", text)
        if not m:
            continue
        frl, level, live_cap, live, dd, mm, yy, pct = m.groups()
        iso = f"{yy}-{mm}-{dd}"
        n = nwdp.get(iso)
        if not n:
            continue
        rows.append({"date": iso, "cwc_level_m": float(level), "nwdp_level_m": round(float(n["Reservoir Level (ft)"]) * FT, 2),
                     "cwc_live_bcm": float(live), "nwdp_live_bcm": round(float(n["Live Capacity (TMC)"]) * TMC_BCM, 3)})
    lv = sum(abs(r["cwc_level_m"] - r["nwdp_level_m"]) <= 0.02 for r in rows)
    st = sum(abs(r["cwc_live_bcm"] - r["nwdp_live_bcm"]) <= 0.01 for r in rows)
    check("cwc", "Hidkal against CWC weekly reservoir bulletins",
          f"water level identical on {lv} of {len(rows)} dates; live storage within 0.01 BCM on {st} of {len(rows)}",
          rows=rows)


# ------------------------------------------------------------------ 5. KWRIS workbook against NWDP rainfall
def rainfall():
    print("KWRIS workbook against NWDP rainfall ...")
    res = {"1992-1994": "3ad24d69-a443-491d-9f70-c855d4686f5f", "2019-2020": "3fa95caa-4359-4766-9e8f-a86980910db5",
           "2023-2025": "656c5b3a-b6f5-44ee-adeb-710c015037a9"}
    codes = ["KK1GBGK71", "KK1GBGK120", "KK3IIBGM481", "KK1GBGK140", "KK1GBGK64"]
    wb = pd.read_excel(INPUTS / "GHATAPRABHA RF KWRIS 1991-2025.xlsx")
    wb.columns = ["basin", "sub", "code", "name", "day", "rf"]
    wb["day"] = pd.to_datetime(wb["day"])
    n = same = 0
    for code in codes:
        sub = wb[wb.code == code].set_index("day")["rf"]
        for label, rid in res.items():
            recs = cached_json(f"nwdp_rain_{code}_{label}.json", lambda rid=rid, code=code: requests.get(NWDP, params={
                "resource_id": rid, "filters": json.dumps({"Station Code": code}), "limit": 2000}, headers=H, timeout=300).json()["result"]["records"])
            for x in recs:
                d = pd.to_datetime(x["Monitoring Date"][:10], format="%d-%m-%Y")
                v = x.get("Rainfall (MM)")
                if d in sub.index and v not in (None, ""):
                    n += 1
                    same += abs(float(v) - float(sub[d])) < 0.05
    check("kwris_nwdp", "KWRIS rainfall workbook against NWDP",
          f"{same:,} of {n:,} sampled daily values identical (5 gauges; 1992–94, 2019–20, 2023–25)",
          compared=n, identical=same, gauges=codes)


# ------------------------------------------------------------------ 6. station registry (WIMS)
def stations():
    print("WIMS station registry ...")
    ours = {}
    for kind, fn in (("rain", "rain_stations"), ("discharge", "discharge"), ("groundwater", "groundwater")):
        for f in read_json(OUT / f"{fn}.geojson")["features"]:
            ours[f["properties"]["code"]] = (kind, f["geometry"]["coordinates"])

    def fetch():
        found, codes = {}, list(ours)
        for i in range(0, len(codes), 40):
            where = "station_code IN (%s)" % ",".join(f"'{c}'" for c in codes[i:i + 40])
            for f in arc_query(WIMS, where=where, outFields="station_code,station_name,agency_name,lat,long")["features"]:
                found[f["attributes"]["station_code"]] = f["attributes"]
        return found
    found = cached_json("wims_stations.json", fetch)
    rows = {}
    for kind in ("rain", "discharge", "groundwater"):
        mine = [c for c, (k, _) in ours.items() if k == kind]
        hit = [c for c in mine if c in found]
        offs = [km(ours[c][1], (found[c]["long"], found[c]["lat"])) for c in hit]
        rows[kind] = {"ours": len(mine), "in_wims": len(hit), "max_offset_km": round(max(offs), 2) if offs else None}
    check("stations", "Station codes and locations against the India-WRIS WIMS registry",
          f"rain {rows['rain']['in_wims']}/{rows['rain']['ours']} found (≤ {rows['rain']['max_offset_km']} km apart); "
          f"discharge {rows['discharge']['in_wims']}/{rows['discharge']['ours']} (WIMS coordinates are rounded; NWDP points sit on the river); "
          f"groundwater {rows['groundwater']['in_wims']}/{rows['groundwater']['ours']}", rows=rows)


# ------------------------------------------------------------------ 7. taluks
def taluks():
    names = {f["properties"]["name"].lower().replace(" ", "") for f in read_json(OUT / "taluks.geojson")["features"]}
    alias = {"hukeri": "hukeri", "bailhongal": "bailahongala", "belagavi": "belagavi", "rabkavibanhatti": "rabakavibanahatti"}
    nw = {v["Taluk"] for v in read_json(RAW / "nwdp" / "rain_stations.json").values()}
    ok = sum(alias.get(t.lower().replace(" ", ""), t.lower().replace(" ", "")) in names for t in nw)
    check("taluks", "Taluk layer against NWDP gauge metadata", f"{ok} of {len(nw)} taluks named in NWDP appear in the geoBoundaries taluk layer",
          matched=ok, total=len(nw))


if __name__ == "__main__":
    for step in (official_outline, command_areas, dams, cwc, rainfall, stations, taluks):
        step()
    write_json(OUT / "validation.json", {"checks": checks, "not_checked": [
        "Reservoir, discharge and groundwater values against KWRIS: login works, but every KWRIS data endpoint "
        "returns a web-server 404 (reported to kwris.helpdesk@aciwrm.org).",
        "An official Hidkal catchment figure: none found in CWC, NRLD or India-WRIS; the published figure is from a peer-reviewed study.",
    ]})
