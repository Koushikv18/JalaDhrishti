"""Build all Vrishabhavati dashboard data in web/data/ from Vrishabhavati-main/."""
import json
import math
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import numpy as np
import pandas as pd
import rasterio
from rasterio.mask import mask as rio_mask
from rasterio.merge import merge as rio_merge
from rasterio.warp import calculate_default_transform, reproject, Resampling
import requests
from PIL import Image
import shapefile
from shapely.geometry import shape, mapping, Point, LineString, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely.validation import make_valid

from common import ROOT, RAW, OUT, SOURCE_DIR, HYBAS_VRISH_IDS, MOUTH_REACH_ID, feature, write_json, write_geojson

KML_NS = "{http://www.opengis.net/kml/2.2}"

WORLDCOVER_PALETTE = {
    10: (0, 100, 0, 190),       # Tree cover
    20: (255, 187, 34, 170),    # Shrubland
    30: (255, 255, 76, 160),    # Grassland
    40: (240, 150, 255, 175),   # Cropland
    50: (250, 0, 0, 175),       # Built-up
    60: (180, 180, 180, 160),   # Bare / sparse
    80: (0, 100, 200, 210),     # Permanent water
    90: (0, 150, 160, 195),     # Herbaceous wetland
}

# SCS Curve Number lookup (USDA TR-55, Hydrologic Soil Group C, Antecedent Moisture Condition II — explicit assumptions)
SCS_CN_TABLE = [
    {"code": 10, "class": "Tree cover", "cn": 70, "rationale": "Woods/forest, good cover (HSG C)"},
    {"code": 20, "class": "Shrubland", "cn": 77, "rationale": "Brush/scrub, fair cover (HSG C)"},
    {"code": 30, "class": "Grassland", "cn": 79, "rationale": "Pasture/grassland, fair cover (HSG C)"},
    {"code": 40, "class": "Cropland", "cn": 85, "rationale": "Row crops / peri-urban agriculture (HSG C)"},
    {"code": 50, "class": "Built-up", "cn": 92, "rationale": "Urban / dense residential impervious (HSG C)"},
    {"code": 60, "class": "Bare / sparse", "cn": 91, "rationale": "Fallow / bare compacted soil (HSG C)"},
    {"code": 80, "class": "Permanent water", "cn": 98, "rationale": "Open water surface (direct runoff)"},
    {"code": 90, "class": "Wetland", "cn": 85, "rationale": "Herbaceous wetland / saturated margin (HSG C)"},
]
SCS_CN_MAP = {row["code"]: row["cn"] for row in SCS_CN_TABLE}
DEFAULT_OUTSIDE_WC_CN = 82.0  # Assumed peri-urban mixed HSG C fallback where tif1.tif does not cover


def scs_runoff_mm(rain_mm, cn):
    """Return SCS-CN runoff depth Q (mm) for rainfall P (mm) and Curve Number CN."""
    if rain_mm <= 0 or cn <= 0:
        return 0.0
    s = (25400.0 / cn) - 254.0
    ia = 0.2 * s
    if rain_mm <= ia:
        return 0.0
    return ((rain_mm - ia) ** 2) / (rain_mm + 0.8 * s)


def normalize_ward_name(name):
    """Normalize BBMP/GBA ward names (strip 'NN - ' prefix, trailing 'ward', punctuation/spaces)."""
    import re
    s = str(name or "").strip().lower()
    s = re.sub(r"^\d+\s*-\s*", "", s)
    s = re.sub(r"\bward\b", "", s)
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return s


def drop_z(geom):
    """Strip Z coordinates from shapely geometry by rebuilding 2D GeoJSON."""
    g = mapping(geom)
    def strip(c):
        if isinstance(c[0], (int, float)):
            return [c[0], c[1]]
        return [strip(x) for x in c]
    return shape({"type": g["type"], "coordinates": strip(g["coordinates"])})


def parse_coords_text(text):
    pts = []
    for tok in (text or "").strip().split():
        parts = tok.split(",")
        if len(parts) >= 2:
            pts.append((float(parts[0]), float(parts[1])))
    return pts


def kml_geom(pm):
    """Extract a valid 2D shapely geometry from a KML Placemark."""
    geoms = []
    for pt in pm.findall(f".//{KML_NS}Point"):
        c = pt.find(f"{KML_NS}coordinates")
        if c is not None and c.text:
            pts = parse_coords_text(c.text)
            if pts and pts[0][0] != 0 and pts[0][1] != 0:
                geoms.append(Point(pts[0]))
    for ls in pm.findall(f".//{KML_NS}LineString"):
        c = ls.find(f"{KML_NS}coordinates")
        if c is not None and c.text:
            pts = parse_coords_text(c.text)
            if len(pts) >= 2:
                geoms.append(LineString(pts))
    for pg in pm.findall(f".//{KML_NS}Polygon"):
        outer = pg.find(f"{KML_NS}outerBoundaryIs/{KML_NS}LinearRing/{KML_NS}coordinates")
        if outer is not None and outer.text:
            ext = parse_coords_text(outer.text)
            if len(ext) >= 3:
                holes = []
                for inner in pg.findall(f"{KML_NS}innerBoundaryIs/{KML_NS}LinearRing/{KML_NS}coordinates"):
                    h = parse_coords_text(inner.text)
                    if len(h) >= 3:
                        holes.append(h)
                p = Polygon(ext, holes)
                if not p.is_valid:
                    p = make_valid(p)
                geoms.append(p)
    if not geoms:
        return None
    g = geoms[0] if len(geoms) == 1 else unary_union(geoms)
    return drop_z(g) if not g.is_empty else None


def read_kml_features(path):
    """Parse KML or KMZ into list of (geometry, properties)."""
    if path.suffix.lower() == ".kmz":
        with zipfile.ZipFile(path) as zf:
            kname = next(n for n in zf.namelist() if n.lower().endswith(".kml"))
            el = ET.fromstring(zf.read(kname))
    else:
        el = ET.fromstring(path.read_bytes())

    out = []
    for pm in el.findall(f".//{KML_NS}Placemark"):
        g = kml_geom(pm)
        if g is None or g.is_empty:
            continue
        props = {}
        nm = pm.find(f"{KML_NS}name")
        if nm is not None and nm.text and nm.text.strip():
            props["name"] = nm.text.strip()
        for sd in pm.findall(f".//{KML_NS}SimpleData"):
            k = sd.attrib.get("name")
            if k and sd.text is not None and sd.text.strip():
                props[k] = sd.text.strip()
        for d in pm.findall(f".//{KML_NS}Data"):
            k = d.attrib.get("name")
            val = d.find(f"{KML_NS}value")
            if k and val is not None and val.text and val.text.strip():
                props[k] = val.text.strip()
        out.append((g, props))
    return out


def haversine_km(a, b):
    r = 6371.0
    lon1, lat1, lon2, lat2 = map(math.radians, [a[0], a[1], b[0], b[1]])
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(h)))


def build_boundaries_and_drains():
    print("1. Building basin, sub-basins, GBA, and drain layers...")
    valleys = json.loads((SOURCE_DIR / "mod-foundation_valley_subbasins.geojson").read_text(encoding="utf-8"))
    vrish_feats = [f for f in valleys["features"] if f["properties"].get("valley") == "Vrishabhavati Valley"]
    vrish_geom = unary_union([shape(f["geometry"]) for f in vrish_feats])
    vrish_buf = vrish_geom.buffer(0.012)  # ~1.3 km margin around Vrishabhavati boundary

    write_geojson(
        OUT / "basin.geojson",
        [feature(vrish_geom, {
            "name": "Vrishabhavati Valley",
            "parent_basin": "Cauvery (via Arkavathi)",
            "area_km2": round(sum(f["properties"]["SUB_AREA"] for f in vrish_feats), 1),
        })],
    )

    VALLEY_COLORS = {
        "Vrishabhavati Valley": "#c47f17",
        "Hebbal Nagawara Valley": "#2b6f9e",
        "Koramangala Challaghatta Valley": "#3a7d44",
        "Arkavathi Valley": "#7a4fa0",
        "Suvarnamukhi Valley": "#b3402f",
    }

    sub_features = []
    ws_features = []
    valley_geoms = {}
    for f in valleys["features"]:
        p = f["properties"]
        gm = shape(f["geometry"])
        pt_in = gm.centroid
        if not gm.contains(pt_in):
            pt_in = gm.representative_point()
        is_v = p.get("valley") == "Vrishabhavati Valley"
        vname = p.get("valley") or "Other"
        valley_geoms.setdefault(vname, []).append(gm)
        props = {
            "id": p["HYBAS_ID"],
            "next": p["NEXT_DOWN"],
            "valley": vname,
            "name": f"{vname} ({'Upper' if p['HYBAS_ID'] == 4121591230 else 'Lower' if p['HYBAS_ID'] == 4121591400 else p['HYBAS_ID']})",
            "area_km2": p["SUB_AREA"],
            "up_area_km2": p["UP_AREA"],
            "pfaf": p["PFAF_ID"],
            "is_vrishabhavati": is_v,
            "fill_color": VALLEY_COLORS.get(vname, "#7a6a58"),
            "label_lon": round(pt_in.x, 5),
            "label_lat": round(pt_in.y, 5),
        }
        sub_features.append(feature(gm, props))
        if is_v:
            ws_features.append(feature(gm, props))

    write_geojson(OUT / "subbasins.geojson", sub_features)
    write_geojson(OUT / "watersheds.geojson", ws_features)

    # Shared boundaries (topographic valley divides) between distinct valleys
    divide_feats = []
    v_unions = {k: unary_union(gs) for k, gs in valley_geoms.items()}
    v_keys = sorted(v_unions)
    for i, k1 in enumerate(v_keys):
        for k2 in v_keys[i + 1:]:
            inter = v_unions[k1].boundary.intersection(v_unions[k2].boundary)
            if not inter.is_empty and inter.length > 0.002:
                divide_feats.append(feature(drop_z(inter), {
                    "name": f"{k1} / {k2} divide",
                    "vrish_divide": ("Vrishabhavati Valley" in (k1, k2)),
                }))
    write_geojson(OUT / "valley_divides.geojson", divide_feats)

    gba = json.loads((SOURCE_DIR / "mod-foundation_gba_boundary.geojson").read_text(encoding="utf-8"))
    gba_feats = [feature(drop_z(shape(f["geometry"])), {"name": "Greater Bengaluru Authority (GBA) boundary"}) for f in gba["features"]]
    write_geojson(OUT / "gba_boundary.geojson", gba_feats)

    # Primary & Secondary Drains (filtered to Vrishabhavati Valley)
    pd_gj = json.loads((SOURCE_DIR / "mod-foundation_primarydrains.geojson").read_text(encoding="utf-8"))
    prim_feats = []
    vrish_drain_nums = set()
    for f in pd_gj["features"]:
        p = f["properties"]
        if p.get("valley") != "Vrishabhavati Valley":
            continue
        dnum = p.get("Drain num") or f"PD-{p.get('fid')}"
        vrish_drain_nums.add(dnum)
        prim_feats.append(feature(drop_z(shape(f["geometry"])), {
            "name": f"Primary Drain {dnum}",
            "drain_num": dnum,
            "subvalley": p.get("subvalley"),
            "ward": p.get("ward_name"),
            "zone": p.get("corporatio"),
            "length_m": round(float(p["length_m"]), 1) if p.get("length_m") is not None else None,
            "status": p.get("Status") or "Mapped",
        }))
    write_geojson(OUT / "primary_drains.geojson", prim_feats)

    sd_gj = json.loads((SOURCE_DIR / "mod-foundation_secondarydrains.geojson").read_text(encoding="utf-8"))
    sec_feats = []
    for f in sd_gj["features"]:
        p = f["properties"]
        if p.get("valley") != "Vrishabhavati Valley":
            continue
        dnum = p.get("Drain num") or f"SD-{p.get('fid')}"
        vrish_drain_nums.add(dnum)
        sec_feats.append(feature(drop_z(shape(f["geometry"])), {
            "name": f"Secondary Drain {dnum}",
            "drain_num": dnum,
            "primary_drain": p.get("pri_Drain num"),
            "subvalley": p.get("subvalley"),
            "ward": p.get("ward_name"),
            "zone": p.get("corporatio"),
            "length_m": round(float(p["length_m"]), 1) if p.get("length_m") is not None else None,
        }))
    write_geojson(OUT / "secondary_drains.geojson", sec_feats)

    # Typology analysis along Vrishabhavati drains
    tp_gj = json.loads((SOURCE_DIR / "mod-foundation_typology_analysis.geojson").read_text(encoding="utf-8"))
    typ_feats = []
    for f in tp_gj["features"]:
        p = f["properties"]
        g = drop_z(shape(f["geometry"]))
        if p.get("Drain num") in vrish_drain_nums or vrish_buf.intersects(g):
            typ_feats.append(feature(g, {
                "name": f"{p.get('Drain num')} ({p.get('side', '')}) · {p.get('typology_name', p.get('typ'))}",
                "drain_num": p.get("Drain num"),
                "side": p.get("side"),
                "code": p.get("typ"),
                "typology": p.get("typology_name"),
            }))
    write_geojson(OUT / "typology.geojson", typ_feats)

    return vrish_geom, vrish_buf, ws_features


def build_kml_layers(vrish_geom, vrish_buf):
    print("2. Converting KML/KMZ layers for Vrishabhavati...")
    # Urban & rural lakes (named polygons) + lakes.kml + bbmp lakes.kml (points)
    named_lakes = read_kml_features(SOURCE_DIR / "urban and rural lakes.kmz")
    named_vrish = [(g, p) for g, p in named_lakes if vrish_buf.intersects(g)]
    named_union = unary_union([g for g, _ in named_vrish]) if named_vrish else None

    lakes_raw = read_kml_features(SOURCE_DIR / "lakes.kml")
    lake_feats = []
    for g, p in named_vrish:
        area_ha = round(g.area * 111.32 * 108.5 * 100, 2)
        lake_feats.append(feature(g.simplify(0.00005, preserve_topology=True), {
            "name": p.get("name") or "Named Lake",
            "source_layer": "Urban & Rural Lakes",
            "area_ha": area_ha,
            "in_vrishabhavati": vrish_geom.intersects(g),
        }))
    for idx, (g, p) in enumerate(lakes_raw, 1):
        if not vrish_buf.intersects(g):
            continue
        if named_union is not None and named_union.intersects(g):
            inter = named_union.intersection(g).area / max(g.area, 1e-12)
            if inter > 0.3:
                continue
        area_ha = round(g.area * 111.32 * 108.5 * 100, 2)
        lake_feats.append(feature(g.simplify(0.00005, preserve_topology=True), {
            "name": p.get("LULC_Desc_3") or p.get("LULC_Desc_2") or f"Lake #{p.get('OBJECTID', idx)}",
            "lulc": p.get("LULC_Desc_2"),
            "area_ha": area_ha,
            "in_vrishabhavati": vrish_geom.intersects(g),
        }))
    write_geojson(OUT / "waterbodies.geojson", lake_feats)

    # BBMP Lakes points
    bbmp_lakes = read_kml_features(SOURCE_DIR / "bbmp lakes.kml")
    bbmp_lake_feats = []
    for g, p in bbmp_lakes:
        if vrish_buf.intersects(g):
            bbmp_lake_feats.append(feature(g, {
                "name": p.get("Name of th") or p.get("name") or "BBMP Lake",
                "sl_no": p.get("Sl NO"),
                "in_vrishabhavati": vrish_geom.intersects(g),
            }))
    write_geojson(OUT / "bbmp_lakes.geojson", bbmp_lake_feats)

    # Ponds
    ponds = read_kml_features(SOURCE_DIR / "ponds.kml")
    pond_feats = [
        feature(g.simplify(0.00005, preserve_topology=True), {
            "name": p.get("LULC_Desc_3") or f"Pond #{p.get('OBJECTID', i)}",
            "in_vrishabhavati": vrish_geom.intersects(g),
        })
        for i, (g, p) in enumerate(ponds, 1) if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "ponds.geojson", pond_feats)

    # Wetlands
    wetlands = read_kml_features(SOURCE_DIR / "wetlands.kml")
    wet_feats = [
        feature(g.simplify(0.00005, preserve_topology=True), {
            "name": f"Wetland {p.get('KGISWetlandCode') or p.get('OBJECTID', i)}",
            "code": p.get("KGISWetlandCode"),
            "in_vrishabhavati": vrish_geom.intersects(g),
        })
        for i, (g, p) in enumerate(wetlands, 1) if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "wetlands.geojson", wet_feats)

    # BBMP Parks
    parks = read_kml_features(SOURCE_DIR / "bbmp parks.kml")
    park_feats = [
        feature(g, {
            "name": p.get("Data_ParksName") or f"Park #{p.get('OBJECTID', i)}",
            "ward_id": p.get("KGISWardID"),
            "in_vrishabhavati": vrish_geom.intersects(g),
        })
        for i, (g, p) in enumerate(parks, 1) if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "parks.geojson", park_feats)

    # Flood prone points (from flood prone.kml)
    floods = read_kml_features(SOURCE_DIR / "flood prone.kml")
    flood_feats = [
        feature(g, {
            "name": p.get("name") or f"Flood Point #{p.get('OBJECTID', i)}",
            "category": "Flood-prone hotspot",
            "in_vrishabhavati": vrish_geom.intersects(g),
        })
        for i, (g, p) in enumerate(floods, 1) if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "flood_prone.geojson", flood_feats)

    # Vulnerable locations (from culnerable.kml)
    vulns = read_kml_features(SOURCE_DIR / "culnerable.kml")
    vuln_feats = [
        feature(g, {
            "name": p.get("LocationName") or f"Vulnerable Spot #{p.get('OBJECTID', i)}",
            "ward": p.get("WARD_NAME"),
            "ward_no": p.get("WARDNO"),
            "zone": p.get("ZONE"),
            "in_vrishabhavati": vrish_geom.intersects(g),
        })
        for i, (g, p) in enumerate(vulns, 1) if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "vulnerable.geojson", vuln_feats)

    # Slopes
    slopes = read_kml_features(SOURCE_DIR / "slopes.kml")
    slope_feats = [
        feature(g.simplify(0.0001, preserve_topology=True), {
            "name": p.get("DESCRIPTIO") or p.get("SLOPE") or "Slope zone",
            "slope": p.get("SLOPE"),
            "description": p.get("DESCRIPTIO"),
        })
        for g, p in slopes if vrish_buf.intersects(g)
    ]
    write_geojson(OUT / "slopes.geojson", slope_feats)

    # Eco-sensitive zone (Bannerghatta ESZ)
    esz = read_kml_features(SOURCE_DIR / "ecosensitive zones.kml")
    esz_feats = [
        feature(g.simplify(0.0002, preserve_topology=True), {
            "name": p.get("Name_of_th") or p.get("name") or "Eco-sensitive Zone",
            "wls": p.get("WLS"),
        })
        for g, p in esz
    ]
    write_geojson(OUT / "ecosensitive.geojson", esz_feats)


def build_mod_extra_layers(vrish_geom, vrish_buf):
    print("2b. Building wards, lost/existing lakes, and audit bottleneck layers from mod_extra...")
    extra = SOURCE_DIR / "mod_extra"
    if not extra.exists():
        return [], [], [], []

    # Load grievance counts per ward (All Jan-Jun 2025 and May-Jun 2025 monsoon onset)
    g = pd.read_csv(SOURCE_DIR / "grievnace.csv", usecols=["Complaint ID", "Category", "Sub Category", "Grievance Date", "Ward Name"], low_memory=False)
    g["dt"] = pd.to_datetime(g["Grievance Date"], errors="coerce")
    cat = g["Category"].fillna("").astype(str)
    sub = g["Sub Category"].fillna("").astype(str)
    is_drain = cat.str.contains("Storm", case=False) | sub.str.contains("drain|SWD|sewage|stagnation|flood|overflow", case=False)
    is_lake = cat.str.contains("Lake", case=False) | sub.str.contains("lake", case=False)
    is_water_only = (cat.str.contains("Water", case=False) | sub.str.contains("water|leakage", case=False)) & ~is_drain & ~is_lake
    is_w = is_drain | is_lake | is_water_only
    g["wkey"] = g["Ward Name"].map(normalize_ward_name)
    w_tot = g.groupby("wkey").size().to_dict()
    w_wat = g[is_w].groupby("wkey").size().to_dict()
    w_water_only = g[is_water_only].groupby("wkey").size().to_dict()
    w_drain = g[is_drain].groupby("wkey").size().to_dict()
    w_lake = g[is_lake].groupby("wkey").size().to_dict()
    w_wat_mj = g[is_w & (g["dt"].dt.month >= 5)].groupby("wkey").size().to_dict()

    wards_raw = json.loads((extra / "gba_wards.geojson").read_text(encoding="utf-8"))
    ward_feats = []
    for f in wards_raw["features"]:
        gm = drop_z(shape(f["geometry"]))
        if not vrish_buf.intersects(gm):
            continue
        p = f["properties"]
        wn = p.get("ward_name") or p.get("ac") or f"Ward {p.get('ward_id')}"
        wkey = normalize_ward_name(wn)
        area_km2 = round(gm.area * 111.32 * 108.5, 3)
        ward_feats.append(feature(gm.simplify(0.00008, preserve_topology=True), {
            "name": wn,
            "ward_id": p.get("ward_id"),
            "corporation": p.get("Corporation"),
            "assembly": p.get("ac"),
            "area_km2": area_km2,
            "total_complaints": int(w_tot.get(wkey, 0)),
            "water_complaints": int(w_wat.get(wkey, 0)),
            "water_only_complaints": int(w_water_only.get(wkey, 0)),
            "drain_complaints": int(w_drain.get(wkey, 0)),
            "lake_complaints": int(w_lake.get(wkey, 0)),
            "mayjun_water_complaints": int(w_wat_mj.get(wkey, 0)),
            "complaint_period": "Jan-Jun 2025",
            "in_vrishabhavati": vrish_geom.intersects(gm),
        }))
    write_geojson(OUT / "wards.geojson", ward_feats)

    def filter_lakes(fname, is_lost):
        raw = json.loads((extra / fname).read_text(encoding="utf-8"))
        out = []
        for f in raw["features"]:
            gm = drop_z(shape(f["geometry"]))
            if not vrish_buf.intersects(gm):
                continue
            p = f["properties"]
            area_ha = round(gm.area * 111.32 * 108.5 * 100, 2)
            pt_in = gm.centroid
            if not gm.contains(pt_in):
                pt_in = gm.representative_point()
            out.append(feature(gm.simplify(0.00005, preserve_topology=True), {
                "name": p.get("name") or ("Lost Lake" if is_lost else "Existing Lake"),
                "year": p.get("year"),
                "status": p.get("status") or p.get("Status") or ("Lost" if is_lost else "Existing"),
                "custodian": p.get("custodian"),
                "area_ha": area_ha,
                "label_lon": round(pt_in.x, 5),
                "label_lat": round(pt_in.y, 5),
                "in_vrishabhavati": vrish_geom.intersects(gm),
            }))
        return out

    ex_feats = filter_lakes("lakes_existing.geojson", False)
    lost_feats = filter_lakes("lakes_lost.geojson", True)
    write_geojson(OUT / "lakes_existing.geojson", ex_feats)
    write_geojson(OUT / "lakes_lost.geojson", lost_feats)

    # Audit bottleneck points from form-1, form-2, form-3
    bneck_feats = []
    f1 = pd.read_csv(extra / "form-1.csv", low_memory=False).iloc[1:]
    f2 = pd.read_csv(extra / "form-2.csv", low_memory=False).iloc[1:]
    f3 = pd.read_csv(extra / "form-3.csv", low_memory=False).iloc[1:]

    for _, r in f2.iterrows():
        try:
            lat, lon = float(r["lat"]), float(r["long"])
        except Exception:
            continue
        pt_g = Point(lon, lat)
        if not vrish_buf.contains(pt_g):
            continue
        stag = str(r.get("water_stagnant", "")).strip()
        sw_in = str(r.get("sw_inside", "")).strip()
        unauth = str(r.get("unauthorised_inlets", "")).strip()
        issues = []
        if stag == "Stagnant":
            issues.append("Stagnant flow")
        if sw_in in ("1", "Yes", "yes", "True"):
            issues.append("Solid waste in drain")
        if unauth in ("1", "Yes", "yes", "True"):
            issues.append("Unauthorised inlet")
        sev = "High" if (stag == "Stagnant" and len(issues) >= 2) else ("Medium" if issues else "Observed")
        bneck_feats.append(feature(pt_g, {
            "name": f"Drain {r.get('swd_number') or 'Audit'} · {r.get('location') or 'Spot'}",
            "swd_number": None if pd.isna(r.get("swd_number")) else str(r.get("swd_number")),
            "location": None if pd.isna(r.get("location")) else str(r.get("location")),
            "water_stagnant": stag or None,
            "issues": ", ".join(issues) if issues else "Flowing / audited",
            "severity": sev,
            "source_form": "Form 2 (Water & Waste Audit)",
        }))

    for _, r in f3.iterrows():
        try:
            lat, lon = float(r["lat"]), float(r["long"])
        except Exception:
            continue
        pt_g = Point(lon, lat)
        if not vrish_buf.contains(pt_g):
            continue
        fh = str(r.get("flood_history", "")).strip()
        if fh.lower() != "yes":
            continue
        bneck_feats.append(feature(pt_g, {
            "name": f"Flood History · {r.get('drain_number') or ''} {r.get('location') or ''}".strip(),
            "swd_number": None if pd.isna(r.get("drain_number")) else str(r.get("drain_number")),
            "location": None if pd.isna(r.get("location")) else str(r.get("location")),
            "flood_height": None if pd.isna(r.get("flood_height")) else str(r.get("flood_height")),
            "last_flooded": None if pd.isna(r.get("last_flooded")) else str(r.get("last_flooded")),
            "severity": "High",
            "source_form": "Form 3 (Community Flood History)",
        }))

    for _, r in f1.iterrows():
        try:
            lat, lon = float(r["lat"]), float(r["long"])
        except Exception:
            continue
        pt_g = Point(lon, lat)
        if not vrish_buf.contains(pt_g):
            continue
        sw = str(r.get("solid_waste", "")).strip()
        obs = str(r.get("obstructed_ii", "")).strip()
        if sw == "1" or obs == "1":
            bneck_feats.append(feature(pt_g, {
                "name": f"Blocked Structure · {r.get('swd_number') or ''} {r.get('location') or ''}".strip(),
                "swd_number": None if pd.isna(r.get("swd_number")) else str(r.get("swd_number")),
                "location": None if pd.isna(r.get("location")) else str(r.get("location")),
                "issues": "Obstructed bridge/culvert or solid waste",
                "severity": "High",
                "source_form": "Form 1 (Drain Structure Audit)",
            }))

    write_geojson(OUT / "bottlenecks.geojson", bneck_feats)
    return ward_feats, ex_feats, lost_feats, bneck_feats


def build_cascade_graph():
    print("3b. Building AQUA CASCADE SCS-CN runoff & lake-storage network data...")
    basin_geom = unary_union([shape(f["geometry"]) for f in json.loads((OUT / "basin.geojson").read_text(encoding="utf-8"))["features"]])
    rivers = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]
    bneck = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "bottlenecks.geojson").exists() else []
    flood = json.loads((OUT / "flood_prone.geojson").read_text(encoding="utf-8"))["features"]
    vuln = json.loads((OUT / "vulnerable.geojson").read_text(encoding="utf-8"))["features"]
    lost = json.loads((OUT / "lakes_lost.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "lakes_lost.geojson").exists() else []
    ex_lakes = json.loads((OUT / "lakes_existing.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "lakes_existing.geojson").exists() else []
    pdrains = json.loads((OUT / "primary_drains.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "primary_drains.geojson").exists() else []
    sdrains = json.loads((OUT / "secondary_drains.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "secondary_drains.geojson").exists() else []
    wards = json.loads((OUT / "wards.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "wards.geojson").exists() else []
    typ = json.loads((OUT / "typology.geojson").read_text(encoding="utf-8"))["features"]

    # Verified deduplicated lake areas (inside Vrishabhavati boundary vs 1.3 km buffered layer)
    def lake_area_stats(feats):
        geoms_all = [shape(f["geometry"]) for f in feats]
        geoms_in = [shape(f["geometry"]).intersection(basin_geom) for f in feats if shape(f["geometry"]).intersects(basin_geom)]
        raw_sum = sum(f["properties"].get("area_ha", 0) for f in feats)
        union_all = unary_union(geoms_all).area * 111.32 * 108.5 * 100 if geoms_all else 0.0
        union_in = unary_union(geoms_in).area * 111.32 * 108.5 * 100 if geoms_in else 0.0
        count_in = sum(1 for f in feats if f["properties"].get("in_vrishabhavati"))
        return {
            "count_inside_basin": count_in,
            "area_inside_basin_ha": round(union_in, 2),
            "count_with_buffer": len(feats),
            "area_with_buffer_union_ha": round(union_all, 2),
            "area_with_buffer_raw_sum_ha": round(raw_sum, 2),
        }

    lake_storage = {
        "lost": lake_area_stats(lost),
        "existing": lake_area_stats(ex_lakes),
        "default_depth_m": 1.0,
        "depth_range_m": [0.5, 2.0],
        "note": "Union area removes minor polygon overlaps; inside-basin area clips strictly to Vrishabhavati boundary.",
    }

    dem_path = ensure_copernicus_dem()
    wc_path = SOURCE_DIR / "tif1.tif"
    nodes = []
    with rasterio.open(dem_path) as dem, rasterio.open(wc_path) as wc:
        dem_band = dem.read(1)
        wc_bounds = wc.bounds
        for rf in rivers:
            p = rf["properties"]
            geom = shape(rf["geometry"])
            buf = geom.buffer(0.015)  # ~1.6 km corridor
            coords = list(geom.coords)
            e_ends = sample_dem_channel_min(dem, dem_band, [coords[0], coords[-1]])
            if e_ends[0] is not None and e_ends[1] is not None:
                slope_mpkm = round(min(40.0, max(0.0, (e_ends[0] - e_ends[1]) / max(p["len_km"], 0.2))), 2)
            else:
                slope_mpkm = 0.0

            nb_hi = sum(1 for f in bneck if f["properties"].get("severity") == "High" and buf.intersects(shape(f["geometry"])))
            nb_all = sum(1 for f in bneck if buf.intersects(shape(f["geometry"])))
            nf = sum(1 for f in flood if buf.intersects(shape(f["geometry"])))
            nv = sum(1 for f in vuln if buf.intersects(shape(f["geometry"])))
            lost_near = [f for f in lost if buf.intersects(shape(f["geometry"]))]
            ex_near = [f for f in ex_lakes if buf.intersects(shape(f["geometry"]))]
            nl = len(lost_near)
            ne = len(ex_near)
            lost_ha = round(sum(f["properties"].get("area_ha", 0) for f in lost_near), 2)
            ex_ha = round(sum(f["properties"].get("area_ha", 0) for f in ex_near), 2)
            nd = sum(1 for f in pdrains + sdrains if buf.intersects(shape(f["geometry"])))
            nt = sum(1 for f in typ if buf.intersects(shape(f["geometry"])))
            w_names = [f["properties"]["name"] for f in wards if buf.intersects(shape(f["geometry"]))]

            built_pct = None
            cn = DEFAULT_OUTSIDE_WC_CN
            cn_assumed = True
            wc_cov_pct = 0.0
            bx0, by0, bx1, by1 = buf.bounds
            if bx1 > wc_bounds.left and bx0 < wc_bounds.right and by1 > wc_bounds.bottom and by0 < wc_bounds.top:
                try:
                    out_img, _ = rio_mask(wc, [mapping(buf)], crop=True)
                    vals = out_img[0]
                    valid = vals[vals > 0]
                    if valid.size >= 100:
                        wc_cov_pct = round(100.0 * float(valid.size) / float(vals.size), 1)
                        built_pct = round(100.0 * float((valid == 50).sum()) / float(valid.size), 1)
                        cn_vals = np.array([SCS_CN_MAP.get(int(v), DEFAULT_OUTSIDE_WC_CN) for v in valid], dtype=np.float64)
                        cn = round(float(cn_vals.mean()), 1)
                        cn_assumed = False
                except Exception:
                    pass

            # Reference 90 mm storm local runoff
            q90_mm = scs_runoff_mm(90.0, cn)
            local_90_m3 = q90_mm * float(p["catch_km2"]) * 1000.0
            corr_km2 = max(1.0, float(p["catch_km2"]))
            typ_km = sum(shape(f["geometry"]).intersection(buf).length * 111.0 for f in typ if shape(f["geometry"]).intersects(buf))
            # Physical local waterlogging risk (area-normalized local drivers only, no upstream accumulation)
            slope_deg_approx = math.degrees(math.atan(slope_mpkm / 1000.0))
            local_raw = (
                1.0 / (1.0 + slope_deg_approx / 2.0)
                + ((built_pct if built_pct is not None else 75.0) / 100.0)
                + math.log1p(nb_hi / corr_km2)
                + math.log1p((lost_ha / 100.0) / corr_km2 * 20.0)
                + math.log1p(typ_km / corr_km2)
                + math.log1p((nf + 0.5 * nv) / corr_km2)
            )
            local_risk_index = min(99, round(100.0 * (1.0 - math.exp(-local_raw / 3.5))))

            nodes.append({
                "id": p["id"],
                "next": p["next"],
                "name": p["name"],
                "ord": p["ord"],
                "len_km": p["len_km"],
                "up_km2": p["up_km2"],
                "catch_km2": p["catch_km2"],
                "slope_mpkm": slope_mpkm,
                "built_up_pct": built_pct,
                "wc_coverage_pct": wc_cov_pct,
                "cn": cn,
                "cn_assumed": cn_assumed,
                "local_risk_index": local_risk_index,
                "ref_90mm_runoff_mm": round(q90_mm, 1),
                "ref_90mm_local_m3": round(local_90_m3),
                "ref_90mm_local_litres": round(local_90_m3 * 1000.0),
                "bottlenecks": nb_hi,
                "audit_points": nb_all,
                "drains": nd,
                "has_audit_data": bool(nb_all > 0 or nd > 0),
                "flood_spots": nf,
                "vulnerable_spots": nv,
                "lost_lakes": nl,
                "lost_lake_ha": lost_ha,
                "lost_lake_top": sorted(
                    [{"name": f["properties"]["name"], "area_ha": f["properties"].get("area_ha", 0)} for f in lost_near],
                    key=lambda x: -x["area_ha"],
                )[:3],
                "existing_lakes": ne,
                "existing_lake_ha": ex_ha,
                "typology_segments": nt,
                "wards": sorted(set(w_names))[:8],
            })

    # Compute routed reference 90 mm runoff volumes along DAG
    by_id = {n["id"]: n for n in nodes}
    kids = {n["id"]: [] for n in nodes}
    for n in nodes:
        if n["next"] in kids:
            kids[n["next"]].append(n["id"])
    indeg = {nid: len(kids[nid]) for nid in by_id}
    q = [nid for nid, d in indeg.items() if d == 0]
    routed_m3 = {}
    for u in q:
        routed_m3[u] = by_id[u]["ref_90mm_local_m3"] + sum(routed_m3.get(k, 0.0) for k in kids[u])
        nxt = by_id[u]["next"]
        if nxt in indeg:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)
    for n in nodes:
        rm3 = routed_m3.get(n["id"], n["ref_90mm_local_m3"])
        n["ref_90mm_routed_m3"] = round(rm3)
        n["ref_90mm_routed_litres"] = round(rm3 * 1000.0)
        n["ref_90mm_routed_m3s_24h"] = round(rm3 / 86400.0, 2)

    write_json(OUT / "cascade.json", {
        "assumptions": {
            "hsg": "C (moderately high runoff potential — urban/clayey soils, assumption)",
            "amc": "II (normal antecedent moisture condition, assumption)",
            "outside_wc_cn": DEFAULT_OUTSIDE_WC_CN,
            "flow_conversion": "24h mean flow equivalent (m3/s) = routed volume (m3) / 86,400 s",
            "caveat": "Uncalibrated SCS-CN screening model, not a calibrated hydraulic flood-depth model",
        },
        "cn_table": SCS_CN_TABLE,
        "lake_storage": lake_storage,
        "nodes": nodes,
    })


def build_interventions_and_assumptions():
    """Build web/data/interventions.json and editable placeholder web/data/assumptions.json."""
    rivers = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]
    lost = json.loads((OUT / "lakes_lost.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "lakes_lost.geojson").exists() else []
    bneck = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "bottlenecks.geojson").exists() else []
    typ = json.loads((OUT / "typology.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "typology.geojson").exists() else []
    vuln = json.loads((OUT / "vulnerable.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "vulnerable.geojson").exists() else []
    flood = json.loads((OUT / "flood_prone.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "flood_prone.geojson").exists() else []
    wards = json.loads((OUT / "wards.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "wards.geojson").exists() else []
    ws_gj = json.loads((OUT / "watersheds.geojson").read_text(encoding="utf-8"))["features"] if (OUT / "watersheds.geojson").exists() else []

    reach_geoms = [(f["properties"]["id"], shape(f["geometry"]), f["properties"].get("name", "")) for f in rivers]
    ws_geoms = [(f["properties"]["id"], shape(f["geometry"]), f["properties"].get("name", "")) for f in ws_gj]
    ward_geoms = [(f["properties"].get("name", ""), shape(f["geometry"])) for f in wards]
    vuln_pts = [shape(f["geometry"]).centroid for f in vuln]
    flood_pts = [shape(f["geometry"]).centroid for f in flood]
    enc_segs = [f for f in typ if f["properties"].get("code") in ("t4", "t8")]
    enc_geoms = [shape(f["geometry"]) for f in enc_segs]

    def nearest_reach(g):
        pt = g.centroid
        rid, _, _ = min(reach_geoms, key=lambda x: pt.distance(x[1]))
        return rid

    def find_subbasin(pt):
        for wid, wg, wname in ws_geoms:
            if wg.contains(pt):
                return wid
        if ws_geoms:
            return min(ws_geoms, key=lambda x: pt.distance(x[1]))[0]
        return None

    def find_ward(pt):
        for wname, wg in ward_geoms:
            if wg.contains(pt):
                return wname
        return ""

    def vuln_counts(pt):
        nv = sum(1 for vp in vuln_pts if pt.distance(vp) <= 0.005)
        nf = sum(1 for fp in flood_pts if pt.distance(fp) <= 0.005)
        return nv, nf

    # Precompute reaches with encroached drain edges (t4 / t8 inside 0.015 deg reach buffer)
    enc_by_reach = {}
    for rid, rgeom, _ in reach_geoms:
        rbuf = rgeom.buffer(0.015)
        hits = []
        len_km = 0.0
        for f, eg in zip(enc_segs, enc_geoms):
            if rbuf.intersects(eg):
                hits.append(eg)
                len_km += eg.intersection(rbuf).length * 111.0
        if hits:
            enc_by_reach[rid] = (len(hits), round(max(0.05, len_km), 3), hits)

    candidates = []

    # 1. Lost lake restoration (inside Vrishabhavati valley)
    for idx, f in enumerate(lost):
        if not f["properties"].get("in_vrishabhavati"):
            continue
        geom = shape(f["geometry"])
        pt = geom.centroid
        rid = nearest_reach(geom)
        nv, nf = vuln_counts(pt)
        candidates.append({
            "id": f"lake_{idx}",
            "type": "lake_restoration",
            "name": f["properties"].get("name") or f"Lost lake #{idx + 1}",
            "lat": round(pt.y, 5),
            "lon": round(pt.x, 5),
            "reach": rid,
            "subbasin": find_subbasin(pt),
            "ward": find_ward(pt),
            "area_ha": round(float(f["properties"].get("area_ha", 1.0)), 2),
            "near_vulnerable": nv,
            "near_flood": nf,
            "prerequisite": None,
        })

    # 2. Encroachment removal (one per reach with encroached drain edges t4/t8)
    for rid, rgeom, rname in reach_geoms:
        if rid not in enc_by_reach:
            continue
        n_seg, len_km, hits = enc_by_reach[rid]
        pt = rgeom.interpolate(0.5, normalized=True)
        nv, nf = vuln_counts(pt)
        candidates.append({
            "id": f"encroach_{rid}",
            "type": "encroachment_removal",
            "name": f"{rname} ({rid}) encroached edges ({n_seg} segs, {len_km:.2f} km)",
            "lat": round(pt.y, 5),
            "lon": round(pt.x, 5),
            "reach": rid,
            "subbasin": find_subbasin(pt),
            "ward": find_ward(pt),
            "encroached_segments": n_seg,
            "encroached_km": len_km,
            "near_vulnerable": nv,
            "near_flood": nf,
            "prerequisite": None,
        })

    # 3. Bottleneck clearing (one per point in bottlenecks.geojson)
    for idx, f in enumerate(bneck):
        p = f["properties"]
        geom = shape(f["geometry"])
        pt = geom.centroid
        rid = nearest_reach(geom)
        sev = p.get("severity") or "Observed"
        src = p.get("source_form") or ""
        issue = p.get("issue") or p.get("name") or f"Bottleneck #{idx + 1}"
        is_structural = ("Form 1" in src) or any(k in issue.lower() for k in ("culvert", "bridge", "slab", "narrow", "block"))
        prereq = None
        if rid in enc_by_reach and (is_structural or sev == "High"):
            if any(pt.distance(eg) <= 0.003 for eg in enc_by_reach[rid][2]):
                prereq = f"encroach_{rid}"
        nv, nf = vuln_counts(pt)
        candidates.append({
            "id": f"bneck_{idx}",
            "type": "bottleneck_clearing",
            "name": f"{issue} (Reach {rid})",
            "lat": round(pt.y, 5),
            "lon": round(pt.x, 5),
            "reach": rid,
            "subbasin": find_subbasin(pt),
            "ward": find_ward(pt),
            "severity": sev,
            "source_form": src,
            "is_structural": bool(is_structural),
            "near_vulnerable": nv,
            "near_flood": nf,
            "prerequisite": prereq,
        })

    ph_note = "placeholder: replace with BBMP schedule of rates or ward engineer input"
    assumptions_items = [
        {"id": "lake_cost_base_lakh", "category": "cost", "name": "Lake restoration fixed cost", "value": 25.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "lake_cost_per_ha_lakh", "category": "cost", "name": "Lake restoration variable cost", "value": 18.0, "unit": "Rs lakh/ha", "note": ph_note},
        {"id": "lake_crew_days_base", "category": "schedule", "name": "Lake restoration base crew-days", "value": 12.0, "unit": "crew-days", "note": ph_note},
        {"id": "lake_crew_days_per_ha", "category": "schedule", "name": "Lake restoration variable crew-days", "value": 3.0, "unit": "crew-days/ha", "note": ph_note},
        {"id": "lake_lead_days", "category": "schedule", "name": "Lake restoration lead time (tendering)", "value": 28.0, "unit": "days", "note": ph_note},

        {"id": "bottleneck_cost_high_lakh", "category": "cost", "name": "High-severity bottleneck clearing cost", "value": 8.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "bottleneck_cost_other_lakh", "category": "cost", "name": "Medium/Observed bottleneck clearing cost", "value": 3.5, "unit": "Rs lakh", "note": ph_note},
        {"id": "bottleneck_cost_civil_lakh", "category": "cost", "name": "Structural culvert bottleneck cost", "value": 14.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "bottleneck_crew_days_high", "category": "schedule", "name": "High-severity bottleneck crew-days", "value": 6.0, "unit": "crew-days", "note": ph_note},
        {"id": "bottleneck_crew_days_other", "category": "schedule", "name": "Medium/Observed bottleneck crew-days", "value": 3.0, "unit": "crew-days", "note": ph_note},
        {"id": "bottleneck_crew_days_civil", "category": "schedule", "name": "Structural culvert bottleneck crew-days", "value": 10.0, "unit": "crew-days", "note": ph_note},
        {"id": "bottleneck_lead_days_desilt", "category": "schedule", "name": "Bottleneck desilting lead time", "value": 3.0, "unit": "days", "note": ph_note},
        {"id": "bottleneck_lead_days_civil", "category": "schedule", "name": "Structural bottleneck lead time", "value": 12.0, "unit": "days", "note": ph_note},

        {"id": "encroach_cost_base_lakh", "category": "cost", "name": "Encroachment removal fixed cost", "value": 6.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "encroach_cost_per_km_lakh", "category": "cost", "name": "Encroachment removal variable cost", "value": 12.0, "unit": "Rs lakh/km", "note": ph_note},
        {"id": "encroach_crew_days_base", "category": "schedule", "name": "Encroachment removal base crew-days", "value": 10.0, "unit": "crew-days", "note": ph_note},
        {"id": "encroach_crew_days_per_km", "category": "schedule", "name": "Encroachment removal variable crew-days", "value": 8.0, "unit": "crew-days/km", "note": ph_note},
        {"id": "encroach_lead_days", "category": "schedule", "name": "Encroachment notice/legal lead time", "value": 20.0, "unit": "days", "note": ph_note},

        {"id": "reach_base_capacity_ml_per_km2", "category": "hydraulics", "name": "Open channel capacity factor (drainage area)", "value": 22.0, "unit": "ML/km2", "note": ph_note},
        {"id": "reach_order_capacity_ml", "category": "hydraulics", "name": "Channel order capacity bonus", "value": 120.0, "unit": "ML/order", "note": ph_note},
        {"id": "bottleneck_capacity_penalty_pct", "category": "hydraulics", "name": "Capacity loss per high bottleneck (capped)", "value": 5.0, "unit": "%", "note": ph_note},
        {"id": "encroachment_capacity_penalty_pct", "category": "hydraulics", "name": "Capacity loss per encroached reach", "value": 18.0, "unit": "%", "note": ph_note},
        {"id": "blockage_capacity_factor", "category": "hydraulics", "name": "Blocked reach residual capacity factor", "value": 0.35, "unit": "ratio", "note": ph_note},
        {"id": "street_ponding_fraction", "category": "hydraulics", "name": "Overflow fraction ponded locally off-channel", "value": 0.35, "unit": "ratio", "note": ph_note},
        {"id": "lake_max_retention_fraction", "category": "hydraulics", "name": "Max fraction of reach inflow stored by lakes", "value": 0.85, "unit": "ratio", "note": ph_note},
        {"id": "desilt_capacity_bonus_pct", "category": "hydraulics", "name": "Channel capacity gain when desilted", "value": 12.0, "unit": "%", "note": ph_note},

        {"id": "default_budget_lakh", "category": "constraints", "name": "Default total budget", "value": 400.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "default_deadline_days", "category": "constraints", "name": "Default days to monsoon deadline", "value": 60.0, "unit": "days", "note": ph_note},
        {"id": "default_work_days_per_week", "category": "constraints", "name": "Working days per week", "value": 6.0, "unit": "days/week", "note": ph_note},
        {"id": "default_weather_loss_pct", "category": "constraints", "name": "Weather / access lost days", "value": 15.0, "unit": "%", "note": ph_note},
        {"id": "default_crews_desilting", "category": "constraints", "name": "Desilting crews available", "value": 2.0, "unit": "crews", "note": ph_note},
        {"id": "default_crews_civil", "category": "constraints", "name": "Civil crews available", "value": 2.0, "unit": "crews", "note": ph_note},
        {"id": "default_crews_enforcement", "category": "constraints", "name": "Enforcement teams available", "value": 2.0, "unit": "crews", "note": ph_note},
        {"id": "default_crews_lake", "category": "constraints", "name": "Lake contractors available", "value": 2.0, "unit": "crews", "note": ph_note},
        {"id": "default_priority_weight", "category": "constraints", "name": "Vulnerable & flood-prone priority weight", "value": 0.0, "unit": "weight", "note": ph_note},

        {"id": "drain_snap_tolerance_m", "category": "registry", "name": "Drain endpoint snapping tolerance", "value": 35.0, "unit": "m", "note": ph_note},
        {"id": "drain_lake_connect_m", "category": "registry", "name": "Drain-to-lake connection buffer", "value": 60.0, "unit": "m", "note": ph_note},
        {"id": "road_drain_gap_buffer_m", "category": "registry", "name": "Roadside missing-drain check buffer", "value": 20.0, "unit": "m", "note": ph_note},
        {"id": "settlement_min_area_ha", "category": "registry", "name": "Minimum built-up settlement cluster area", "value": 2.0, "unit": "ha", "note": ph_note},
        {"id": "settlement_exposure_radius_m", "category": "registry", "name": "Settlement flood and drain exposure radius", "value": 250.0, "unit": "m", "note": ph_note},

        {"id": "health_buffer_width_m", "category": "health", "name": "Rajakaluve Health Index buffer width", "value": 50.0, "unit": "m", "note": ph_note},
        {"id": "buffer_pressure_width_m", "category": "health", "name": "Drain & lake buffer pressure width (legal challenge subject to change)", "value": 50.0, "unit": "m", "note": ph_note},
        {"id": "connectivity_break_max_m", "category": "health", "name": "Connectivity audit broken-link check radius", "value": 120.0, "unit": "m", "note": ph_note},

        {"id": "storm_duration_h", "category": "capacity", "name": "Design storm duration", "value": 3.0, "unit": "hours", "note": ph_note},
        {"id": "storm_peaking_factor", "category": "capacity", "name": "Storm intensity peaking factor", "value": 1.6, "unit": "ratio", "note": ph_note},
        {"id": "c_built_up", "category": "capacity", "name": "Rational C — Built-up / roads (WorldCover 50)", "value": 0.85, "unit": "ratio", "note": ph_note},
        {"id": "c_bare_sparse", "category": "capacity", "name": "Rational C — Bare / sparse (WorldCover 60)", "value": 0.50, "unit": "ratio", "note": ph_note},
        {"id": "c_grass_shrub", "category": "capacity", "name": "Rational C — Grassland / shrub (WorldCover 20/30)", "value": 0.35, "unit": "ratio", "note": ph_note},
        {"id": "c_cropland", "category": "capacity", "name": "Rational C — Cropland (WorldCover 40)", "value": 0.30, "unit": "ratio", "note": ph_note},
        {"id": "c_tree_cover", "category": "capacity", "name": "Rational C — Tree cover (WorldCover 10)", "value": 0.20, "unit": "ratio", "note": ph_note},
        {"id": "c_water_wetland", "category": "capacity", "name": "Rational C — Water / wetland (WorldCover 80/90)", "value": 0.90, "unit": "ratio", "note": ph_note},
        {"id": "primary_width_m", "category": "capacity", "name": "Assumed primary drain bed width", "value": 6.0, "unit": "m", "note": ph_note},
        {"id": "primary_depth_m", "category": "capacity", "name": "Assumed primary drain depth", "value": 2.2, "unit": "m", "note": ph_note},
        {"id": "primary_side_slope_z", "category": "capacity", "name": "Assumed primary drain side slope (H:V)", "value": 1.0, "unit": "ratio", "note": ph_note},
        {"id": "secondary_width_m", "category": "capacity", "name": "Assumed secondary drain bed width", "value": 2.5, "unit": "m", "note": ph_note},
        {"id": "secondary_depth_m", "category": "capacity", "name": "Assumed secondary drain depth", "value": 1.4, "unit": "m", "note": ph_note},
        {"id": "secondary_side_slope_z", "category": "capacity", "name": "Assumed secondary drain side slope (H:V)", "value": 0.5, "unit": "ratio", "note": ph_note},
        {"id": "tertiary_width_m", "category": "capacity", "name": "Assumed tertiary drain bed width", "value": 0.8, "unit": "m", "note": ph_note},
        {"id": "tertiary_depth_m", "category": "capacity", "name": "Assumed tertiary drain depth", "value": 0.6, "unit": "m", "note": ph_note},
        {"id": "tertiary_side_slope_z", "category": "capacity", "name": "Assumed tertiary drain side slope (H:V)", "value": 0.2, "unit": "ratio", "note": ph_note},
        {"id": "manning_n_lined", "category": "capacity", "name": "Manning roughness n (lined RCC/stone)", "value": 0.015, "unit": "s/m^(1/3)", "note": ph_note},
        {"id": "manning_n_mixed", "category": "capacity", "name": "Manning roughness n (mixed lining)", "value": 0.024, "unit": "s/m^(1/3)", "note": ph_note},
        {"id": "manning_n_natural", "category": "capacity", "name": "Manning roughness n (natural unlined)", "value": 0.035, "unit": "s/m^(1/3)", "note": ph_note},
        {"id": "min_slope_floor", "category": "capacity", "name": "Minimum channel longitudinal slope floor", "value": 0.001, "unit": "m/m", "note": ph_note},
        {"id": "silt_loss_per_high_bneck", "category": "capacity", "name": "Capacity loss per nearby High bottleneck", "value": 0.08, "unit": "fraction", "note": ph_note},
        {"id": "silt_loss_per_other_bneck", "category": "capacity", "name": "Capacity loss per nearby Med/Obs bottleneck", "value": 0.03, "unit": "fraction", "note": ph_note},
        {"id": "sewage_share_pct", "category": "capacity", "name": "Dry-weather sewage share occupying drain capacity", "value": 0.0, "unit": "%", "note": ph_note},

        {"id": "crossing_cluster_radius_m", "category": "obstructions", "name": "Road-drain crossing deduplication radius", "value": 15.0, "unit": "m", "note": ph_note},
        {"id": "culvert_audit_radius_m", "category": "obstructions", "name": "Radius matching crossing to audited obstructed culvert", "value": 30.0, "unit": "m", "note": ph_note},
        {"id": "covered_centreline_min_built_frac", "category": "obstructions", "name": "Min built-up share along centreline to flag possibly covered stretch", "value": 0.50, "unit": "fraction", "note": ph_note},
        {"id": "confirmed_obstruction_penalty_pct", "category": "obstructions", "name": "Channel capacity penalty per confirmed field obstruction", "value": 12.0, "unit": "%", "note": ph_note},

        {"id": "inspection_unknown_max_days", "category": "maintenance", "name": "Days assumed since inspection when last_inspected is unknown", "value": 730.0, "unit": "days", "note": ph_note},
        {"id": "inspection_interval_pre_monsoon_days", "category": "maintenance", "name": "Pre-monsoon inspection cadence threshold (due/overdue)", "value": 180.0, "unit": "days", "note": ph_note},
        {"id": "inspection_interval_post_monsoon_days", "category": "maintenance", "name": "Post-monsoon inspection cadence threshold", "value": 365.0, "unit": "days", "note": ph_note},

        {"id": "retention_min_area_ha", "category": "retention", "name": "Minimum open site area for retention/recharge candidate", "value": 0.25, "unit": "ha", "note": ph_note},
        {"id": "retention_max_slope_deg", "category": "retention", "name": "Maximum site slope for retention/recharge candidate", "value": 5.0, "unit": "degrees", "note": ph_note},
        {"id": "retention_max_dist_to_deficit_m", "category": "retention", "name": "Maximum distance from deficit or overflow segment", "value": 500.0, "unit": "m", "note": ph_note},
        {"id": "retention_pond_min_area_ha", "category": "retention", "name": "Minimum open area for detention/retention pond", "value": 1.0, "unit": "ha", "note": ph_note},
        {"id": "retention_pond_max_slope_deg", "category": "retention", "name": "Maximum slope for flat detention/retention pond", "value": 3.0, "unit": "degrees", "note": ph_note},
        {"id": "retention_narrow_max_ratio", "category": "retention", "name": "Max isoperimetric ratio for narrow bioswale strip", "value": 0.35, "unit": "ratio", "note": ph_note},
        {"id": "retention_pond_depth_m", "category": "retention", "name": "Indicative detention/retention pond storage depth", "value": 1.5, "unit": "m", "note": ph_note},
        {"id": "retention_trench_depth_m", "category": "retention", "name": "Indicative recharge well/trench effective depth", "value": 1.0, "unit": "m", "note": ph_note},
        {"id": "retention_bioswale_depth_m", "category": "retention", "name": "Indicative bioswale/porous strip storage depth", "value": 0.6, "unit": "m", "note": ph_note},
        {"id": "retention_infiltration_factor", "category": "retention", "name": "Indicative fraction of stored runoff infiltrated (recharge)", "value": 0.25, "unit": "fraction", "note": ph_note},
        {"id": "retention_fills_per_year", "category": "retention", "name": "Indicative storm fills per year", "value": 12.0, "unit": "fills/yr", "note": ph_note},
        {"id": "retention_cost_base_lakh", "category": "retention", "name": "Retention/recharge site fixed setup cost", "value": 8.0, "unit": "Rs lakh", "note": ph_note},
        {"id": "retention_cost_per_ha_lakh", "category": "retention", "name": "Retention/recharge site variable area cost", "value": 14.0, "unit": "Rs lakh/ha", "note": ph_note},
        {"id": "retention_crew_days_base", "category": "retention", "name": "Retention/recharge site base crew-days", "value": 6.0, "unit": "crew-days", "note": ph_note},
        {"id": "retention_crew_days_per_ha", "category": "retention", "name": "Retention/recharge site variable crew-days", "value": 4.0, "unit": "crew-days/ha", "note": ph_note},
        {"id": "retention_lead_days", "category": "retention", "name": "Retention/recharge site design & clearance lead time", "value": 15.0, "unit": "days", "note": ph_note},

        {"id": "corridor_storage_m3_per_km", "category": "hydraulics", "name": "Natural corridor off-channel floodplain storage per reach km", "value": 1500.0, "unit": "m3/km", "note": ph_note},
        {"id": "drain_desilt_bonus_ml", "category": "drain_interventions", "name": "Conveyance bonus per drain-segment desilting action", "value": 12.0, "unit": "ML", "note": ph_note},
        {"id": "width_restore_bonus_ml", "category": "drain_interventions", "name": "Conveyance bonus per drain width restoration", "value": 25.0, "unit": "ML", "note": ph_note},
        {"id": "deline_retention_m3", "category": "drain_interventions", "name": "Corridor buffer storage gained per de-lining action", "value": 3500.0, "unit": "m3", "note": ph_note},
        {"id": "buffer_restore_retention_m3", "category": "drain_interventions", "name": "Vegetated buffer storage gained per buffer restoration", "value": 4500.0, "unit": "m3", "note": ph_note},
        {"id": "link_reconnect_bonus_ml", "category": "drain_interventions", "name": "Conveyance unlocked per broken-link reconnection", "value": 18.0, "unit": "ML", "note": ph_note},
        {"id": "obstruction_remove_bonus_ml", "category": "drain_interventions", "name": "Conveyance restored per crossing obstruction removal", "value": 15.0, "unit": "ML", "note": ph_note},
        {"id": "drain_intervention_cost_lakh", "category": "drain_interventions", "name": "Unit cost per drain-level restoration/reconnection action", "value": 9.5, "unit": "Rs lakh", "note": ph_note},
        {"id": "drain_intervention_crew_days", "category": "drain_interventions", "name": "Crew-days per drain-level restoration/reconnection action", "value": 6.0, "unit": "crew-days", "note": ph_note},
        {"id": "drain_intervention_lead_days", "category": "drain_interventions", "name": "Lead time per drain-level restoration/reconnection action", "value": 10.0, "unit": "days", "note": ph_note},
    ]

    write_json(OUT / "assumptions.json", {
        "note": "Every cost, duration, crew count, lead time, and capacity factor below is a placeholder: replace with BBMP schedule of rates or ward engineer input.",
        "items": assumptions_items,
    })
    write_json(OUT / "interventions.json", {
        "summary": {
            "total": len(candidates),
            "lake_restoration": sum(1 for c in candidates if c["type"] == "lake_restoration"),
            "bottleneck_clearing": sum(1 for c in candidates if c["type"] == "bottleneck_clearing"),
            "encroachment_removal": sum(1 for c in candidates if c["type"] == "encroachment_removal"),
        },
        "candidates": candidates,
    })


def ensure_copernicus_dem():
    """Return path to clipped Copernicus GLO-30 (30 m) DEM, downloading COG tiles if needed."""
    out_tif = SOURCE_DIR / "copernicus_dem_30m.tif"
    if out_tif.exists():
        return out_tif
    raw_dem = RAW / "copernicus_dem"
    raw_dem.mkdir(parents=True, exist_ok=True)
    tiles = [
        ("N12_00_E077_00", "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N12_00_E077_00_DEM/Copernicus_DSM_COG_10_N12_00_E077_00_DEM.tif"),
        ("N13_00_E077_00", "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N13_00_E077_00_DEM/Copernicus_DSM_COG_10_N13_00_E077_00_DEM.tif"),
    ]
    srcs_paths = []
    for name, url in tiles:
        p = raw_dem / f"{name}.tif"
        if not p.exists():
            print(f"  Downloading Copernicus GLO-30 tile {name}...")
            with requests.get(url, stream=True, timeout=120) as resp:
                resp.raise_for_status()
                with open(p, "wb") as fh:
                    for chunk in resp.iter_content(1024 * 256):
                        fh.write(chunk)
        srcs_paths.append(p)
    srcs = [rasterio.open(p) for p in srcs_paths]
    arr, trans = rio_merge(srcs, bounds=(77.36, 12.78, 77.63, 13.07))
    prof = srcs[0].profile.copy()
    prof.update(driver="GTiff", height=arr.shape[1], width=arr.shape[2], transform=trans, compress="lzw")
    for s in srcs:
        s.close()
    with rasterio.open(out_tif, "w", **prof) as dst:
        dst.write(arr)
    return out_tif


def sample_dem_channel_min(dem, band, pts):
    """Sample 3x3 pixel minimum (~90 m valley-floor bed) from Copernicus 30 m DSM to reduce bridge/building spikes."""
    out = []
    h, w = band.shape
    for lon, lat in pts:
        r, c = dem.index(lon, lat)
        r0, r1 = max(0, r - 1), min(h, r + 2)
        c0, c1 = max(0, c - 1), min(w, c + 2)
        window = band[r0:r1, c0:c1]
        out.append(round(float(window.min()), 1) if window.size else None)
    return out


def build_hydro_and_story(vrish_geom, ws_features):
    print("3. Building HydroRIVERS topology, sea route, and journey story...")
    hydro_shp = RAW / "hydrosheds/HydroRIVERS_v10_as_shp/HydroRIVERS_v10_as.shp"
    dem_path = ensure_copernicus_dem()

    if hydro_shp.exists():
        sf = shapefile.Reader(str(hydro_shp))
        vrish_ids = set(HYBAS_VRISH_IDS)

        vrish_reaches = {}
        for sr in sf.iterShapeRecords(bbox=vrish_geom.buffer(0.05).bounds):
            rec = sr.record.as_dict()
            g = shape(sr.shape.__geo_interface__)
            if rec["HYBAS_L12"] in vrish_ids or g.intersects(vrish_geom):
                vrish_reaches[rec["HYRIV_ID"]] = (rec, g)

        river_feats = []
        for rid, (rec, g) in vrish_reaches.items():
            nxt = rec["NEXT_DOWN"] if rec["NEXT_DOWN"] in vrish_reaches else 0
            river_feats.append(feature(g, {
                "id": rid,
                "next": nxt,
                "ord": rec["ORD_STRA"],
                "up_km2": rec["UPLAND_SKM"],
                "catch_km2": rec["CATCH_SKM"],
                "len_km": rec["LENGTH_KM"],
                "to_mouth_km": round(max(0.0, rec["DIST_DN_KM"] - 556.1), 1),
                "q_mod": rec["DIS_AV_CMS"],
                "ws": rec["HYBAS_L12"],
                "name": "Vrishabhavati River" if rid in (41350008, 41350007, 41350291, 41350665, 41351251) else f"Vrishabhavati Tributary {rid}",
            }))
        write_geojson(OUT / "rivers.geojson", river_feats)

        # Trace main stem inside Vrishabhavati: 41350008 -> 41350007 -> 41350291 -> 41350665 -> 41351251
        stem_ids = [41350008, 41350007, 41350291, 41350665, 41351251]
        path = []
        for sid in stem_ids:
            if sid not in vrish_reaches:
                continue
            coords = list(vrish_reaches[sid][1].coords)
            if not path:
                path.extend(coords)
            else:
                if haversine_km(path[-1], coords[0]) < 0.5:
                    path.extend(coords[1:])
                else:
                    path.extend(coords)

        # Trace downstream to the Bay of Bengal using HydroRIVERS NEXT_DOWN
        by_id = {}
        for sr in sf.iterShapeRecords(bbox=(76.5, 10.5, 80.2, 13.5)):
            rec = sr.record.as_dict()
            by_id[rec["HYRIV_ID"]] = (rec, sr.shape.points)
        cur = vrish_reaches[MOUTH_REACH_ID][0]["NEXT_DOWN"] if MOUTH_REACH_ID in vrish_reaches else None
        sea_pts = []
        sea_reaches = 0
        seen = set()
        while cur and cur in by_id and cur not in seen:
            seen.add(cur)
            rec, pts = by_id[cur]
            sea_reaches += 1
            sea_pts.extend(pts[::max(1, len(pts) // 4)] if len(pts) > 4 else pts)
            cur = rec["NEXT_DOWN"]
        sea_len = sum(haversine_km(a, b) for a, b in zip(sea_pts[:-1], sea_pts[1:])) if len(sea_pts) > 1 else 556.0
        to_sea = {
            "path": [[round(p[0], 4), round(p[1], 4)] for p in sea_pts],
            "length_km": round(sea_len),
            "reaches": sea_reaches,
        }
    else:
        print("  HydroSHEDS raw shapefile not present; reusing existing rivers.geojson & sea route...")
        existing_story = json.loads((OUT / "story.json").read_text(encoding="utf-8"))
        path = [tuple(p) for p in existing_story["journey"]["path"]]
        to_sea = existing_story["to_sea"]

    km = [0.0]
    for a, b in zip(path[:-1], path[1:]):
        km.append(round(km[-1] + haversine_km(a, b), 2))
    total_km = km[-1]

    # Sample real elevation along the Vrishabhavati main stem from Copernicus GLO-30 (30 m) DEM
    with rasterio.open(dem_path) as dem:
        dem_band = dem.read(1)
        elevs = sample_dem_channel_min(dem, dem_band, path)
    profile = [[km[i], round(elevs[i])] for i in range(len(path))]

    # Key stops snapped along the main stem (with 1 km nearby counts of flood spots, bottlenecks, and lakes)
    fl_pts = [shape(f["geometry"]) for f in json.loads((OUT / "flood_prone.geojson").read_text(encoding="utf-8"))["features"]]
    bn_pts = [shape(f["geometry"]) for f in json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"]]
    lk_pts = [shape(f["geometry"]).centroid for f in json.loads((OUT / "lakes_existing.geojson").read_text(encoding="utf-8"))["features"]]

    targets = [
        ("headwaters", "Upper Vrishabhavati headwaters", "Peenya · Yeshwanthpur industrial & urban catchment (VV_1)", path[0]),
        ("rajajinagar", "Rajajinagar · Vijayanagar corridor", "Dense urban drainage & flood hotspot cluster", (77.5438, 12.9604)),
        ("nayandahalli", "Nayandahalli · Mysore Road", "Central drain confluence & highway bottleneck zone", (77.5271, 12.9354)),
        ("kengeri", "Kengeri · RR Nagar", "Lower valley convergence & audited culvert bottlenecks", (77.4813, 12.9021)),
        ("outlet", "Byramangala · Valley outlet", "Leaves Bengaluru toward the Arkavathi and Cauvery", path[-1]),
    ]
    stops = []
    for num, (key, title, sub, target) in enumerate(targets, 1):
        best_i = min(range(len(path)), key=lambda idx: haversine_km(path[idx], target))
        sp = path[best_i]
        nf = sum(1 for g in fl_pts if haversine_km(sp, (g.x, g.y)) <= 1.2)
        nb = sum(1 for g in bn_pts if haversine_km(sp, (g.x, g.y)) <= 1.2)
        nl = sum(1 for g in lk_pts if haversine_km(sp, (g.x, g.y)) <= 1.2)
        why = f"Within ~1.2 km: {nf} flood-prone spot(s), {nb} audit point(s)/bottleneck(s), {nl} existing lake(s)"
        stops.append({
            "num": num,
            "key": key,
            "title": title,
            "sub": sub,
            "why": why,
            "near_flood": nf,
            "near_bneck": nb,
            "near_lakes": nl,
            "lon": round(sp[0], 5),
            "lat": round(sp[1], 5),
            "km": km[best_i],
            "elev": profile[best_i][1],
            "i": best_i,
        })

    # Compute cumulative km along to_sea and label major waypoints
    sea_path = to_sea["path"]
    if sea_path:
        skm = [0.0]
        for a, b in zip(sea_path[:-1], sea_path[1:]):
            skm.append(skm[-1] + haversine_km(a, b))
        sangama = (77.448, 12.268)
        cauv_i = min(range(len(sea_path)), key=lambda idx: haversine_km(sea_path[idx], sangama))
        to_sea["waypoints"] = [
            {"name": "Arkavathi confluence", "lon": sea_path[0][0], "lat": sea_path[0][1], "km": round(total_km, 1)},
            {"name": "Cauvery confluence (Sangama)", "lon": sea_path[cauv_i][0], "lat": sea_path[cauv_i][1], "km": round(total_km + skm[cauv_i], 1)},
            {"name": "Bay of Bengal", "lon": sea_path[-1][0], "lat": sea_path[-1][1], "km": round(total_km + skm[-1], 1)},
        ]

    write_json(OUT / "story.json", {
        "journey": {
            "path": [[round(p[0], 5), round(p[1], 5)] for p in path],
            "km": km,
            "profile": profile,
            "length_km": round(total_km, 1),
            "drop_m": round(profile[0][1] - profile[-1][1]),
            "elev_source": "Copernicus GLO-30 (30 m) DEM",
            "stops": stops,
        },
        "to_sea": to_sea,
    })
    return ws_features


def build_rasters_and_zonal(vrish_geom, ws_features):
    print("4. Building Web Mercator raster overlays (DEM & WorldCover) and zonal stats...")
    img_dir = OUT / "img"
    img_dir.mkdir(parents=True, exist_ok=True)
    bounds_meta = {}

    # Reproject mod-foundation_DEM.tif (RGBA) clipped to Vrishabhavati buffer
    src_dem = SOURCE_DIR / "mod-foundation_DEM.tif"
    with rasterio.open(src_dem) as src:
        dst_crs = "EPSG:3857"
        transform, w, h = calculate_default_transform(src.crs, dst_crs, src.width, src.height, *src.bounds)
        scale = min(1.0, 900.0 / max(w, h))
        nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
        ntrans = transform * rasterio.Affine.scale(w / nw, h / nh)
        arr = np.zeros((4, nh, nw), dtype=np.uint8)
        for b in range(1, 5):
            reproject(
                source=rasterio.band(src, b),
                destination=arr[b - 1],
                src_transform=src.transform,
                src_crs=src.crs,
                dst_transform=ntrans,
                dst_crs=dst_crs,
                resampling=Resampling.bilinear,
            )
        # Keep subtle opacity for map overlay
        arr[3] = (arr[3].astype(np.float32) * 0.72).astype(np.uint8)
        Image.fromarray(np.moveaxis(arr, 0, -1), mode="RGBA").save(img_dir / "dem.png", optimize=True)
        # Convert 3857 bounds back to WGS84 lon/lat
        from pyproj import Transformer
        tr = Transformer.from_crs("EPSG:3857", "EPSG:4326", always_xy=True)
        left, top = ntrans * (0, 0)
        right, bottom = ntrans * (nw, nh)
        w_lon, n_lat = tr.transform(left, top)
        e_lon, s_lat = tr.transform(right, bottom)
        bounds_meta["dem"] = [[round(w_lon, 5), round(n_lat, 5)], [round(e_lon, 5), round(n_lat, 5)], [round(e_lon, 5), round(s_lat, 5)], [round(w_lon, 5), round(s_lat, 5)]]

    # Reproject tif1.tif (WorldCover)
    src_wc = SOURCE_DIR / "tif1.tif"
    with rasterio.open(src_wc) as src:
        dst_crs = "EPSG:3857"
        transform, w, h = calculate_default_transform(src.crs, dst_crs, src.width, src.height, *src.bounds)
        scale = min(1.0, 900.0 / max(w, h))
        nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
        ntrans = transform * rasterio.Affine.scale(w / nw, h / nh)
        wc_dst = np.zeros((nh, nw), dtype=np.uint8)
        reproject(
            source=rasterio.band(src, 1),
            destination=wc_dst,
            src_transform=src.transform,
            src_crs=src.crs,
            dst_transform=ntrans,
            dst_crs=dst_crs,
            resampling=Resampling.nearest,
        )
        rgba = np.zeros((nh, nw, 4), dtype=np.uint8)
        for val, col in WORLDCOVER_PALETTE.items():
            rgba[wc_dst == val] = col
        Image.fromarray(rgba, mode="RGBA").save(img_dir / "worldcover.png", optimize=True)
        from pyproj import Transformer
        tr = Transformer.from_crs("EPSG:3857", "EPSG:4326", always_xy=True)
        left, top = ntrans * (0, 0)
        right, bottom = ntrans * (nw, nh)
        w_lon, n_lat = tr.transform(left, top)
        e_lon, s_lat = tr.transform(right, bottom)
        bounds_meta["worldcover"] = [[round(w_lon, 5), round(n_lat, 5)], [round(e_lon, 5), round(n_lat, 5)], [round(e_lon, 5), round(s_lat, 5)], [round(w_lon, 5), round(s_lat, 5)]]

        # Compute zonal WorldCover, Copernicus 30 m DEM, & WorldPop stats per Vrishabhavati watershed
        zonal_ws = {}
        existing_zonal = json.loads((OUT / "zonal.json").read_text(encoding="utf-8")).get("watersheds", {}) if (OUT / "zonal.json").exists() else {}
        wp_path = RAW / "worldpop/ind_ppp_2020_1km_Aggregated_UNadj.tif"
        wp_src = rasterio.open(wp_path) if wp_path.exists() else None
        dem_path = ensure_copernicus_dem()
        dem_src = rasterio.open(dem_path)
        for wf in ws_features:
            wid = str(wf["properties"]["id"])
            geom = [wf["geometry"]]
            lc_shares = {}
            try:
                out_img, _ = rio_mask(src, geom, crop=True)
                vals = out_img[0]
                valid = vals[vals > 0]
                if valid.size:
                    u, c = np.unique(valid, return_counts=True)
                    tot = float(valid.size)
                    labels = {10: "Tree cover", 20: "Shrubland", 30: "Grassland", 40: "Cropland", 50: "Built-up", 60: "Bare", 80: "Water", 90: "Wetland"}
                    for k, cnt in zip(u, c):
                        lc_shares[labels.get(int(k), str(int(k)))] = round(float(cnt) / tot, 3)
                    # Also keep '40' for cropland compatibility if needed
                    if "Cropland" in lc_shares:
                        lc_shares["40"] = lc_shares["Cropland"]
            except Exception:
                pass
            pop_val = existing_zonal.get(wid, {}).get("pop")
            if wp_src is not None:
                try:
                    wimg, _ = rio_mask(wp_src, geom, crop=True)
                    wvals = wimg[0]
                    wvals = wvals[(wvals > 0) & (wvals < 1e9)]
                    pop_val = round(float(wvals.sum()))
                except Exception:
                    pass

            # Real elevation & slope from Copernicus GLO-30 (30 m) DEM
            d_img, d_trans = rio_mask(dem_src, geom, crop=True, nodata=-9999)
            d_arr = d_img[0]
            d_valid = d_arr[d_arr > -9000]
            elev_stats = None
            slope_deg = None
            if d_valid.size:
                elev_stats = {
                    "min": round(float(d_valid.min()), 1),
                    "max": round(float(d_valid.max()), 1),
                    "mean": round(float(d_valid.mean()), 1),
                }
                res_x, res_y = d_trans.a, abs(d_trans.e)
                dx = res_x * 111320.0 * math.cos(math.radians(12.95))
                dy = res_y * 110574.0
                d_f = np.where(d_arr > -9000, d_arr, np.nan)
                gy, gx = np.gradient(d_f, dy, dx)
                slp = np.degrees(np.arctan(np.hypot(gx, gy)))
                slp_v = slp[np.isfinite(slp)]
                if slp_v.size:
                    slope_deg = round(float(slp_v.mean()), 2)

            zonal_ws[wid] = {
                "area_km2": wf["properties"]["area_km2"],
                "rain": {"normal": 1077},
                "elev": elev_stats,
                "elev_source": "Copernicus GLO-30 (30 m) DEM",
                "slope": slope_deg,
                "pop": pop_val,
                "lc": lc_shares,
            }
        dem_src.close()
        if wp_src is not None:
            wp_src.close()

    write_json(img_dir / "bounds.json", bounds_meta)
    write_json(OUT / "zonal.json", {"watersheds": zonal_ws})


def build_rainfall_and_grievances():
    print("5. Building 1901-2025 rainfall and civic grievance summaries...")
    df_r = pd.read_csv(SOURCE_DIR / "rainfall.csv")
    lpa_91_20 = df_r[df_r["Year"].astype(str).str.contains("1991-2020", na=False)].iloc[0]
    df_yrs = df_r[df_r["Year"].astype(str).str.fullmatch(r"\d{4}")].copy()
    df_yrs["Year"] = df_yrs["Year"].astype(int)
    months = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"]
    for m in months + ["Total"]:
        df_yrs[m] = pd.to_numeric(df_yrs[m], errors="coerce")

    def num(v):
        return None if pd.isna(v) else round(float(v), 1)

    years = df_yrs["Year"].tolist()
    totals = [num(v) for v in df_yrs["Total"].tolist()]
    monthly_lpa = [num(lpa_91_20[m]) for m in months]
    el_nino = df_yrs["El NiNo (Y/N)"].fillna("N").astype(str).str.strip().tolist()
    la_nina = df_yrs["La Nina (Y/N)"].fillna("N").astype(str).str.strip().tolist()

    valid_pairs = [(y, t) for y, t in zip(years, totals) if t is not None]
    wet_y, wet_v = max(valid_pairs, key=lambda x: x[1])
    dry_y, dry_v = min(valid_pairs, key=lambda x: x[1])
    write_json(OUT / "rain_summary.json", {
        "source": "Vrishabhavati-main/rainfall.csv (1901–2025 Bengaluru monthly & annual series)",
        "provenance": "Observed",
        "note": "125-year rainfall series (1901–2025) with 1991–2020 Long Period Average (LPA = 1,077.1 mm) and El Niño / La Niña markers.",
        "years": years,
        "basin_mean_mm": totals,
        "lpa_mm": num(lpa_91_20["Total"]),
        "monthly_normal_mm": monthly_lpa,
        "el_nino": el_nino,
        "la_nina": la_nina,
        "wettest_year": {"year": wet_y, "mm": wet_v},
        "driest_year": {"year": dry_y, "mm": dry_v},
        "rows": [
            {
                "year": int(r["Year"]),
                "total": num(r["Total"]),
                "el_nino": str(r["El NiNo (Y/N)"]).strip(),
                "la_nina": str(r["La Nina (Y/N)"]).strip(),
                "monthly": [num(r[m]) for m in months],
            }
            for _, r in df_yrs.iterrows()
        ],
    })

    # Grievances
    g = pd.read_csv(SOURCE_DIR / "grievnace.csv", usecols=["Complaint ID", "Category", "Sub Category", "Grievance Date", "Ward Name", "Grievance Status"], low_memory=False)
    g["dt"] = pd.to_datetime(g["Grievance Date"], errors="coerce")
    g["month"] = g["dt"].dt.strftime("%Y-%m")
    g["ward_clean"] = g["Ward Name"].fillna("Unknown").astype(str).str.strip()

    # Identify water / drainage / lake / flood-related complaints
    cat = g["Category"].fillna("").astype(str)
    sub = g["Sub Category"].fillna("").astype(str)
    is_water = (
        cat.str.contains("Storm|Lake|Water", case=False)
        | sub.str.contains("drain|stagnation|leakage|lake|SWD|sewage|flood|overflow", case=False)
    )
    gw = g[is_water]

    # Identify wards present inside Vrishabhavati drains
    pd_gj = json.loads((SOURCE_DIR / "mod-foundation_primarydrains.geojson").read_text(encoding="utf-8"))
    sd_gj = json.loads((SOURCE_DIR / "mod-foundation_secondarydrains.geojson").read_text(encoding="utf-8"))
    vrish_wards = set()
    for f in pd_gj["features"] + sd_gj["features"]:
        if f["properties"].get("valley") == "Vrishabhavati Valley":
            wn = f["properties"].get("ward_name") or ""
            for part in str(wn).split(","):
                part = part.strip()
                if " - " in part:
                    part = part.split(" - ", 1)[1].strip()
                if part:
                    vrish_wards.add(part.lower())

    g["in_vrish_ward"] = g["ward_clean"].str.lower().isin(vrish_wards)
    gw_v = g[is_water & g["in_vrish_ward"]]

    by_sub = (
        gw.groupby(["Category", "Sub Category"]).size().sort_values(ascending=False).head(12)
    )
    monthly_all = g.groupby("month").size().sort_index()
    monthly_wat = gw.groupby("month").size().reindex(monthly_all.index, fill_value=0)

    ward_tbl = (
        g[g["in_vrish_ward"]]
        .assign(is_water=is_water[g["in_vrish_ward"]], is_closed=g["Grievance Status"].eq("Closed"))
        .groupby("ward_clean")
        .agg(total=("Complaint ID", "count"), water_drain=("is_water", "sum"), closed=("is_closed", "sum"))
        .sort_values("water_drain", ascending=False)
        .reset_index()
    )

    write_json(OUT / "grievances_summary.json", {
        "source": "Vrishabhavati-main/grievnace.csv",
        "provenance": "Observed",
        "date_range": [str(g["dt"].min().date()), str(g["dt"].max().date())],
        "total_complaints": int(len(g)),
        "water_drain_complaints": int(len(gw)),
        "vrish_ward_complaints": int(g["in_vrish_ward"].sum()),
        "vrish_ward_water_complaints": int(len(gw_v)),
        "closed_pct": round(100.0 * (g["Grievance Status"] == "Closed").mean(), 1),
        "water_closed_pct": round(100.0 * (gw["Grievance Status"] == "Closed").mean(), 1),
        "months": monthly_all.index.tolist(),
        "monthly_total": [int(x) for x in monthly_all.values],
        "monthly_water": [int(x) for x in monthly_wat.values],
        "top_water_subcategories": [
            {"category": c, "sub_category": s, "count": int(n)} for (c, s), n in by_sub.items()
        ],
        "vrish_wards": [
            {
                "ward": r["ward_clean"],
                "total": int(r["total"]),
                "water_drain": int(r["water_drain"]),
                "closed_pct": round(100.0 * r["closed"] / max(1, r["total"]), 1),
            }
            for _, r in ward_tbl.iterrows()
        ],
    })


def build_validation():
    from scipy.stats import spearmanr

    casc_data = json.loads((OUT / "cascade.json").read_text(encoding="utf-8"))
    casc = casc_data["nodes"]
    gr = json.loads((OUT / "grievances_summary.json").read_text(encoding="utf-8"))
    rivers = json.loads((OUT / "rivers.geojson").read_text(encoding="utf-8"))["features"]
    wards = json.loads((OUT / "wards.geojson").read_text(encoding="utf-8"))["features"]
    bneck = json.loads((OUT / "bottlenecks.geojson").read_text(encoding="utf-8"))["features"]
    flood = json.loads((OUT / "flood_prone.geojson").read_text(encoding="utf-8"))["features"]
    vuln = json.loads((OUT / "vulnerable.geojson").read_text(encoding="utf-8"))["features"]
    lost = json.loads((OUT / "lakes_lost.geojson").read_text(encoding="utf-8"))["features"]
    typ = json.loads((OUT / "typology.geojson").read_text(encoding="utf-8"))["features"]

    # Compute reference 90 mm SCS-CN risk score per reach (matching panels.js formula)
    by_id = {n["id"]: n for n in casc}
    kids = {n["id"]: [] for n in casc}
    for n in casc:
        if n["next"] in kids:
            kids[n["next"]].append(n["id"])
    indeg = {nid: len(kids[nid]) for nid in by_id}
    q = [nid for nid, d in indeg.items() if d == 0]
    routed_m3 = {}
    scores = {}
    for u in q:
        n = by_id[u]
        up_m3 = sum(routed_m3.get(k, 0.0) for k in kids[u])
        gross = n["ref_90mm_local_m3"] + up_m3
        ret = min(gross * 0.85, gross * min(0.20, 0.02 * n.get("existing_lakes", 0)))
        net = max(0.0, gross - ret)
        routed_m3[u] = net
        q24 = net / 86400.0
        vol_s = 26.0 * math.log1p(q24 / 4.0)
        flat_b = 5.0 / (1.0 + (n.get("slope_mpkm") or 5.0) / 5.0)
        b_eff = n.get("bottlenecks", 0) + 0.2 * max(0, n.get("audit_points", 0) - n.get("bottlenecks", 0))
        loc_s = (
            11.0 * math.log1p(b_eff / 3.0)
            + 8.0 * math.log1p((n.get("flood_spots", 0) + 0.3 * n.get("vulnerable_spots", 0)) / 3.0)
            + 5.0 * math.log1p(n.get("typology_segments", 0) / 40.0)
        ) * 0.90
        scores[u] = min(99, round(100.0 * (1.0 - math.exp(-(vol_s + flat_b + loc_s) / 55.0))))
        nxt = n["next"]
        if nxt in indeg:
            indeg[nxt] -= 1
            if indeg[nxt] == 0:
                q.append(nxt)

    bneck_hi = [shape(f["geometry"]) for f in bneck if f["properties"].get("severity") == "High"]
    bneck_all = [shape(f["geometry"]) for f in bneck]
    flood_pts = [shape(f["geometry"]) for f in flood]
    vuln_pts = [shape(f["geometry"]) for f in vuln]
    lost_polys = [shape(f["geometry"]) for f in lost]
    typ_lines = [shape(f["geometry"]) for f in typ]
    reach_bufs = [(rf["properties"]["id"], shape(rf["geometry"]).buffer(0.015)) for rf in rivers]

    dem_path = ensure_copernicus_dem()
    wc_path = SOURCE_DIR / "tif1.tif"
    wp_path = RAW / "worldpop/ind_ppp_2020_1km_Aggregated_UNadj.tif"

    dem_src = rasterio.open(dem_path)
    wc_src = rasterio.open(wc_path)
    wp_src = rasterio.open(wp_path) if wp_path.exists() else None
    wc_bounds = wc_src.bounds

    rows_local = []
    rows_routed = []

    try:
        for wf in wards:
            p = wf["properties"]
            wg = shape(wf["geometry"])
            area_km2 = max(0.05, float(p.get("area_km2") or (wg.area * 111.32 * 108.5)))

            slope_deg = 2.0
            try:
                d_img, _ = rio_mask(dem_src, [mapping(wg)], crop=True)
                d_band = d_img[0].astype(np.float64)
                d_valid = (d_band > -500) & (d_band < 3000)
                if d_valid.sum() > 9:
                    d_nan = np.where(d_valid, d_band, np.nan)
                    gy, gx = np.gradient(d_nan, 30.0, 30.0)
                    sl = np.degrees(np.arctan(np.hypot(gx, gy)))
                    sl_fin = sl[np.isfinite(sl)]
                    if sl_fin.size:
                        slope_deg = round(float(np.mean(sl_fin)), 2)
            except Exception:
                pass

            built_frac = 0.75
            bx0, by0, bx1, by1 = wg.bounds
            if bx1 > wc_bounds.left and bx0 < wc_bounds.right and by1 > wc_bounds.bottom and by0 < wc_bounds.top:
                try:
                    w_img, _ = rio_mask(wc_src, [mapping(wg)], crop=True)
                    wv = w_img[0]
                    w_valid = wv[wv > 0]
                    if w_valid.size >= 50:
                        built_frac = float((w_valid == 50).sum()) / float(w_valid.size)
                except Exception:
                    pass

            nb_hi = sum(1 for g in bneck_hi if wg.contains(g))
            nb_all = sum(1 for g in bneck_all if wg.contains(g))
            p["audit_bottlenecks"] = int(nb_all)
            p["audit_bottlenecks_high"] = int(nb_hi)
            nf = sum(1 for g in flood_pts if wg.contains(g))
            nv = sum(1 for g in vuln_pts if wg.contains(g))
            lost_km2 = sum(wg.intersection(g).area * 111.32 * 108.5 for g in lost_polys if wg.intersects(g))
            typ_km = sum(wg.intersection(g).length * 111.0 for g in typ_lines if wg.intersects(g))

            # Physical local waterlogging risk (un-tuned area-normalized drivers; no upstream accumulation)
            local_raw = (
                1.0 / (1.0 + slope_deg / 2.0)
                + built_frac
                + math.log1p(nb_hi / area_km2)
                + math.log1p((lost_km2 / area_km2) * 20.0)
                + math.log1p(typ_km / area_km2)
                + math.log1p((nf + 0.5 * nv) / area_km2)
            )
            local_idx = min(99, round(100.0 * (1.0 - math.exp(-local_raw / 3.5))))
            p["local_risk_index"] = local_idx
            p["slope_deg"] = slope_deg
            p["built_up_pct"] = round(built_frac * 100.0, 1)

            if not p.get("in_vrishabhavati") or (p.get("total_complaints", 0) == 0):
                continue

            pop_val = None
            if wp_src is not None:
                try:
                    wimg, _ = rio_mask(wp_src, [mapping(wg)], crop=True)
                    wvals = wimg[0]
                    wvals = wvals[(wvals > 0) & (wvals < 1e9)]
                    if wvals.size:
                        pop_val = float(wvals.sum())
                except Exception:
                    pass
            if pop_val is None and wp_src is not None:
                try:
                    c = wg.centroid
                    val = float(next(wp_src.sample([(c.x, c.y)]))[0])
                    if 0 < val < 1e9:
                        pop_val = val * area_km2
                except Exception:
                    pass

            wc_all = float(p.get("water_complaints", 0))
            wc_mj = float(p.get("mayjun_water_complaints", 0))
            rec = {
                "ward": p["name"],
                "local_index": float(local_idx),
                "wc_all": wc_all,
                "wc_all_km2": wc_all / area_km2,
                "wc_all_10k": (10000.0 * wc_all / pop_val) if (pop_val and pop_val > 100) else None,
                "wc_mj": wc_mj,
                "wc_mj_km2": wc_mj / area_km2,
                "wc_mj_10k": (10000.0 * wc_mj / pop_val) if (pop_val and pop_val > 100) else None,
                "slope_deg": slope_deg,
                "built_frac": built_frac,
                "bneck_km2": nb_hi / area_km2,
                "fv_km2": (nf + 0.5 * nv) / area_km2,
                "lost_frac": lost_km2 / area_km2,
                "typ_km_km2": typ_km / area_km2,
            }
            rows_local.append(rec)

            hit_scores = [scores[rid] for rid, rbuf in reach_bufs if rbuf.intersects(wg) and rid in scores]
            if hit_scores:
                rows_routed.append({**rec, "routed_index": float(np.mean(hit_scores))})
    finally:
        dem_src.close()
        wc_src.close()
        if wp_src is not None:
            wp_src.close()

    write_geojson(OUT / "wards.geojson", wards)

    def sp_res(xs, ys):
        if len(xs) < 4 or len(set(xs)) < 2 or len(set(ys)) < 2:
            return {"n": len(xs), "rho": None, "p_value": None}
        r = spearmanr(xs, ys)
        return {"n": len(xs), "rho": round(float(r.statistic), 3), "p_value": round(float(r.pvalue), 4)}

    def eval_suite(rows, key):
        pop_rows = [r for r in rows if r["wc_all_10k"] is not None]
        return {
            "all_jan_jun": {
                "raw_counts": sp_res([r[key] for r in rows], [r["wc_all"] for r in rows]),
                "per_ward_area_km2": sp_res([r[key] for r in rows], [r["wc_all_km2"] for r in rows]),
                "per_10k_population": sp_res([r[key] for r in pop_rows], [r["wc_all_10k"] for r in pop_rows]),
            },
            "monsoon_may_jun": {
                "raw_counts": sp_res([r[key] for r in rows], [r["wc_mj"] for r in rows]),
                "per_ward_area_km2": sp_res([r[key] for r in rows], [r["wc_mj_km2"] for r in rows]),
                "per_10k_population": sp_res([r[key] for r in pop_rows], [r["wc_mj_10k"] for r in pop_rows]),
            },
        }

    driver_corrs = {
        k: {
            "vs_all_per_km2": sp_res([r[k] for r in rows_local], [r["wc_all_km2"] for r in rows_local]),
            "vs_mayjun_per_km2": sp_res([r[k] for r in rows_local], [r["wc_mj_km2"] for r in rows_local]),
        }
        for k in ["slope_deg", "built_frac", "bneck_km2", "fv_km2", "lost_frac", "typ_km_km2"]
    }

    local_suite = eval_suite(rows_local, "local_index")
    routed_suite = eval_suite(rows_routed, "routed_index")
    n_tot = len(casc)
    n_aud = sum(1 for n in casc if n.get("has_audit_data"))
    write_json(OUT / "validation.json", {
        "checks": [
            {"check": "Elevation & slope source", "result": "Computed from Copernicus GLO-30 (30 m) DEM; mod-foundation_DEM.tif is visual hillshade only"},
            {"check": "Runoff & cascade model status", "result": "Split outputs: SCS-CN routed conveyance volume (ML, m3/s) vs local waterlogging risk (0-99, area-normalised local drivers). Both remain uncalibrated against flood depths."},
            {"check": "Field-audit spatial coverage", "result": f"{n_aud} of {n_tot} river reaches have BBMP drain/audit points; {n_tot - n_aud} outer reaches lack field audit data"},
            {"check": "Rainfall & gauge gap", "result": "1901–2025 city-wide monthly series (1991–2020 LPA = 1,077.1 mm); no sub-hourly storm gauges or stream gauges"},
            {"check": "WorldCover 10 m footprint", "result": "tif1.tif covers central/eastern urban corridor; western outer reaches use assumed CN = 82 and built-up = 75%"},
            {"check": "Civic grievances (Jan–Jun 2025)", "result": f"{gr['total_complaints']:,} BBMP complaints ({gr['water_drain_complaints']:,} water/drain/lake; {len(rows_local)} matched inside-Vrishabhavati wards, {len(rows_routed)} intersecting river reaches)"},
        ],
        "grievance_validation": {
            "diagnosis": "The SCS-CN routed downstream volume index correlates negatively with BBMP ward complaints because downstream reaches accumulate large peri-urban catchments where portal complaints are sparse, while dense inner headwater wards file more complaints. Splitting out an un-tuned local waterlogging risk index removes this negative bias, but composite correlations remain weak and statistically non-significant (p > 0.05) across both Jan–Jun and May–Jun (monsoon-onset) windows.",
            "method": "Spearman rank correlation across matched inside-Vrishabhavati wards comparing (1) local waterlogging risk index (un-tuned composite of Copernicus slope, WorldCover built-up %, bottleneck density, lost-lake fraction, drain-typology density, flood/vulnerable point density — zero upstream accumulation) and (2) routed conveyance priority index (90 mm SCS-CN), evaluated against BBMP water/drain complaints for all Jan–Jun 2025 and monsoon-onset May–Jun 2025 (raw, per km2, and per 10k WorldPop 2020 residents).",
            "local_waterlogging_index": local_suite,
            "routed_conveyance_index": routed_suite,
            "driver_correlations_per_km2": driver_corrs,
            "raw_counts": local_suite["all_jan_jun"]["raw_counts"],
            "per_ward_area_km2": local_suite["all_jan_jun"]["per_ward_area_km2"],
            "per_10k_population": local_suite["all_jan_jun"]["per_10k_population"],
            "limits": "Even after removing upstream flow accumulation and isolating May–Jun monsoon onset, the physical local waterlogging index does not validate strongly against BBMP portal complaints (all p > 0.05; single drivers |rho| <= 0.26, all p > 0.11). Outer southern wards file frequent street-drain grievances where BBMP Raja Kaluve audit points and KML flood polygons are sparse, and urban wards near lakes have uneven portal-reporting propensity.",
        },
    })


def main():
    vrish_geom, vrish_buf, ws_features = build_boundaries_and_drains()
    build_kml_layers(vrish_geom, vrish_buf)
    build_mod_extra_layers(vrish_geom, vrish_buf)
    build_hydro_and_story(vrish_geom, ws_features)
    build_cascade_graph()
    build_interventions_and_assumptions()
    build_rasters_and_zonal(vrish_geom, ws_features)
    build_rainfall_and_grievances()
    build_validation()
    print("Done building Vrishabhavati dashboard data in web/data/.")


if __name__ == "__main__":
    main()
