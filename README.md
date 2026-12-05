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
| **Valley Story** | 6-chapter guided walkthrough: 1901–2025 rainfall inspector, terrain & valley divides (NNE–SSW ridge, North arrow, symbol labels), lakes & lost-lake storage with SDG 6/11/13 sustainability co-benefits, Chaikin-smoothed river journey with animated flow & sea waypoints, flood hotspots & bottlenecks, and 24-ward grievance choropleth. |
| **Cascade Simulator** | Plain-language SCS Curve Number runoff & routed-volume simulator (`40–200 mm/day` or live Open-Meteo 7-day forecast), baseline vs scenario comparison, hop-by-hop blockage highlights, lake-depth slider (`0.5–2.0 m`), and **"What should we fix first?"** Top 10 intervention ranking. |
| **Explorer** | Preset investigative lenses (*Where does it flood?*, *Which lakes are lost?*, *Where are drains blocked?*, *What does my area drain into?*), click-anywhere nearest drain/lake/ward/flood/sub-basin report, reusable visible-layer legend, raw layers under *Advanced layers*, and upstream/downstream HydroRIVERS reach tracing. |
| **Rain & Grievances** | Analytical comparison view: El Niño / La Niña / Neutral rainfall comparison (`1901–2025`), dual-axis monthly rain normal vs Jan–Jun 2025 water/drain complaints, and per-area ranked Vrishabhavati ward table with shareable PNG report cards. |
| **Sources** | Formatted source cards with verified links (`rel="noopener noreferrer"`), project-team file attribution, provenance badges, Copernicus 30 m DEM transparency, and honest ward grievance Spearman validation. |

Also includes top-bar **▶ Demo** (60 s auto-play tour) and **ಕನ್ನಡ / EN** language toggle for navigation, legends, and chapter titles.

---

## Datasets Used

All Vrishabhavati source datasets live in `Vrishabhavati-main/` (plus `Vrishabhavati-main/mod_extra/`), with global/national reference layers in `data_raw/`:

| Dataset | Source File(s) | Built Output (`web/data/`) | Scope / Notes |
| --- | --- | --- | --- |
| **Valley & sub-basin boundaries** | `mod-foundation_valley_subbasins.geojson`, `mod-foundation_gba_boundary.geojson` | `basin.geojson` (1), `watersheds.geojson` (2), `subbasins.geojson` (10), `gba_boundary.geojson` (1) | HydroBASINS L12 Vrishabhavati units (`4121591230`, `4121591400`) and GBA city boundary. |
| **River network & sea route** | `data_raw/hydrosheds/HydroRIVERS_v10_as_shp/` | `rivers.geojson` (17 reaches), `story.json` | Connected reach topology (`id -> next`) inside Vrishabhavati plus downstream path via Arkavathi & Cauvery. |
| **Stormwater drains & typology** | `mod-foundation_primarydrains.geojson`, `mod-foundation_secondarydrains.geojson`, `mod-foundation_typology_analysis.geojson` | `primary_drains.geojson` (80), `secondary_drains.geojson` (176), `typology.geojson` (452) | Filtered to Vrishabhavati Valley (`VV_1`, `VV_2`). |
| **Field-audit bottlenecks** | `mod_extra/form-1.csv`, `form-2.csv`, `form-3.csv` | `bottlenecks.geojson` (285) | Geolocated drain audits: stagnant water, solid waste in drains, obstructed culverts, and community flood history. |
| **Lakes, ponds, wetlands & green cover** | `mod_extra/lakes_existing.geojson`, `lakes_lost.geojson`; `lakes.kml`, `bbmp lakes.kml`, `urban and rural lakes.kmz`, `ponds.kml`, `wetlands.kml`, `bbmp parks.kml`, `ecosensitive zones.kml` | `lakes_existing.geojson` (69; 47 inside boundary = 248.79 ha, 371.23 ha w/ buffer), `lakes_lost.geojson` (54; 41 inside boundary = 224.16 ha, 304.30 ha w/ buffer), `wetlands.geojson` (48) | Overlap-deduplicated union areas: lost lakes strictly inside Vrishabhavati = **224.16 ha** (**2.24 billion litres** at assumed 1.0 m depth); including 1.3 km buffer = **304.30 ha** (3.04 billion litres). |
| **Flood & vulnerability hotspots** | `flood prone.kml`, `culnerable.kml`, `slopes.kml` | `flood_prone.geojson` (40), `vulnerable.geojson` (89), `slopes.geojson` (125) | 25 flood-prone points and 75 vulnerable spots fall directly inside the valley boundary (rest in immediate buffer). |
| **DEM, elevation & slopes** | `Vrishabhavati-main/copernicus_dem_30m.tif` (Copernicus GLO-30 30 m), `mod-foundation_DEM.tif` | `story.json`, `zonal.json`, `cascade.json`, `img/dem.png` | River elevation profile, sub-basin elevation/slope stats, and reach slopes are computed from **Copernicus GLO-30 (30 m) DEM**; `mod-foundation_DEM.tif` is retained strictly as a `Reference / visual only` hillshade overlay. |
| **Rasters & zonal stats** | `tif1.tif` (ESA WorldCover 10 m), `data_raw/worldpop/ind_ppp_2020_1km_Aggregated_UNadj.tif`, `copernicus_dem_30m.tif` | `img/bounds.json`, `zonal.json`, `cascade.json` | Per-subbasin land-cover shares, WorldPop population, Copernicus 30 m elevation/slope, and area-weighted **SCS Curve Numbers** (HSG C, AMC II assumptions). |
| **Rainfall & live forecast** | `rainfall.csv` + Open-Meteo `/v1/forecast` (live browser fetch, cached offline) | `rain_summary.json` | 125-year monthly/annual series with 1991–2020 LPA (`1,077.1 mm`), plus live 7-day forecast at `12.95°N, 77.50°E`. |
| **Wards & BBMP grievances** | `mod_extra/gba_wards.geojson`, `grievnace.csv` | `wards.geojson` (204), `grievances_summary.json`, `validation.json` | 126,974 total complaints (Jan–Jun 2025); 6,352 water/drain/lake complaints; 27 Vrishabhavati wards matched for Spearman validation. |
| **Cascade network graph** | Derived from `rivers`, `copernicus_dem_30m.tif`, `tif1.tif`, `bottlenecks`, `flood_prone`, `vulnerable`, `lakes_existing`, `lakes_lost`, `typology`, `wards` | `cascade.json` | SCS-CN runoff depth/volume, downstream routed volume (litres & 24h m³/s eq.), lake-restoration storage, and Top 10 intervention ranking. |

### Known Data Limitations & Validation
- `mod-foundation_DEM.tif` is a 4-band visual RGBA hillshade (`Reference / visual only`), not elevation in metres; all elevation and slope figures use **Copernicus GLO-30 (30 m) DEM**.
- `rainfall.csv` is a city-wide monthly series (no per-station daily storm gauges or live water-level sensors).
- `cascade.json` uses **uncalibrated SCS Curve Number physics** (HSG C, AMC II assumptions; outer reaches outside `tif1.tif` use assumed CN = 82) and is not a calibrated hydraulic flood-depth model.
- **Ward grievance validation (`validation.json`):** Across 27 matched Vrishabhavati wards, Spearman rank correlation between the SCS-CN index and BBMP water/drain complaints (Jan–Jun 2025) is `ρ = -0.584` (`p = 0.0014`) raw, `ρ = -0.306` (`p = 0.12`) per km², and `ρ = -0.755` (`p = 0.0`) per 10k population — reported honestly without tuning because downstream reaches accumulate higher runoff volumes while Jan–Jun portal complaints cluster in denser central wards.

### Roadmap (Out of Scope for Static Site)
- **Citizen flood/drainage report form:** Out of scope for this static site (requires an authenticated backend & database to store and moderate submissions); planned as a future API-backed phase.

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

---

Bengaluru's lost lakes could have held about 2.24 billion litres. Here's where to restore them first.
