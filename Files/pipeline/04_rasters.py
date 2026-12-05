"""Raster layers and per-watershed zonal statistics.

Sources (read remotely with HTTP range requests where the server allows it):
  Copernicus DEM GLO-30 (AWS open data)          -> elevation, slope, hillshade, D8 flow accumulation
  ESA WorldCover 2021 v200 10 m (AWS open data)  -> land cover
  CHIRPS v3.0 annual (UCSB CHC)                   -> gridded annual rainfall 1991-2025
  WorldPop 2020 1 km UN-adjusted                  -> population estimate

Outputs (web/data):
  img/hillshade.png, img/elevation.png, img/slope.png, img/flowacc.png, img/landcover.png, img/population.png
  img/bounds.json            lon/lat corners for every PNG (all are EPSG:3857 rasters over BBOX)
  chirps_grid.geojson        0.05 deg CHIRPS cells with one property per year (y1991..y2025) + normal
  zonal.json                 per-watershed elevation / slope / land cover / rainfall / population
"""
import os

import numpy as np
import rasterio
import requests
from PIL import Image
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_bounds as tf_from_bounds
from rasterio.warp import reproject
from rasterio.windows import from_bounds as win_from_bounds
from shapely.geometry import box, shape

from common import BBOX, OUT, RAW, UA, WORK, feature, read_json, write_geojson, write_json

os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
os.environ.setdefault("CPL_VSIL_CURL_ALLOWED_EXTENSIONS", ".tif")
os.environ.setdefault("GDAL_HTTP_MERGE_CONSECUTIVE_RANGES", "YES")

CACHE = RAW / "rasters"
IMG = OUT / "img"
RES = 1 / 1200  # 3 arc-seconds (~90 m) analysis grid
W = int(round((BBOX[2] - BBOX[0]) / RES))
H = int(round((BBOX[3] - BBOX[1]) / RES))
GRID_T = tf_from_bounds(*BBOX, W, H)
FIRST_YEAR, LAST_YEAR = 1991, 2025
NORMAL = (1991, 2020)

WORLDCOVER = {  # class -> (label, colour) from the WorldCover product specification
    10: ("Tree cover", "#006400"), 20: ("Shrubland", "#ffbb22"), 30: ("Grassland", "#ffff4c"),
    40: ("Cropland", "#f096ff"), 50: ("Built-up", "#fa0000"), 60: ("Bare / sparse vegetation", "#b4b4b4"),
    70: ("Snow and ice", "#f0f0f0"), 80: ("Permanent water", "#0064c8"), 90: ("Herbaceous wetland", "#0096a0"),
    95: ("Mangroves", "#00cf75"), 100: ("Moss and lichen", "#fae6a0"),
}


# ---------------------------------------------------------------- helpers
def cached_array(name, fn):
    path = CACHE / f"{name}.npy"
    if path.exists():
        return np.load(path)
    CACHE.mkdir(parents=True, exist_ok=True)
    arr = fn()
    np.save(path, arr)
    return arr


def read_into_grid(url, resampling, dtype="float32", nodata=np.nan):
    """Read the part of a remote raster overlapping BBOX, resampled onto the analysis grid."""
    out = np.full((H, W), nodata, dtype=dtype)
    with rasterio.open(f"/vsicurl/{url}") as src:
        b = src.bounds
        ix0, iy0 = max(b.left, BBOX[0]), max(b.bottom, BBOX[1])
        ix1, iy1 = min(b.right, BBOX[2]), min(b.top, BBOX[3])
        if ix0 >= ix1 or iy0 >= iy1:
            return out
        c0, c1 = int(round((ix0 - BBOX[0]) / RES)), int(round((ix1 - BBOX[0]) / RES))
        r0, r1 = int(round((BBOX[3] - iy1) / RES)), int(round((BBOX[3] - iy0) / RES))
        win = win_from_bounds(ix0, iy0, ix1, iy1, src.transform)
        data = src.read(1, window=win, out_shape=(r1 - r0, c1 - c0), resampling=resampling)
        if src.nodata is not None and np.issubdtype(np.dtype(dtype), np.floating):
            data = np.where(data == src.nodata, np.nan, data)
        out[r0:r1, c0:c1] = data
    return out


def to_png(rgba, name):
    """Warp an RGBA array on the analysis grid (EPSG:4326) to Web Mercator and save as PNG."""
    from pyproj import Transformer
    t = Transformer.from_crs(4326, 3857, always_xy=True)
    x0, y0 = t.transform(BBOX[0], BBOX[1])
    x1, y1 = t.transform(BBOX[2], BBOX[3])
    dst_h = int(round(W * (y1 - y0) / (x1 - x0)))  # keep square pixels
    dst_t = tf_from_bounds(x0, y0, x1, y1, W, dst_h)
    out = np.zeros((4, dst_h, W), dtype=np.uint8)
    for i in range(4):
        reproject(rgba[..., i], out[i], src_transform=GRID_T, src_crs="EPSG:4326",
                  dst_transform=dst_t, dst_crs="EPSG:3857", resampling=Resampling.nearest)
    IMG.mkdir(parents=True, exist_ok=True)
    save_palette_png(np.moveaxis(out, 0, -1), IMG / f"{name}.png")
    print(f"  wrote img/{name}.png ({(IMG / f'{name}.png').stat().st_size / 1024:.0f} KB)")


def save_palette_png(rgba, path):
    """Save as an 8-bit palette PNG (5-8x smaller than RGBA). Overlays use few colours, so this is
    visually lossless; black/white shading layers (hillshade) get an exact 2-colour x 32-alpha palette."""
    rgb, alpha = rgba[..., :3], rgba[..., 3]
    if np.isin(rgb, (0, 255)).all() and (rgb == rgb[..., :1]).all():
        idx = (rgb[..., 0] > 127).astype(np.uint8) * 32 + (alpha >> 3)
        im = Image.fromarray(idx, "P")
        im.putpalette([v for i in range(64) for v in ((255,) * 3 if i >= 32 else (0,) * 3)])
        im.save(path, optimize=True, transparency=bytes(min(255, (i % 32) * 8 + 4) if i % 32 else 0 for i in range(64)))
    else:
        Image.fromarray(rgba, "RGBA").quantize(colors=128, method=Image.Quantize.FASTOCTREE,
                                               dither=Image.Dither.NONE).save(path, optimize=True)


def hex_rgb(h):
    return tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))


def ramp(values, stops, alpha=255):
    """Linear colour ramp. stops: list of (value, '#rrggbb'). NaN -> transparent."""
    vs = np.array([s[0] for s in stops], dtype=float)
    cols = np.array([hex_rgb(s[1]) for s in stops], dtype=float)
    v = np.clip(np.nan_to_num(values, nan=vs[0]), vs[0], vs[-1])
    rgba = np.zeros(values.shape + (4,), dtype=np.uint8)
    for c in range(3):
        rgba[..., c] = np.interp(v, vs, cols[:, c]).astype(np.uint8)
    rgba[..., 3] = np.where(np.isnan(values), 0, alpha)
    return rgba


# ---------------------------------------------------------------- zones
zones = read_json(WORK / "zones.json")
basin = shape(zones["basin"])
ws_ids = list(zones["watersheds"])
ws_grid = rasterize([(shape(g), i + 1) for i, g in enumerate(zones["watersheds"].values())],
                    out_shape=(H, W), transform=GRID_T, fill=0, dtype="int32")
in_basin = ws_grid > 0
cell_km2 = (RES * 111.32) ** 2 * np.cos(np.radians(BBOX[3] - (np.arange(H) + 0.5) * RES))[:, None]
cell_km2 = np.broadcast_to(cell_km2, (H, W))


def zonal(arr, fn):
    res = {}
    for i, wid in enumerate(ws_ids):
        m = ws_grid == i + 1
        v = arr[m]
        v = v[~np.isnan(v)] if np.issubdtype(v.dtype, np.floating) else v
        res[wid] = fn(v, m) if v.size else None
    return res


# ---------------------------------------------------------------- terrain
def dem():
    def fetch():
        mosaic = np.full((H, W), np.nan, dtype="float32")
        for lat in range(int(np.floor(BBOX[1])), int(np.ceil(BBOX[3]))):
            for lon in range(int(np.floor(BBOX[0])), int(np.ceil(BBOX[2]))):
                tid = f"Copernicus_DSM_COG_10_N{lat:02d}_00_E{lon:03d}_00_DEM"
                url = f"https://copernicus-dem-30m.s3.amazonaws.com/{tid}/{tid}.tif"
                print(f"  DEM tile {tid}")
                part = read_into_grid(url, Resampling.average)
                mosaic = np.where(np.isnan(part), mosaic, part)
        return mosaic
    return cached_array("dem_3s", fetch)


def slope_deg(z):
    lat = np.radians(BBOX[3] - (np.arange(H) + 0.5) * RES)[:, None]
    dy = RES * 111320.0
    dx = RES * 111320.0 * np.cos(lat)
    gy, gx = np.gradient(z)
    return np.degrees(np.arctan(np.hypot(gx / dx, gy / dy))).astype("float32")


def hillshade(z, az=315, alt=45, exag=2.0):
    lat = np.radians(BBOX[3] - (np.arange(H) + 0.5) * RES)[:, None]
    dy = RES * 111320.0
    dx = RES * 111320.0 * np.cos(lat)
    gy, gx = np.gradient(z * exag)
    sx, sy = gx / dx, -gy / dy  # rows run north->south
    slope = np.arctan(np.hypot(sx, sy))
    aspect = np.arctan2(-sx, sy)
    azr, altr = np.radians(az), np.radians(alt)
    return (np.sin(altr) * np.cos(slope) + np.cos(altr) * np.sin(slope) * np.cos(azr - aspect)).clip(0, 1)


def flow_accumulation(z):
    """D8 flow direction + accumulation with pysheds (pits/depressions filled, flats resolved)."""
    def run():
        if not hasattr(np, "in1d"):  # pysheds 0.4 still calls np.in1d, removed in NumPy 2
            np.in1d = np.isin
        from pysheds.grid import Grid
        from pysheds.view import Raster, ViewFinder
        zf = np.where(np.isnan(z), -9999, z).astype("float64")
        vf = ViewFinder(affine=GRID_T, shape=zf.shape, crs="EPSG:4326", nodata=-9999)
        grid = Grid(viewfinder=vf)
        dem_r = Raster(zf, viewfinder=vf)
        filled = grid.resolve_flats(grid.fill_depressions(grid.fill_pits(dem_r)))
        fdir = grid.flowdir(filled)
        return np.asarray(grid.accumulation(fdir), dtype="float32")
    return cached_array("flowacc_3s", run)


def terrain():
    print("Terrain (Copernicus DEM GLO-30) ...")
    z = dem()
    z_basin = np.where(in_basin, z, np.nan)
    s = slope_deg(z)
    hs = hillshade(np.nan_to_num(z, nan=np.nanmean(z)))
    # Shade relative to flat ground: darker slopes -> black, sunlit slopes -> white, flat -> transparent.
    d = hs - np.sin(np.radians(45))
    rgba = np.zeros((H, W, 4), dtype=np.uint8)
    rgba[..., :3] = np.where(d[..., None] > 0, 255, 0).astype(np.uint8)
    alpha = np.where(d > 0, np.clip(d * 3, 0, 1) * 120, np.clip(-d * 2.5, 0, 1) * 210)
    # Fade out beyond the basin so the raster has no hard rectangular edge.
    from scipy.ndimage import distance_transform_edt
    dist_km = distance_transform_edt(~in_basin) * RES * 111.32
    rgba[..., 3] = (alpha * np.clip(1 - dist_km / 12, 0, 1)).astype(np.uint8)
    to_png(rgba, "hillshade")
    elev_stops = [(450, "#5a8f4e"), (550, "#9cbf6b"), (650, "#e6dc8c"), (750, "#d9a65b"),
                  (850, "#b07a4a"), (950, "#8c5a3c"), (1100, "#f2f2f2")]
    to_png(ramp(z_basin, elev_stops, 215), "elevation")
    slope_stops = [(0, "#fff7ec"), (3, "#fdd49e"), (8, "#fc8d59"), (15, "#d7301f"), (30, "#7f0000")]
    to_png(ramp(np.where(in_basin, s, np.nan), slope_stops, 215), "slope")

    acc = flow_accumulation(z)
    up_km2 = acc * cell_km2
    lv = np.log10(np.where(in_basin & (up_km2 >= 2), up_km2, np.nan))  # show channels draining >= 2 km2
    rgba = ramp(lv, [(0.3, "#9ecae1"), (1.5, "#4292c6"), (2.7, "#08519c"), (4.0, "#08306b")])
    rgba[..., 3] = np.where(np.isnan(lv), 0, np.clip(80 + (np.nan_to_num(lv) - 0.3) * 60, 80, 255)).astype(np.uint8)
    to_png(rgba, "flowacc")

    return {
        "elev": zonal(z_basin, lambda v, m: {"mean": round(float(v.mean())), "min": round(float(v.min())),
                                             "max": round(float(v.max()))}),
        "slope": zonal(np.where(in_basin, s, np.nan), lambda v, m: round(float(v.mean()), 2)),
        "_legend": {"elevation": elev_stops, "slope": slope_stops,
                    "basin_elev": [round(float(np.nanmin(z_basin))), round(float(np.nanmax(z_basin)))]},
    }


# ---------------------------------------------------------------- land cover
def landcover():
    print("Land cover (ESA WorldCover 2021) ...")

    def fetch():
        lc = np.zeros((H, W), dtype="uint8")
        for lon in (72, 75):
            url = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
                   f"ESA_WorldCover_10m_2021_v200_N15E{lon:03d}_Map.tif")
            part = read_into_grid(url, Resampling.mode, dtype="uint8", nodata=0)
            lc = np.where(part > 0, part, lc)
        return lc
    lc = cached_array("worldcover_3s", fetch)
    rgba = np.zeros((H, W, 4), dtype=np.uint8)
    for cls, (_, col) in WORLDCOVER.items():
        m = (lc == cls) & in_basin
        rgba[m, :3] = hex_rgb(col)
        rgba[m, 3] = 220
    to_png(rgba, "landcover")

    def frac(v, m):
        a = cell_km2[m]
        tot = a.sum()
        return {str(c): round(float(a[v == c].sum() / tot), 4) for c in WORLDCOVER if (v == c).any()}
    return {"lc": zonal(lc, frac), "_legend": {str(k): v for k, v in WORLDCOVER.items()}}


# ---------------------------------------------------------------- rainfall (CHIRPS v3)
def chirps():
    print("Rainfall (CHIRPS v3 annual) ...")
    years = list(range(FIRST_YEAR, LAST_YEAR + 1))
    cb = (round(np.floor(BBOX[0] / 0.05) * 0.05, 2), round(np.floor(BBOX[1] / 0.05) * 0.05, 2),
          round(np.ceil(BBOX[2] / 0.05) * 0.05, 2), round(np.ceil(BBOX[3] / 0.05) * 0.05, 2))
    cw, ch = int(round((cb[2] - cb[0]) / 0.05)), int(round((cb[3] - cb[1]) / 0.05))

    def fetch():
        stack = []
        for y in years:
            url = f"https://data.chc.ucsb.edu/products/CHIRPS/v3.0/annual/global/tifs/chirps-v3.0.{y}.tif"
            with rasterio.open(f"/vsicurl/{url}") as src:
                win = win_from_bounds(*cb, src.transform).round_offsets().round_lengths()
                a = src.read(1, window=win, out_shape=(ch, cw)).astype("float32")
                a[a < 0] = np.nan
                stack.append(a)
            print(f"  CHIRPS {y}")
        return np.stack(stack)
    cube = cached_array("chirps_annual", fetch)  # (years, ch, cw)
    normal = np.nanmean(cube[[years.index(y) for y in range(NORMAL[0], NORMAL[1] + 1)]], axis=0)

    feats = []
    for r in range(ch):
        for c in range(cw):
            x0, y1 = cb[0] + c * 0.05, cb[3] - r * 0.05
            cell = box(x0, y1 - 0.05, x0 + 0.05, y1)
            if not cell.intersects(basin.buffer(0.1)):
                continue
            props = {"id": r * cw + c, "normal": round(float(normal[r, c]))}
            props.update({f"y{y}": round(float(cube[i, r, c])) for i, y in enumerate(years)})
            props["in"] = bool(cell.intersects(basin))
            feats.append(feature(cell, props))
    write_geojson(OUT / "chirps_grid.geojson", feats, {"source": "CHIRPS v3.0 annual", "units": "mm/yr",
                                                       "normal": list(NORMAL), "years": [years[0], years[-1]]})

    # Area-weighted watershed means: map each analysis-grid cell to its CHIRPS cell.
    rows = ((cb[3] - (BBOX[3] - (np.arange(H) + 0.5) * RES)) / 0.05).astype(int)
    cols = ((BBOX[0] + (np.arange(W) + 0.5) * RES - cb[0]) / 0.05).astype(int)
    rr, cc = np.meshgrid(rows, cols, indexing="ij")

    def series(v, m):
        a = cell_km2[m]
        vals = cube[:, rr[m], cc[m]]
        mm = (vals * a).sum(axis=1) / a.sum()
        return {"normal": round(float(normal[rr[m], cc[m]] @ a / a.sum())),
                "annual": [round(float(x)) for x in mm]}
    return {"rain": zonal(ws_grid, series), "_legend": {"years": [years[0], years[-1]], "normal": list(NORMAL)}}


# ---------------------------------------------------------------- population (WorldPop)
def population():
    print("Population (WorldPop 2020, 1 km) ...")
    path = RAW / "worldpop" / "ind_ppp_2020_1km_Aggregated_UNadj.tif"
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        url = ("https://data.worldpop.org/GIS/Population/Global_2000_2020_1km_UNadj/2020/IND/"
               "ind_ppp_2020_1km_Aggregated_UNadj.tif")
        with requests.get(url, headers={"User-Agent": UA}, stream=True, timeout=600) as r:
            r.raise_for_status()
            with open(path, "wb") as f:
                for chunk in r.iter_content(1 << 20):
                    f.write(chunk)
    with rasterio.open(path) as src:
        win = win_from_bounds(*BBOX, src.transform).round_offsets().round_lengths()
        pop = src.read(1, window=win).astype("float64")
        pop[pop < 0] = np.nan
        wt = src.window_transform(win)
    # Count people per watershed at native 1 km resolution (cell centre in watershed).
    wsg = rasterize([(shape(g), i + 1) for i, g in enumerate(zones["watersheds"].values())],
                    out_shape=pop.shape, transform=wt, fill=0, dtype="int32")
    counts = {wid: int(round(np.nansum(pop[wsg == i + 1]))) for i, wid in enumerate(ws_ids)}
    # Display: density on the analysis grid
    dens = np.zeros((H, W), dtype="float32")
    reproject(np.nan_to_num(pop).astype("float32"), dens, src_transform=wt, src_crs="EPSG:4326",
              dst_transform=GRID_T, dst_crs="EPSG:4326", resampling=Resampling.nearest)
    lv = np.where(in_basin & (dens >= 25), np.log10(np.maximum(dens, 1)), np.nan)
    stops = [(1.4, "#fde0dd"), (2.0, "#fa9fb5"), (2.6, "#dd3497"), (3.3, "#7a0177"), (4.0, "#49006a")]
    to_png(ramp(lv, stops, 200), "population")
    return {"pop": counts, "_legend": {"population": stops}}


if __name__ == "__main__":
    results, legend = {}, {}
    for step in (terrain, landcover, chirps, population):
        res = step()
        legend.update(res.pop("_legend"))
        results.update(res)
    write_json(IMG / "bounds.json", {"bbox": list(BBOX),
                                     "coordinates": [[BBOX[0], BBOX[3]], [BBOX[2], BBOX[3]],
                                                     [BBOX[2], BBOX[1]], [BBOX[0], BBOX[1]]]})
    out = {wid: {"area_km2": round(float(cell_km2[ws_grid == i + 1].sum()), 1)} for i, wid in enumerate(ws_ids)}
    for key in ("elev", "slope", "lc", "rain", "pop"):
        for wid, v in results[key].items():
            out[wid][key] = v
    write_json(OUT / "zonal.json", {"years": [FIRST_YEAR, LAST_YEAR], "normal": list(NORMAL),
                                    "worldcover": {str(k): v for k, v in WORLDCOVER.items()},
                                    "legend": legend, "watersheds": out})
