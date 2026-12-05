<p align="center"><img src="web/img/logo.png" alt="JalaDrishti" width="360"></p>

# JalaDrishti · Vrishabhavati Valley Explorer (AQUA CASCADE)

An interactive flood-risk digital twin and hydrological explorer for the **Vrishabhavati valley sub-basin** (Arkavathi / Cauvery basin, Bengaluru, Karnataka; ~285.6 km² across Upper and Lower Vrishabhavati).

The dashboard brings together valley boundaries, stormwater drains (Raja Kaluves), drain-edge typology, existing and lost lakes, field-audit bottlenecks, flood-prone hotspots, 1901–2025 rainfall, and 2025 BBMP civic grievances to answer three core questions:

1. **Where could flooding happen?** Mapped flood-prone hotspots, vulnerable spots, and affected wards.
2. **Why could it happen?** Lost lake retention, heavy rainfall spikes, encroached drain edges, and field-audited solid-waste/stagnation bottlenecks.
3. **What happens next?** Rule-based **AQUA CASCADE** downstream propagation along connected Vrishabhavati river reaches when rainfall increases or a channel is blocked.

---

## Dashboard Views

| View | Purpose |
| --- | --- |
| **Valley Story** | 6-chapter guided walkthrough covering 1901–2025 rainfall, terrain & valley divides, lakes & stormwater drains, an animated river journey to the Bay of Bengal, flood hotspots & bottlenecks, and urban pressure. |
| **Cascade Simulator** | What-if prioritisation simulator with a rainfall slider (`40–200 mm/day`) and channel blockage selector that computes a non-saturating 0–100 priority index combining HydroRIVERS accumulation, Copernicus 30 m slope, upstream cascade propagation, and field-audit/lost-lake pressures. |
| **Explorer** | Toggleable 17-layer map (with optional context layers off by default) featuring search, feature inspection, upstream/downstream HydroRIVERS reach tracing, and sub-basin land-cover/DEM/population summaries. |
| **Rain & Grievances** | 125-year rainfall statistics (1991–2020 LPA = 1,077.1 mm, El Niño / La Niña comparison) and Jan–Jun 2025 BBMP water/drain/lake grievance analysis across matched Vrishabhavati wards. |
| **Sources** | Data provenance badges (`Observed`, `Derived`, `Estimated`, `Modelled`, `Reference`, `Reference / visual only`), Copernicus 30 m DEM vs visual-hillshade transparency, field-audit coverage, and hydraulic calibration gaps. |

---

## Datasets Used

All Vrishabhavati source datasets live in `Vrishabhavati-main/` (plus `Vrishabhavati-main/mod_extra/`), with global/national reference layers in `data_raw/`:

| Dataset | Source File(s) | Built Output (`web/data/`) | Scope / Notes |
| --- | --- | --- | --- |
| **Valley & sub-basin boundaries** | `mod-foundation_valley_subbasins.geojson`, `mod-foundation_gba_boundary.geojson` | `basin.geojson` (1), `watersheds.geojson` (2), `subbasins.geojson` (10), `gba_boundary.geojson` (1) | HydroBASINS L12 Vrishabhavati units (`4121591230`, `4121591400`) and GBA city boundary. |
| **River network & sea route** | `data_raw/hydrosheds/HydroRIVERS_v10_as_shp/` | `rivers.geojson` (17 reaches), `story.json` | Connected reach topology (`id -> next`) inside Vrishabhavati plus downstream path via Arkavathi & Cauvery. |
| **Stormwater drains & typology** | `mod-foundation_primarydrains.geojson`, `mod-foundation_secondarydrains.geojson`, `mod-foundation_typology_analysis.geojson` | `primary_drains.geojson` (80), `secondary_drains.geojson` (176), `typology.geojson` (452) | Filtered to Vrishabhavati Valley (`VV_1`, `VV_2`). |
| **Field-audit bottlenecks** | `mod_extra/form-1.csv`, `form-2.csv`, `form-3.csv` | `bottlenecks.geojson` (285) | Geolocated drain audits: stagnant water, solid waste in drains, obstructed culverts, and community flood history. |
| **Lakes, ponds, wetlands & green cover** | `mod_extra/lakes_existing.geojson`, `lakes_lost.geojson`; `lakes.kml`, `bbmp lakes.kml`, `urban and rural lakes.kmz`, `ponds.kml`, `wetlands.kml`, `bbmp parks.kml`, `ecosensitive zones.kml` | `lakes_existing.geojson` (69), `lakes_lost.geojson` (54), `waterbodies.geojson` (180), `bbmp_lakes.geojson` (67), `ponds.geojson` (282), `wetlands.geojson` (48), `parks.geojson` (532), `ecosensitive.geojson` (1) | Captures both existing water bodies and lost/encroached lake beds. |
| **Flood & vulnerability hotspots** | `flood prone.kml`, `culnerable.kml`, `slopes.kml` | `flood_prone.geojson` (40), `vulnerable.geojson` (89), `slopes.geojson` (125) | 25 flood-prone points and 75 vulnerable spots fall directly inside the valley boundary (rest in immediate buffer). |
| **DEM, elevation & slopes** | `Vrishabhavati-main/copernicus_dem_30m.tif` (Copernicus GLO-30 30 m), `mod-foundation_DEM.tif` | `story.json`, `zonal.json`, `cascade.json`, `img/dem.png` | River elevation profile, sub-basin elevation/slope stats, and reach slopes are computed from **Copernicus GLO-30 (30 m) DEM**; `mod-foundation_DEM.tif` is retained strictly as a `Reference / visual only` hillshade overlay. |
| **Rasters & zonal stats** | `tif1.tif` (ESA WorldCover 10 m), `data_raw/worldpop/ind_ppp_2020_1km_Aggregated_UNadj.tif`, `copernicus_dem_30m.tif` | `img/bounds.json`, `zonal.json` | Per-subbasin land-cover shares, WorldPop population totals, and Copernicus 30 m elevation/slope stats. |
| **Rainfall (1901–2025)** | `rainfall.csv` | `rain_summary.json` | 125-year monthly/annual series with 1991–2020 LPA (`1,077.1 mm`) and El Niño / La Niña flags. |
| **Wards & BBMP grievances** | `mod_extra/gba_wards.geojson`, `grievnace.csv` | `wards.geojson` (204), `grievances_summary.json` | 126,974 total complaints (Jan–Jun 2025); 6,352 water/drain/lake complaints; 24 matched Vrishabhavati wards. |
| **Cascade network graph** | Derived from `rivers`, `copernicus_dem_30m.tif`, `tif1.tif`, `bottlenecks`, `flood_prone`, `vulnerable`, `lakes_existing`, `lakes_lost`, `typology`, `wards` | `cascade.json` | Reach-level hydrological & field-audit attributes for the non-saturating **AQUA CASCADE** prioritisation index. |

### Known Data Limitations
- `mod-foundation_DEM.tif` is a 4-band visual RGBA hillshade (`Reference / visual only`), not elevation in metres; all elevation and slope figures use **Copernicus GLO-30 (30 m) DEM**.
- `rainfall.csv` is a city-wide monthly series (no per-station daily storm gauges or live water-level sensors).
- `cascade.json` drives an **uncalibrated rule-based prioritisation index**, not a calibrated hydraulic flood-depth model; 8 of 17 outer reaches lie outside the BBMP drain/field-audit footprint and are flagged `"No audit data"`.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend UI & Maps** | Vanilla HTML5, CSS3, ES Modules (`web/index.html`, `web/css/app.css`, `web/js/`), [MapLibre GL JS](https://maplibre.org/) `4.7.1`, [Chart.js](https://www.chartjs.org/) `4.4.1`, OpenFreeMap Liberty basemap, Esri World Imagery |
| **Data Pipeline (Backend)** | Python 3 (`.venv`), `pandas`, `numpy`, `shapely`, `rasterio`, `pyproj`, `pyshp` (`shapefile`), `Pillow`, `scipy` (see [pipeline/requirements.txt](file:///c:/Users/koush/OneDrive/Desktop/lu/pipeline/requirements.txt)) |
| **Testing** | Python + Playwright headless Chromium (`tests/e2e.py`) |

---

## How to Run

### 1. Backend / Data Pipeline (Rebuild `web/data/`)
Pre-built outputs are already committed in `web/data/`. To regenerate all GeoJSONs, JSON summaries, and raster PNGs from `Vrishabhavati-main/`:

**Windows (PowerShell):**
```powershell
# Optional: create/activate virtual environment and install dependencies
python -m venv .venv
.\.venv\Scripts\pip.exe install -r pipeline\requirements.txt

# Run the Vrishabhavati data builder
.\.venv\Scripts\python.exe pipeline\build_vrishabhavati.py
```

**macOS / Linux:**
```bash
python3 -m venv .venv
.venv/bin/pip install -r pipeline/requirements.txt
.venv/bin/python pipeline/build_vrishabhavati.py
```

### 2. Frontend (Static Dashboard Server)
`web/` has no build step and runs directly from any static HTTP server.

**Windows (PowerShell):**
```powershell
cd web
..\.venv\Scripts\python.exe -m http.server 8000
```

**macOS / Linux:**
```bash
cd web && python3 -m http.server 8000
```

Then open **http://localhost:8000** in your browser.

### 3. End-to-End Verification (Optional)
Requires `playwright` (with Chromium installed) and `npm` (for local caching of MapLibre/Chart.js in temp):

```powershell
.\.venv\Scripts\python.exe tests\e2e.py
```

---

## Repository Structure

```text
lu/
├── Vrishabhavati-main/      # Raw KML/KMZ, GeoJSON, GeoTIFF, CSV datasets + mod_extra/
├── data_raw/                # Reference HydroSHEDS shapefiles and WorldPop raster
├── pipeline/
│   ├── common.py            # Vrishabhavati bounds, IDs, and JSON/GeoJSON helpers
│   ├── build_vrishabhavati.py  # Offline builder generating all files in web/data/
│   ├── requirements.txt     # Python dependencies
│   └── run_all.sh           # Shell wrapper for build_vrishabhavati.py
├── web/
│   ├── index.html           # App shell and navigation views
│   ├── css/app.css          # Styling
│   ├── js/                  # main.js, data.js, layers.js, panels.js, story.js
│   ├── img/                 # App logos and icons
│   └── data/                # Generated GeoJSONs, JSONs, and raster PNG overlays
├── tests/
│   └── e2e.py               # Headless Chromium smoke test
└── README.md
```
