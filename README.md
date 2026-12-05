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
| **Cascade Simulator** | Plain-language SCS Curve Number simulator (`40–200 mm/day` or live Open-Meteo 7-day forecast) splitting **conveyance / routed downstream volume** (`ML`, `m³/s`, priority) from **local waterlogging risk** (area-normalised physical drivers), plus baseline vs scenario comparison, hop-by-hop blockage highlights, lake-depth slider (`0.5–2.0 m`), and **"What should we fix first?"** Top 10 ranking. |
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
| **Wards & BBMP grievances** | `mod_extra/gba_wards.geojson`, `grievnace.csv` | `wards.geojson` (204), `grievances_summary.json`, `validation.json` | 126,974 total complaints (Jan–Jun 2025); 6,352 water/drain/lake complaints (2,981 in May–Jun onset); 38 inside-Vrishabhavati wards (27 intersecting river reaches) used in Spearman validation. |
| **Cascade network graph** | Derived from `rivers`, `copernicus_dem_30m.tif`, `tif1.tif`, `bottlenecks`, `flood_prone`, `vulnerable`, `lakes_existing`, `lakes_lost`, `typology`, `wards` | `cascade.json` | SCS-CN runoff depth/volume, downstream routed volume (litres & 24h m³/s eq.), area-normalised `local_risk_index`, lake-restoration storage, and Top 10 intervention ranking. |

### Known Data Limitations & Validation
- `mod-foundation_DEM.tif` is a 4-band visual RGBA hillshade (`Reference / visual only`), not elevation in metres; all elevation and slope figures use **Copernicus GLO-30 (30 m) DEM**.
- `rainfall.csv` is a city-wide monthly series (no per-station daily storm gauges or live water-level sensors).
- `cascade.json` uses **uncalibrated SCS Curve Number physics** (HSG C, AMC II assumptions; outer reaches outside `tif1.tif` use assumed CN = 82) and is not a calibrated hydraulic flood-depth model.
- **Ward grievance validation (`validation.json`):** The SCS-CN **routed conveyance index** (`n = 27` reach-intersecting wards) correlates negatively with BBMP water/drain complaints (Jan–Jun 2025: `ρ = -0.584, p = 0.0014` raw; `ρ = -0.306, p = 0.12` per km²; `ρ = -0.755, p = 0.0` per 10k pop; May–Jun onset: `ρ = -0.536, p = 0.004` raw; `ρ = -0.292, p = 0.1397` per km²; `ρ = -0.572, p = 0.0018` per 10k pop) because downstream reaches accumulate large peri-urban catchments while portal reporting clusters in dense central headwater wards. Splitting out an un-tuned **local waterlogging risk index** (`n = 38` matched inside-Vrishabhavati wards, built strictly from area-normalised local drivers) removes that negative bias, **but still does not validate against BBMP portal complaints** (Jan–Jun 2025: `ρ = 0.004, p = 0.9814` raw; `ρ = -0.019, p = 0.9102` per km²; `ρ = -0.101, p = 0.5481` per 10k pop; May–Jun monsoon onset: `ρ = 0.022, p = 0.898` raw; `ρ = 0.065, p = 0.6983` per km²; `ρ = -0.09, p = 0.5902` per 10k pop; individual drivers `|ρ| <= 0.26, all p > 0.11`). Outer southern wards file heavy street-drain complaints where Raja Kaluve audit points and KML flood polygons are sparse.

### Roadmap (Out of Scope for Static Site)
- **Citizen flood/drainage report form:** Out of scope for this static site (requires an authenticated backend & database to store and moderate submissions); planned as a future API-backed phase.

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend UI & Maps** | Vanilla HTML5, CSS3, ES Modules (`web/index.html`, `web/css/app.css`, `web/js/`), [MapLibre GL JS](https://maplibre.org/) `4.7.1`, [Chart.js](https://www.chartjs.org/) `4.4.1`, OpenFreeMap Liberty basemap, Esri World Imagery |
| **Data Pipeline (Backend)** | Python 3 (`.venv`), `pandas`, `numpy`, `shapely`, `rasterio`, `pyproj`, `pyshp` (`shapefile`), `Pillow`, `scipy` (see [pipeline/requirements.txt](pipeline/requirements.txt)) |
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

### 3. Tests (Model, Plan Generator, AI Advisor, and E2E)
Requires `playwright` (with Chromium installed) and Node.js (`web/js/model.js`, `web/js/plan.js`, `web/js/advisor.js`, and `netlify/functions/advise.js` unit tests run cleanly via Node):

```powershell
.\.venv\Scripts\python.exe tests\model_test.py
.\.venv\Scripts\python.exe tests\plan_test.py
.\.venv\Scripts\python.exe tests\advisor_test.py
.\.venv\Scripts\python.exe tests\registry_test.py
.\.venv\Scripts\python.exe tests\health_test.py
.\.venv\Scripts\python.exe tests\capacity_test.py
.\.venv\Scripts\python.exe tests\e2e.py
```

---

## Drain Registry, Health Index, Capacity & Buffer (Stages 1–3)

Run:
1. `.\.venv\Scripts\python.exe pipeline\build_drain_registry.py` -> generates:
   - `web/data/drain_registry.geojson` — downhill DAG of primary & secondary drains (snapped within `drain_snap_tolerance_m` from `web/data/assumptions.json`), linked lake IDs, sub-basins, wards, explicit `"unknown - verify"` owners, `last_inspected: null`, and data confidence.
   - `web/data/settlements.geojson` — WorldCover class-50 built-up clusters (`>= settlement_min_area_ha`) with ward and nearby flood/bottleneck exposure counts.
   - `web/data/missing_roadside_drains.geojson` — optional OSM highway gaps (`> road_drain_gap_buffer_m` from mapped drains, tagged `"data gap, verify, not confirmed"` when `overpass-api.de` is reachable; skipped when offline).
   - `docs/data_dictionary.md` — schema & placeholder parameter dictionary.
2. `.\.venv\Scripts\python.exe pipeline\build_drain_health.py` -> generates Stage 2 layers in **Drain Registry**:
   - `web/data/rajakaluve_health.geojson` — equal-weight `0–1` health stress index per segment (`encroached_share`, `bottlenecks_per_km`, `built_up_share` in `health_buffer_width_m`).
   - `web/data/connectivity_audit.geojson` & `web/data/connectivity_audit.json` — orphan existing lakes, dead-end drains, and broken/cyclic links (counts + 5 clickable examples).
   - `web/data/buffer_pressure.geojson` — multi-width (`15..100 m`) built-up exposure per drain segment (`Buffer rules are under legal challenge and may change.`).
3. `.\.venv\Scripts\python.exe pipeline\build_drain_capacity.py` -> generates Stage 3 layer (`web/data/drain_capacity.geojson`):
   - Peak stormwater demand via Rational formula (`Q = 0.00278 × C × i × A` with sub-basin nearest-drain WorldCover catchment accumulation) vs trapezoidal Manning capacity (`n` from Form-1/typology lining, Copernicus DEM slope with floor, bottleneck siltation penalty, and editable `0–40%` sewage share), plus `±30%` variants (`robust` vs `possible` deficit) feeding mapped reach capacities inside `web/js/model.js`.

---

## AI advisor

JalaDrishti includes a grounded Google Gemini AI explainer (`netlify/functions/advise.js`, prompts in `netlify/functions/prompts.js`) for both **Authority mode** (`AI advice` button inside **What if it rains?**) and **Citizen mode** (**Report an issue** view).

- **How it works:** Deterministic rules in `web/js/advisor.js` precompute `work_type` (`maintenance`, `capacity_restoration`, `encroachment_removal`, `lake_rejuvenation`, `connectivity_repair`, `monitoring`), pack a `< 6 KB` context payload from the on-screen simulation / nearest map layers / `web/data/escalation_directory.json`, and call the server proxy. The proxy sends `x-goog-api-key` to the Gemini `generateContent` REST API with structured JSON `responseSchema`, `temperature: 0.2`, 20 KB body cap, 20 req/10 min per-IP rate limit, and 15 s timeout. When offline or unreachable, `web/js/advisor_fallback.js` renders `"Template advice (AI unavailable)"` using only local model values.
- **Set the key and model:** Copy `.env.example` to `.env` (never committed; `.env` is in `.gitignore`) and fill in your values:
  - `GEMINI_API_KEY=<your key from Google AI Studio>`
  - `GEMINI_MODEL=<a current Gemini Flash model from Google's docs>`
- **Run locally (PowerShell):**
  1. Terminal 1 — AI proxy on `http://localhost:8788`: `node proxy/server.js`
  2. Terminal 2 — static web server: `cd web; ..\.venv\Scripts\python.exe -m http.server 8000`
  3. Open `http://localhost:8000`.
- **Deploy on Netlify:** Set `GEMINI_API_KEY` and `GEMINI_MODEL` under **Site configuration -> Environment variables**. Netlify serves `web/` statically and routes `/.netlify/functions/advise` to `netlify/functions/advise.js`.
- **Limits:** The AI only explains the model numbers and survey data passed in (`"not in our data"` when absent) — it does **not** predict live flood depths, and every contact/channel in `web/data/escalation_directory.json` starts as `"UNVERIFIED - fill in"` (`last_verified: null`) until verified locally.

---

## Plan generator

Inside the **AQUA CASCADE** Simulator (`web/js/plan.js` backed by `web/js/model.js`), the **Plan Generator** turns the single-fix ranking into a budget-, crew-, and deadline-constrained schedule:

- **Inputs:** Rainfall depth (slider or live forecast), total budget (`Rs lakh`), monsoon deadline (`days`), working days per week, weather/access loss (`%`), crew counts per type (`desilting_crew`, `civil_crew`, `enforcement_team`, `lake_contractor`), optional priority weights for vulnerable/flood-prone layers, sub-basin balance toggle, and pin/exclude overrides across 333 candidates (`41` in-valley lost lakes from `lakes_lost.geojson`, `285` points from `bottlenecks.geojson`, `7` encroached reaches from `typology.geojson` in `web/data/interventions.json`).
- **Optimisation algorithm:** Applies pinned items first, then greedily adds the highest overflow-avoided-per-lakh intervention (or prerequisite bundle, e.g. encroachment removal before dependent structural work) that fits remaining budget, crew availability, lead times, and the deadline, re-running `runWaterBalance()` down the reach DAG at every step. Compares the result against two baselines (`"most bottlenecks first"` and average of `200` seeded random feasible plans, seed `42`), sweeps budget from `0` to `2×`, flags downstream overflow increases, names the binding constraint in plain language, and exports CSV (`rank,type,name,lat,lon,reach,cost,crew,start_day,end_day,overflow_avoided_ML`) and printable one-page plans.
- **Placeholder assumptions:** Every cost, crew-day duration, lead time, and reach channel capacity constant lives in editable `web/data/assumptions.json` (`placeholder: replace with BBMP schedule of rates or ward engineer input`) and is badged **`placeholder`** in the UI.
- **Limits:** Uncalibrated 1D SCS-CN + placeholder capacity water-balance screening model (not a 2D calibrated hydrodynamic flood model); costs and durations are illustrative placeholders until replaced by BBMP schedule of rates or ward engineer inputs.

---

## Rajakaluve & Drainage Network Suite (Stages 1–8)

1. **Unified Drain Registry (`pipeline/build_drain_registry.py` -> `Drain Registry` view):** 251 downhill primary/secondary drain segments snapped into an acyclic DAG (`owner_agency = "unknown - verify"`, `last_inspected = null`), 41 ESA WorldCover built-up settlement clusters (`web/data/settlements.geojson`), optional OSM roadside gap candidates, unified Explorer click tracing, and CSV/GeoJSON export.
2. **Health, Connectivity & Buffer Pressure (`pipeline/build_drain_health.py`):** Equal-weight `0–1` Rajakaluve Health Index (`encroached_share`, bottlenecks/km, WorldCover built-up buffer share), Connectivity Audit (`orphan_existing_lakes`, `dead_end_drains`, `broken_links`), and interactive Buffer Pressure slider (`50 m` placeholder; noting buffer rules are under legal challenge).
3. **Carrying Capacity (`pipeline/build_drain_capacity.py` + `web/js/model.js`):** Copernicus 30 m DEM slopes + Rational peak flow (`0.00278 × C × i × A`) vs. Manning carrying capacity across `±30%` `robust`/`possible` variants and a `0–40%` sewage-share slider, feeding mapped reach capacities in `model.js` (indicative until cross-sections are surveyed).
4. **Road-Drain Crossings & Verification Queue (`pipeline/build_obstructions.py`):** Intersects cached Overpass OSM roads (`data_raw/osm/osm_roads.json`) with drains (`crossing, structure unknown` when untagged), flags audited culvert proximity (`<= 30 m`), built-up centrelines, and capacity deficits, provides an offline `localStorage` verification queue (`Verified OK` / `Confirmed obstruction` -> optional model penalty) with JSON export/import, and lists **inlet adequacy** as an uncomputed checklist data gap.
5. **Maintenance View (`web/js/maintenance.js`):** Offline `localStorage` logbook (`desilting`, `waste removal`, `wall repair`, `vegetation`; JSON & CSV export/import), Jan–Jun 2025 ward blockages + water/drain/lake complaints, deterministic Top-20 inspection priority (`downstream criticality × condition × reports × days since inspection`, unknown = max `730 d`), pre/post-monsoon checklists, and printable ward inspection sheets.
6. **Retention & Recharge Sites (`pipeline/build_retention_candidates.py`):** Identifies 758 non-built open sites from lost lake beds, parks, and WorldCover grassland/bare/shrub polygons (`>= 0.25 ha`, `<= 5°` slope, `<= 500 m` from deficit/overflow drains), classifies ponds, recharge wells/trenches, and bioswales, applies mandatory clean-stormwater/water-quality/hydrogeological safety flags, and integrates as intervention types in `web/js/plan.js`.
7. **Pipe vs. Corridor & Drain-Level Plan (`web/js/model.js` + `web/js/plan.js`):** Toggle between lined `Pipe` (`n = 0.015`) and vegetated `Corridor` (`n = 0.035`), comparing total overflow, downstream peak (`m³/s`), and arrival time (`h`) with strict mass conservation; adds drain-level planner actions and attributes avoided overflow share (`Lakes %` vs. `Drains %` vs. `Retention sites %`).
8. **Governance, Accountability & Stormwater as a Resource (`web/js/governance.js` -> `Governance` view):** Per-sub-basin accountability scorecard (explicitly displaying `unknown` owners and missing 12-month inspections), Stormwater-as-a-Resource detention/recharge dashboard, printable Stormwater Governance Brief built strictly from computed numbers with six linked recommendations, and optional grounded AI summary via `advisor.js`.

---

## Repository Structure

```text
JalaDhrishti/
├── Vrishabhavati-main/      # Raw KML/KMZ, GeoJSON, GeoTIFF, CSV datasets + mod_extra/
├── data_raw/                # Reference HydroSHEDS shapefiles, WorldPop raster & OSM cache
├── pipeline/
│   ├── common.py                 # Vrishabhavati bounds, IDs, and JSON/GeoJSON helpers
│   ├── build_vrishabhavati.py    # Base builder for core web/data/ datasets & assumptions.json
│   ├── build_drain_registry.py   # Stage 1 drain DAG, settlements & data dictionary builder
│   ├── build_drain_health.py     # Stage 2 health index, connectivity & buffer pressure builder
│   ├── build_drain_capacity.py   # Stage 3 Rational demand vs Manning capacity builder
│   ├── build_obstructions.py     # Stage 4 road-drain crossings & covered centreline candidates
│   ├── build_retention_candidates.py # Stage 6 retention & recharge site scorer
│   ├── requirements.txt          # Python dependencies
│   └── run_all.sh                # Shell wrapper for build_vrishabhavati.py
├── web/
│   ├── index.html           # App shell and navigation views
│   ├── css/app.css          # Styling (including @media print one-page plan & briefs)
│   ├── js/                  # main.js, model.js, plan.js, maintenance.js, governance.js, advisor.js, panels.js, layers.js, story.js
│   ├── img/                 # App logos and icons
│   └── data/                # Generated GeoJSONs, interventions.json, assumptions.json, JSONs, PNGs
├── tests/
│   ├── governance_test.py   # Stage 8 scorecard, resource metrics & governance brief tests
│   ├── corridor_plan_test.py # Stage 7 mass balance, roughness travel time & drain interventions tests
│   ├── retention_test.py    # Stage 6 retention/recharge candidate schema, formulas & plan integration tests
│   ├── maintenance_test.py  # Stage 5 inspection priority determinism & maintenance logbook tests
│   ├── obstruction_test.py  # Stage 4 crossing schema, gaps & confirmed-obstruction penalty tests
│   ├── model_test.py        # Unit tests for web/js/model.js water-balance physics
│   ├── plan_test.py         # Unit tests for web/js/plan.js optimiser & scheduler
│   └── e2e.py               # Headless Chromium smoke test
└── README.md
```

---

Bengaluru's lost lakes could have held about 2.24 billion litres. Here's where to restore them first.
