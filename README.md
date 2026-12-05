<p align="center"><img src="web/img/logo.png" alt="JalaDrishti" width="360"></p>

# JalaDrishti: Ghataprabha sub-basin explorer

JalaDrishti is an interactive map and guided story of the **Ghataprabha sub-basin** (Krishna basin, Karnataka; KWRIS BasinID 7, SubbasinID 225). It brings together hydrological boundaries, terrain, rainfall, rivers, reservoirs, groundwater and water use, and explains how water moves through the basin, from monsoon rain on the Western Ghats to the people and farms that use it.

Every number and layer carries a **provenance badge**: *Observed*, *Derived*, *Estimated*, *Modelled* or *Reference*. This keeps measured data from being mistaken for an estimate, a distinction the project treats as essential.

**Contents**

1. [Quick start](#1-quick-start)
2. [What the dashboard answers](#2-what-the-dashboard-answers)
3. [Features](#3-features)
4. [Data sources](#4-data-sources)
5. [Methodology](#5-methodology)
6. [How the system is built](#6-how-the-system-is-built)
7. [Units and terms](#7-units-and-terms)
8. [Rebuilding the data and adapting to another sub-basin](#8-rebuilding-the-data-and-adapting-to-another-sub-basin)
9. [Limitations and next steps](#9-limitations-and-next-steps)

---

## 1. Quick start

```bash
cd web && python3 -m http.server 8000
# open http://localhost:8000
```

`web/` is a static site with no build step and no server code. All data is pre-built in `web/data/` (about 7 MB). A first visit downloads about 2.4 MB including map tiles; hidden layers load only when switched on. MapLibre GL JS and Chart.js load from public CDNs. The base map is OpenFreeMap, which needs no API key, and the satellite view uses Esri World Imagery.

> **Repository status:** `web/` holds the full front end (`index.html`, `css/`, `js/`). It runs without a build step and shows layers only when their file exists in `web/data/`. The repo ships one generated data file, `web/data/rain_summary.json` (built offline by `pipeline/09_rain_summary.py` from the KWRIS workbook), which powers the rainfall chapter and Data Review. The map layers, rasters, `story.json` and `validation.json` still have to be generated with `pipeline/run_all.sh` on a machine with internet access. The three interactive features that depend on that data are now written: the **Water Journey droplet animation** (ch. 4), the **groundwater time-lapse** (ch. 5) and **Explorer upstream/downstream tracing**. Each shows a "not built yet" notice until its data file exists. See *Testing status* below.

For a public link, host `web/` on a static host such as GitHub Pages, Netlify or Cloudflare Pages. These compress files and cache them close to visitors. `python3 -m http.server` does neither, so it is slow when shared through a tunnel.

---

## 2. What the dashboard answers

| Question | Where to look |
| --- | --- |
| How much rain falls, where, and how does it vary from year to year? | Water Journey ch. 1; *Rainfall* panel in Explorer |
| How does the terrain route the water, and where are the divides? | Water Journey ch. 2; elevation, slope and flow-accumulation layers |
| What drains into a given point on a river, and where does that water go? | Click any river reach in Explorer (upstream/downstream trace) |
| How full is Hidkal reservoir, and how much goes to canals versus the river? | Water Journey ch. 4 and 6; click the reservoir |
| How much water actually flows in the river? | Discharge gauges (Lolsur, Hudli, Chikkalgud) |
| Is the water table rising or falling? | Water Journey ch. 5; groundwater wells |
| Who uses the water: people, farms, industry? | Water Journey ch. 6; population, land cover and industry layers |
| Which rain gauges need checking first? | *Data Review* view |
| Which farms are meant to get canal water? | *Irrigation command areas* layer; Water Journey ch. 6 (Agriculture) |
| How far can the data be trusted? | *Sources* view: every cross-check and its result (§5.0) |

---

## 3. Features

### 3.1 Layout

- **Top bar:** the logo, plus navigation between four views: **Water Journey** (default), **Explorer**, **Data Review** and **Sources**.
- **Map card** (left):
  - **Layers button** (top left): opens the layer panel with the base map (satellite or map), 3D terrain, and every layer grouped into five themes, each with an opacity slider and a provenance badge.
  - **Search box** (top right): finds gauges, reservoirs, wells, rivers, towns, villages and sub-basins. Arrow keys and Enter work.
  - **Screenshot** (camera icon): saves the current map as a PNG.
  - **Whole basin:** returns to the full-basin view.
  - **Zoom and compass** controls.
  - **Fullscreen** (bottom left).
  - Everything outside the basin is dimmed so the study area stands out.
- **Side panel** (right): its content depends on the current view. Water Journey shows one chapter at a time under a step tracker; Explorer, Data Review and Sources use collapsible sections with amber headers.

### 3.2 Water Journey: a guided, animated story

The six chapters follow the conceptual water-flow model: **rain → terrain → where rain goes → rivers and reservoirs → groundwater → uses**. Each chapter, or tab within a chapter, sets up a **map scene** (which layers are on, the camera position and tilt, and labelled callouts on the map), then starts its own animation. Moving to another chapter stops everything from the previous one.

Navigation: the step tracker at the top, the *Next* / *Previous* links, or the ← → keys.

#### Chapter 1 — Rain falls: *Average year* / *Year by year*

- **On the map:** CHIRPS rainfall grid and the 30 KWRIS gauges; callouts for the wettest and driest cells
- **Interaction and animation:** *Year by year* plays 1991–2025, recolouring the grid and gauges and highlighting the year on a bar chart; you can switch to anomaly (vs normal)
- **Key figures:** 1,067 mm/yr basin average; about 327 TMC (9,260 MCM) of rain per year; the wettest cell gets about 8× the driest

#### Chapter 2 — How does water flow? *Sub-basins* / *Watersheds*

- **On the map:** 3D terrain (elevation plus hillshade), sub-basins or watersheds, rivers
- **Interaction and animation:** Camera flies in and slowly orbits (stops when you touch the map); callouts for the highest point, watershed divide and lowest point; water flows along the rivers
- **Key figures:** Elevation 1,042 m to 511 m; 9 sub-basins (click one to highlight it); 61 watersheds

#### Chapter 3 — Where does the rain go? *Surface runoff* / *Infiltration* / *Evapotranspiration*

- **On the map:** Flow accumulation and rivers; land cover and wells; land cover and water bodies
- **Interaction and animation:** Animated diagram: rain splits into the three paths, with the active one highlighted
- **Key figures:** 2,382 km of channels in 843 reaches; drainage density 0.27 km/km²; tree cover, built-up area, cropland and open water. **Marked conceptual**: the split itself is not measured

#### Chapter 4 — From the Ghats to the sea

- **On the map:** The river path, reservoirs, discharge gauges
- **Interaction and animation:** Play button: a droplet travels 276 km from the headwaters, through Hidkal, Gokak/Lolsur and Mudhol, to the Krishna, with the camera following. It pauses at each stop, where the info card updates; at Hidkal a gauge fills to the latest % full. An elevation profile marker moves with the droplet. A final leg draws the Krishna's 854 km to the Bay of Bengal
- **Key figures:** Drop of 295 m; Hidkal % full and this water year's inflow, canal and river releases; Lolsur measured mean flow

#### Chapter 5 — Water underground

- **On the map:** Wells coloured by pre-monsoon depth to water
- **Interaction and animation:** Time-lapse 2000–2025 with a play button and slider; a median-depth chart tracks the year
- **Key figures:** Wells with a rising or falling water table over the last 10 years; fastest-falling wells (click for details)

#### Chapter 6 — Who uses the water? *Households* / *Agriculture* / *Industries* / *The big picture*

- **On the map:** Population density and towns; cropland, irrigation command areas, canals and reservoirs; industry and rivers
- **Interaction and animation:** Numbers count up; town callouts; canal release chart; bars grow to compare the scale of each flow
- **Key figures:** 35 lakh people; household need (illustrative, see §5.9); 57% cropland; Ghataprabha project command area (India-WRIS); Hidkal canal releases in complete water years; 77 mapped industrial sites. *Big picture*: rain on the basin, Hidkal inflow, canal and river releases, household need

The time-lapses and the river journey have play/pause controls, and the 3D orbit can be toggled. All animations switch off when the operating system's **reduce motion** setting is on.

### 3.3 Explorer: free exploration

- **Select by:** sub-basin or watershed. Click an area for its statistics: area, CHIRPS rainfall normal and annual series, rain volume, elevation range, mean slope, cropland, population, land-cover breakdown, and the monitoring stations inside.
- **Include everything upstream:** extends the selection to the whole contributing area, using the basin topology.
- **Click a river reach:**
  - The upstream network is drawn outward from the click (amber), followed by the path down to the Krishna (red).
  - The panel shows the exact upstream area, the modelled long-term mean flow, and statistics for the upstream area. Each watershed is weighted by how much of it actually drains to that reach (§5.2).
- **Click a station** for its detail panel:

| Station | Detail panel |
| --- | --- |
| Rain gauge (30) | Gauge normal, completeness, wettest day, review priority; annual totals against its CHIRPS cell; monthly normal; daily record for any year with flagged days in red; quality-flag table (click a row to jump to that year); neighbours used |
| Reservoir (Hidkal, Markandeya) | % full and gross storage; storage through the water year against previous years; inflow, canal withdrawal and river release per water year (TMC), with incomplete years faded and the days reported in each tooltip |
| Discharge gauge (Lolsur, Hudli, Chikkalgud) | Observed mean against the modelled mean at the same reach; mean flow per year; daily hydrograph; warnings if readings look capped or the location is approximate (Hudli) |
| Groundwater well (106) | Latest depth, pre-monsoon depth, 10-year trend; full depth history |

- **Rainfall** section: year slider plus *Single year* / *1991–2020 normal* / *Anomaly*. Recolours both the CHIRPS grid and the gauges on a shared scale.
- **Legend** section: a legend for each visible layer.

### 3.4 Data Review

The 30 KWRIS rain gauges, ranked by review priority (§5.5), with completeness, record period and flag counts by rule. A toggle colours the gauges on the map by priority. Clicking a gauge opens its detail panel.

### 3.5 Sources

Explains the provenance badges and why no water balance is attempted. Lists every data source, grouped as Karnataka observations, official Government of India reference data, global geospatial data and the method reference. Shows the results of every cross-check (read from `validation.json`), the KWRIS API status and the known limits.

### 3.6 Layers

| Theme | Layer | Source | Badge | Shown by default |
| --- | --- | --- | --- | --- |
| Hydrological boundaries | Basin outline | HydroBASINS L7 | Reference | yes |
|  | Official outline | India-WRIS watersheds C04KRU41–55 | Reference | |
|  | Neighbouring Krishna catchments | HydroBASINS L7 | Reference | |
|  | Sub-basins (9) | HydroBASINS L8 | Reference | yes |
|  | Watersheds (61) | HydroBASINS L10 | Reference | |
| Terrain and rainfall | Hillshade, elevation | Copernicus DEM | Derived / Observed | |
|  | Slope, flow accumulation | from the DEM | Derived | |
|  | Gridded rainfall | CHIRPS v3 | Estimated | |
|  | Rain gauges (30) | KWRIS + NWDP | Observed | yes |
| Water resources | River network (click to trace) | HydroRIVERS | Derived | yes |
|  | Krishna and neighbouring rivers | HydroRIVERS | Derived | yes |
|  | Lakes, tanks and reservoirs (≥ 2 ha) | OSM | Reference | yes |
|  | Reservoir storage | NWDP | Observed | yes |
|  | Discharge gauges (3) | NWDP | Observed | yes |
|  | Groundwater wells (106) | NWDP | Observed | |
|  | Dams and weirs; canals | OSM | Reference | canals |
|  | Canal flows; extraction points | — | Not yet available | |
| Land use and demand | Land cover 2021 | ESA WorldCover | Derived | |
|  | Population density 2020 | WorldPop | Modelled | |
|  | Towns and villages | OSM | Reference | yes |
|  | Industrial sites | OSM | Reference | |
|  | Irrigation command areas | India-WRIS (designed commands) | Reference | |
|  | Area actually irrigated each year | — | Not yet available | |
| Administrative | Districts; taluks | geoBoundaries | Reference | |
|  | Village boundaries | — | Not yet available | |

---

## 4. Data sources

| Dataset | Provider | Resolution / version | Period | How it is accessed | Used for |
| --- | --- | --- | --- | --- | --- |
| HydroBASINS | WWF / HydroSHEDS | v1c, levels 7, 8, 10 | — | Download (`download.sh`) | Basin, sub-basins, watersheds, topology |
| HydroRIVERS | WWF / HydroSHEDS | v1.0 | — | Download | River network, upstream area, modelled mean discharge, route to the sea |
| Copernicus DEM GLO-30 | ESA / AWS Open Data | 30 m digital *surface* model (includes trees and buildings), processed at 3″ (~90 m) | — | Remote windowed reads (COG) | Elevation, slope, hillshade, flow accumulation, profiles |
| CHIRPS v3.0 annual | UCSB Climate Hazards Center | 0.05° (~5.5 km) | 1991–2025 | Remote windowed reads | Gridded rainfall, normals, anomalies, area averages |
| ESA WorldCover | ESA | 2021 v200, 10 m, read at 3″ | 2021 | Remote windowed reads (COG) | Land cover and its share per area |
| WorldPop | University of Southampton | 2020, unconstrained, UN-adjusted, 1 km aggregated (`ind_ppp_2020_1km_Aggregated_UNadj`) | 2020 | Download (18 MB) | Population per area and density |
| KWRIS daily rainfall | Karnataka Water Resources Dept | 30 gauges, daily | 1991–2025 | Provided workbook `Inputs/GHATAPRABHA RF KWRIS 1991-2025.xlsx` | Gauge rainfall and quality checks |
| NWDP *Rainfall Manual Daily Karnataka* | National Water Data Portal | station metadata | — | CKAN datastore API | Official gauge coordinates (all 30 workbook codes found) |
| NWDP *Reservoir Data (Manual - Daily) Karnataka* | NWDP | daily; resource covers 1990–2026 | our subset: Hidkal 2006–2026, Markandeya 2026 | CKAN API | Storage, inflow, outflow to river, canal withdrawal |
| NWDP *Discharge Gauge Daily Karnataka* | NWDP | daily | our 3 gauges: 1972–2024 | CKAN API | Observed river flow |
| NWDP *Ground Water Level Manual Daily Karnataka* (its downloadable resources are monthly) | NWDP | monthly | our 106 wells: 1973–2026 | CKAN API | Depth to water, trends, time-lapse |
| OpenStreetMap | OSM contributors | — | current | Overpass API | Water bodies, canals, dams, industry, settlements, river names |
| geoBoundaries gbOpen | William & Mary geoLab | ADM2, ADM3 | — | Download | Districts and taluks |
| India-WRIS watershed atlas (WSHED) | CWC / NRSC via India-WRIS | watersheds of ~350–800 km² | — | ArcGIS REST | Official-source basin outline (§5.0) |
| India-WRIS water resource projects (WRPCOMMAND) | India-WRIS | polygons | — | ArcGIS REST | Irrigation command areas |
| National Register of Large Dams | CWC via India-WRIS | dam records | — | ArcGIS REST | Reservoir locations and capacities |
| WIMS station registry | India-WRIS | station points | — | ArcGIS REST | Checking station codes and locations |
| CWC weekly reservoir bulletin | Central Water Commission | weekly PDF | Apr–May 2025 sample | Download | Checking Hidkal level and storage |

The station counts and periods above describe the subset this project uses, not each portal dataset as a whole. NWDP publishes Karnataka Water Resources Department data; see §5.0 for what we cross-checked against the KWRIS workbook.

The provided validation guide (`Inputs/Rainfall_Data_Validation_Guide.docx`, condensed from the NHP 2019 *Manual on Rainfall Data Validation*) defines the rainfall rule codes. §5.5 marks which thresholds come from the guide and which are project choices.

**Mapping services** (display only; not data sources):

| Service | Used for | Attribution / terms |
| --- | --- | --- |
| OpenFreeMap (positron style, OpenMapTiles schema) | Street base map | © OpenStreetMap contributors (ODbL), © OpenMapTiles; shown in the map attribution |
| Esri World Imagery | Satellite base map | Imagery © Esri, Maxar, Earthstar Geographics; check Esri's terms of use before a public or commercial launch |
| AWS Terrain Tiles (Mapzen terrarium) | 3D terrain | Attribution required per the tile set's licence; shown in the map attribution |

**References for published figures** used only as check values (§5.0):

- Ghataprabha sub-basin (K3) area, 8,829 km²: [SWAT runoff study](https://swat.tamu.edu/media/115944/2-nagraj-patil-runoff-prediction-e3-session.pdf); [IISc, rivers of the Western Ghats](https://wgbis.ces.iisc.ac.in/biodiversity/sahyadri/wgbis_info/rivers.htm)
- Hidkal catchment, 1,412 km²: [Dam break analysis using HEC-RAS: a case study of Hidkal dam](https://www.sciencedirect.com/science/article/pii/S2667010021003759)
- KWRIS API documentation: [water.karnataka.gov.in/Web_Api.aspx](https://water.karnataka.gov.in/Web_Api.aspx)

---

## 5. Methodology

### 5.0 Checks against reference data

Every check below is rerun by `pipeline/08_official.py`, which writes `web/data/validation.json`; the in-app **Sources** view shows the latest results.

| Check | Reference | Result |
| --- | --- | --- |
| Basin outline | India-WRIS watershed atlas (WSHED): the 15 watersheds C04KRU41–C04KRU55, a clean split (each ≥ 98% inside, all others ≤ 1%) | **98.7% overlap**; median boundary offset 164 m, 95% within ~630 m. The official outline is a map layer ("Official outline"). |
| Basin area | Published Ghataprabha sub-basin (K3) area, 8,829 km² (SWAT study; IISc) | Derived 8,661 km² per HydroBASINS (8,631 km² measured on the simplified outline); India-WRIS 8,687 km². |
| Rain gauges inside the basin | Both outlines | 30 of 30 inside each. |
| Reservoir capacity and location | National Register of Large Dams (via India-WRIS) | Hidkal (NRLD KA06HH0107): 51.01 TMC against NWDP's 51.0. Markandeya (KA06HH0233): 3.70 against 3.696. Both reservoirs are placed at the NRLD dam coordinates. |
| Hidkal water level and storage | CWC weekly reservoir bulletins (24 Apr, 1 May, 8 May 2025) | Water level identical on 3 of 3 dates. Live storage matches on 8 May; on the other two dates CWC is ~0.06 BCM higher while its own level barely changes, an inconsistency on CWC's side. |
| Area draining to Hidkal | Peer-reviewed dam-break study, 1,412 km² | 1,374 km² derived (HydroRIVERS at the NRLD dam point), 2.7% lower. No CWC, NRLD or India-WRIS catchment figure exists to compare with. |
| KWRIS rainfall | NWDP *Rainfall Manual Daily Karnataka* | 12,696 of 12,696 sampled daily values identical (5 gauges; 1992–94, 2019–20, 2023–25). |
| Station codes and locations | India-WRIS WIMS station registry | Rain 30/30 found, ≤ 220 m apart. Discharge 3/3 found: WIMS coordinates are rounded to whole minutes, while NWDP's sit on the river (Lolsur 0.2 km, Chikkalgud 0.04 km); Hudli is ~1.5 km from any mapped river and is marked approximate. Groundwater: only 11/106 codes are in WIMS. |
| Taluk layer | NWDP gauge metadata | 12 of 12 taluks present (including the newer Mudalgi, Kagwad, Nippani). |
| Reservoir, discharge and groundwater **values** against KWRIS | KWRIS API | **Not possible yet**: the documented login returns no token for the supplied accounts (§8). |

### 5.1 Study area and hydrological framework

- **Finding the outlet.** In HydroRIVERS, the script starts at the main river near Gokak and follows `NEXT_DOWN` downstream. It stops where the next reach's upstream area jumps sharply, by more than 1.8× plus 500 km², which marks the confluence with the Krishna. That gives the mouth reach **41285550** (75.81°E, 16.34°N), with an upstream area of **8,661 km²**.
- **Basin:** HydroBASINS level 7 unit **4071097210**, Pfafstetter code **4536660**. It matches the HydroRIVERS upstream area exactly.
- **Sub-basins:** the 9 level-8 units whose Pfafstetter code starts with 4536660. In Pfafstetter coding, even digits (2, 4, 6, 8) are the four largest tributary basins, odd digits are interbasins along the main stem, and 9 is the headwater. HydroSHEDS treats the Hiranyakeshi as the headwater (unit 9) because its upstream area is larger.
- **Naming sub-basins:** HydroBASINS units have no names. Each sub-basin is named after the OSM river with the most reach length inside it; interbasins use the nearest town; unit 1 is "Lower Ghataprabha".
- **Watersheds:** the 61 level-10 units inside the basin. Their `NEXT_DOWN` links form the tree used for "include everything upstream".

### 5.2 River network and upstream/downstream tracing

- **Network:** the 843 HydroRIVERS reaches that drain to the mouth reach. Each keeps its downstream link, Strahler order, upstream area (`UPLAND_SKM`), local catchment area (`CATCH_SKM`), length, distance to the mouth and modelled long-term mean discharge (`DIS_AV_CMS`). HydroRIVERS lines run downstream, which the flowing-water animation relies on.
- **Each reach is assigned to a watershed** by its midpoint.
- **River names** come from the nearest named OSM river within about 600 m at three points along the reach, with at least 2 of 3 agreeing. An unnamed reach between two reaches of the same name inherits that name.
- **Upstream** of a reach is every reach whose downstream path passes through it. **Downstream** is the chain of `NEXT_DOWN` links to the mouth.
- **Statistics for a reach's upstream area.** Watersheds don't line up with an arbitrary point on a river, so each watershed *w* gets a weight:

  > weight(*w*) = Σ local catchment of upstream reaches in *w* ÷ Σ local catchment of all reaches in *w*, capped at 1

  Area-based statistics are then summed using the area of *w* × its weight. In the test reach near Gokak, the weighted area was 2,689 km² against the exact HydroRIVERS figure of 2,683 km². Stations count as "inside" when their watershed's weight is above 5%.

- **Aggregation for any area:** areas and population are summed. Rainfall, mean elevation, slope and land-cover shares are area-weighted means. The elevation range is the minimum and maximum over the units.

### 5.3 Terrain

- **DEM:** Copernicus GLO-30 tiles N15–N16 × E073–E076, read remotely and averaged onto a 3-arc-second (~90 m) grid over the study area. This is the raster behind every published terrain, slope, flow-accumulation and profile output; SRTM, considered in early planning, is not used. GLO-30 is a *surface* model, so forest canopy and buildings raise the surface slightly, and the 90 m processing smooths small channels.
- **Slope:** gradient of the DEM in metres, with the east–west cell size corrected for latitude (cos φ).
- **Hillshade:** sun from the north-west at 45°, heights exaggerated 2×. It is drawn relative to flat ground (shadows dark, sunlit slopes light) and fades out within 12 km of the basin edge.
- **Flow accumulation:** using `pysheds`, the DEM's pits and depressions are filled and flat areas resolved. Then a D8 flow direction is computed (each cell drains to its steepest neighbour) and accumulated. The map shows cells draining at least 2 km², on a log colour scale.
- **Per-watershed statistics:** mean, minimum and maximum elevation and mean slope over grid cells inside each watershed.

### 5.4 Gridded rainfall (CHIRPS)

- **Data:** annual CHIRPS v3 totals, 1991–2025, cut to the study area at native 0.05° (no resampling). Each grid cell keeps its value for every year.
- **Normal:** the 1991–2020 mean. **Anomaly:** (year − normal) ÷ normal × 100%.
- **Area averages:** every ~90 m grid cell inside a watershed is mapped to its CHIRPS cell and weighted by its true area (cos φ). This handles watersheds that only partly cover a CHIRPS cell. The result is a normal and a 35-year series per watershed, aggregated as in §5.2.
- **Rain falling on an area:** normal (mm) × area (km²) ÷ 1000 = MCM per year; ÷ 28.317 = TMC per year. This is precipitation, not runoff.

### 5.5 Rain gauges and data quality

- **Gauges:** the 30 KWRIS gauges in the provided workbook, located with official coordinates from NWDP station metadata.
- **Daily series:** placed on a full 1991-01-01 to 2025-12-31 calendar. A missing day stays *missing*; zero means no rain. Original values are never changed.
- **Quality rules.** Rule codes come from the validation guide; a flag means "look again". The last column separates thresholds taken from the guide from choices made for this project.

| Rule | What is checked | Parameters used | Source of the threshold |
| --- | --- | --- | --- |
| P1 | Repeated dates | counted per gauge | Guide |
| P2 | Negative values | < 0 mm | Guide |
| P3 | Above a daily ceiling | > 300 mm/day | **Project placeholder**; the guide asks for station-specific ceilings from the IMD PMP atlas or the station's record |
| P4 | Above a monthly warning level | > mean + 1.96 SD of that calendar month's daily values (dry days included) and ≥ 50 mm | Guide (mean + 1.96 SD); the ≥ 50 mm floor is a **project choice** |
| S1 | Choosing neighbours | gauges within 25 km, at most 2 per quadrant (NE, SE, SW, NW), up to 8 | Guide (25 km is its example radius) |
| S2 | Neighbour estimate | estimate = inverse-distance-squared mean of neighbours reporting that day (needs at least 2); flag if \|observed − estimate\| > 50 mm, marked + or − | Guide (1/d² weighting; 50 mm within its 40–50 mm examples). The guide's 2 × SD alternative is not implemented; "at least 2 neighbours" is a **project choice** |
| S5 | Missed entries | at least 7 consecutive zero days in June–September while the neighbour estimate averages more than 5 mm/day | Guide describes the pattern; 7 days, 5 mm/day and the June–September window are **project choices** |
| S7 | Unusual annual totals | outside mean − 1.645 SD … mean + 1.96 SD of the gauge's complete years; cleared if neighbours were also unusual that year (mean z-score beyond ±1) | Guide (warning band and neighbour clearance); the ±1 z-score cut-off is a **project choice** |
| A3 | Completeness | a month or year is used only if at least 95% of its days are reported | Guide asks for a rule; 95% is a **project choice** |

- **Completeness** is judged within each gauge's own operating period, so a gauge opened in 2019 isn't penalised for earlier years. A record that ends more than 90 days before 2025-12-31 is reported as *stopped*.
- **Gauge normal:** the mean of complete years in 1991–2020, if there are at least 10 of them. Otherwise the panel shows the mean of all complete years. **Monthly normal:** the mean monthly total over complete months, 1991–2020.
- **Review priority score.** Section 6 of the guide suggests ranking gauges by missing data, flags, severity and recency but sets no formula. The formula and weights below are **project choices**:

  > score = 2 × missing % + severity ÷ 10 + (flags since 2019) ÷ 5 + 2 × repeated dates + 15 if the record stopped
  >
  > severity = 3·P3 + 3·P2 + 2·(S5 + S7) + S2 + 0.5·P4

- **Gauge against CHIRPS:** each gauge's annual totals are drawn alongside its CHIRPS cell. A persistent gap hints at siting or calibration issues, the purpose of the guide's double-mass check (S8).

### 5.6 Reservoirs

- **Data:** daily NWDP reports for Hidkal (2006–2026) and Markandeya (2026 only).
- **Locations:** the dam coordinates from the National Register of Large Dams (Hidkal KA06HH0107, Markandeya KA06HH0233).
- **% full:** as reported. Where it is blank, it is filled as gross storage ÷ design gross capacity.
- **Water years** run June to May.
- **Flows to volumes:** reported daily flows in cusecs are summed as cusec-days and converted with 1 cusec-day = 86,400 ft³ and 1 TMC = 10⁹ ft³. **Missing days stay missing**: they are not treated as zero flow and not gap-filled. Each water-year total records how many days were reported, and a total from an incomplete year is shown faded and labelled as too low. Evaporation and seepage are not reported.
- **Averages** (inflow, canal withdrawal, river release) use only *complete* water years: at least 95% of days reported for all three flows, and the year finished. Hidkal has 7 such years (2009–10, 2010–11, 2020–21 and 2022–23 to 2025–26). Their averages are about **83 TMC in, 60.5 TMC to canals and 20.6 TMC to the river** per year. These are *Derived* values (sums of observed readings), labelled as such in the dashboard. A gappy year's total is never used as if it were complete.

### 5.7 River discharge

- **Data:** daily NWDP readings at Lolsur (Ghataprabha, 1972–2024), Hudli (Markandeya, 1978–2024) and Chikkalgud (Hiranyakeshi, 1995–2023), in m³/s as reported.
- **Mean flow** is the mean of the available readings. Annual bars are drawn solid only for years with at least 300 readings.
- **Observed against modelled:** each gauge is compared with the HydroRIVERS modelled mean at the nearest reach of order 3 or more, within about 2 km. The two differ for real reasons: dams, diversions, partial records, and the global model's lack of withdrawals.
- **Capped readings:** a gauge is flagged when its maximum value repeats more than 3 times (Chikkalgud reaches exactly 1,000 m³/s seven times), which suggests a rating-curve cap.

### 5.8 Groundwater

- **Data:** 106 NWDP monitoring wells (91 inside the HydroBASINS outline), reporting depth to water in metres below ground.
- **10-year trend:** a straight-line fit of depth against time over the 10 years before the latest reading, needing at least 24 readings. Positive means the water table is getting deeper. Wells count as *rising* below −0.05 m/yr and *falling* above +0.05 m/yr.
- **Pre-monsoon value:** the May reading of the latest year, or of the year before.
- **Time-lapse (ch. 5):** for each well and year, the mean of April–June readings, for 2000–2025, using the 38 wells with at least 3 such years. The basin median is shown only for years with at least 10 wells reporting.

### 5.9 Land cover, population and water use

- **Land cover:** WorldCover 2021 tiles N15E072 and N15E075 resampled to the 3″ grid by majority class, then summarised as an area-weighted share per watershed.
- **Population:** WorldPop 2020, summed at its native 1 km over cells whose centre lies in each watershed. The density map shows cells with at least 25 people/km² on a log scale.
- **Household need (illustrative):** population × **100 litres per person per day** × 365. This is an assumption, not measured supply, and is labelled *Modelled*. For about 35 lakh people it comes to roughly 128 MCM (4.5 TMC) per year.
- **Agriculture:** WorldCover cropland area, Hidkal canal releases from §5.6, and India-WRIS irrigation command areas (§5.10). Command areas are *designed* commands; which fields are actually irrigated in a given season is not yet mapped.
- **Industry:** OSM industrial land use and works inside the basin. The distance to the nearest river of order 3 or more is a geodesic distance. These are mapped locations only, not withdrawals.

### 5.10 Context layers

- **OSM** (Overpass query over the study-area box):
  - **Water bodies:** `natural=water` / `landuse=reservoir` polygons of at least 2 ha within about 3 km of the basin, with multipolygon relations assembled.
  - **Canals:** `waterway=canal`.
  - **Dams and weirs:** `waterway=dam|weir`, `man_made=dam`.
  - **Settlements:** `place=city|town|village`.
- **Admin boundaries:** geoBoundaries ADM2 (districts) and ADM3 (taluks), clipped to the study area.
- **Official outline (India-WRIS):** watersheds from the India-WRIS watershed atlas are kept if at least half of each lies inside the derived outline (in practice the split is clean: ≥ 98% or ≤ 1%), then merged. This gives the 15 watersheds C04KRU41–C04KRU55.
- **Irrigation command areas (India-WRIS):** water resource project command polygons that have at least 5% of their area inside the basin, with name, project type (major, medium, lift), status and area. The Ghataprabha project commands about 4,578 km²; Markandeya about 182 km².

### 5.11 Water Journey calculations

- **Highest and lowest points:** the highest and lowest DEM cells inside the basin (1,042 m near Umgaon; 511 m at the confluence).
- **Watershed divide callout:** the highest vertex on the basin outline (1,003 m).
- **River path for the journey:** starts at the reach farthest from the mouth inside the Upper Ghataprabha sub-basin (Pfafstetter 45366608) and follows `NEXT_DOWN` to the mouth: 276 km.
- **Elevation profile:**
  - **Sampling:** each point on the path takes the lowest value in a 3×3 DEM window, so the sample sits in the channel rather than on a bank.
  - **Smoothing:** a running minimum is applied, because water only flows downhill.
  - **Result:** a drop of 295 m.
- **Journey stops:**
  - **Placement:** each stop is snapped to the nearest point on the path, using the Hidkal dam, the Lolsur gauge and Mudhol town as references.
  - **Filter:** stops more than 6 km from the path are dropped.
- **Route to the sea:** HydroRIVERS `NEXT_DOWN` from the Ghataprabha mouth along reaches with at least 8,000 km² upstream, until the Krishna reaches the ocean: 854 km.

### 5.12 Provenance badges

A badge describes the specific value shown, not the provider. NWDP reservoir readings are *Observed*, but a water-year total or average built from them is *Derived*. Copernicus elevation is a processed satellite measurement (*Observed*), while slope and flow accumulation calculated from it are *Derived*.

| Badge | Meaning | Examples |
| --- | --- | --- |
| Observed | Measured by a gauge, well, reservoir report or satellite sensor | Gauge rainfall, reservoir storage, discharge, well levels, DEM elevation |
| Derived | Calculated from observed data with a stated method | Slope, flow accumulation, land-cover shares, rain volume, trends |
| Estimated | Gridded blend of satellite and station data; shows patterns, not point values | CHIRPS rainfall |
| Modelled | Produced by a model with assumptions | WorldPop, HydroSHEDS mean discharge, household need |
| Reference | Mapped boundaries and features | HydroBASINS, OSM, geoBoundaries |

---

## 6. How the system is built

### 6.1 Repository layout

```
JalaDrishti/
├── Inputs/                  provided KWRIS workbook, API notes, validation guide
├── pipeline/                Python steps that build everything in web/data/
│   ├── common.py            study-area constants (IDs, bounding box), paths, GeoJSON helpers
│   ├── 01_osm_fetch.py … 08_official.py
│   ├── kwris_client.py      KWRIS API client (credentials from environment variables)
│   ├── download.sh, run_all.sh, requirements.txt
├── data_raw/                downloads and intermediate files: HydroSHEDS, rasters, OSM, NWDP, India-WRIS, CWC (git-ignored, ~1 GB)
├── assets/                  logo source + make_logo.py
└── web/                     the static site
    ├── index.html
    ├── css/app.css
    ├── js/                  main.js, data.js, layers.js, panels.js, story.js
    ├── img/                 logo variants, favicon
    └── data/                pre-built GeoJSON / JSON / PNG
```

### 6.2 Data pipeline

| Step | Input | Output | Notes |
| --- | --- | --- | --- |
| `01_osm_fetch.py` | Overpass API | `data_raw/osm/*.json` | Waterways, water bodies, dams, industry, places; cached |
| `02_hydro.py` | HydroBASINS, HydroRIVERS, OSM rivers and towns | `basin`, `basins_context`, `subbasins`, `watersheds`, `rivers`, `rivers_context` GeoJSON; `data_raw/_work/zones.json` | Outlet, topology, names (§5.1–5.2) |
| `03_nwdp_fetch.py` | NWDP CKAN datastore | `data_raw/nwdp/*.json` | Gauge coordinates, reservoirs, discharge, groundwater; cached |
| `04_rasters.py` | Copernicus DEM, WorldCover, CHIRPS, WorldPop | `img/*.png`, `chirps_grid.geojson`, `zonal.json` | Remote windowed reads; images are reprojected to Web Mercator and saved as 8-bit palette PNGs |
| `05_observations.py` | KWRIS workbook, NWDP caches | `rain_stations`, `reservoirs`, `discharge`, `groundwater` GeoJSON; `rain/`, `res/`, `q/`, `gw/` per-station JSON; `rain_annual.json` | Quality checks and series (§5.5–5.8) |
| `06_context.py` | OSM caches, geoBoundaries | `canals`, `waterbodies`, `dams`, `industry`, `settlements`, `districts`, `taluks` | §5.10 |
| `07_story.py` | DEM, rivers, HydroRIVERS, groundwater | `story.json` | Landmarks, journey path and profile, route to the sea, groundwater time-lapse (§5.11) |
| `08_official.py` | India-WRIS (watersheds, command areas, NRLD, WIMS), CWC bulletins, NWDP rainfall | `wris_basin.geojson`, `command_areas.geojson`, `validation.json` | Official layers and every cross-check in §5.0 |

Each step caches its downloads in `data_raw/`, so re-runs take seconds. Delete a cached file to force a fresh download.

### 6.3 Files in `web/data/`

| File | Contents |
| --- | --- |
| `basin`, `subbasins`, `watersheds`, `basins_context` `.geojson` | Boundaries with IDs, Pfafstetter codes, areas and downstream links |
| `rivers.geojson` | 843 reaches: `id`, `next`, `ord`, `up_km2`, `catch_km2`, `len_km`, `to_mouth_km`, `q_mod`, `ws`, `name` |
| `zonal.json` | Per-watershed area, elevation, slope, land-cover shares, rainfall normal and 35-year series, population; legends |
| `chirps_grid.geojson` | CHIRPS cells with `normal` and `y1991`…`y2025` |
| `rain_stations.geojson`, `rain/<code>.json`, `rain_annual.json` | Gauge summaries, quality flags and ranks; daily series, annual and monthly summaries; annual table for map colouring |
| `reservoirs.geojson`, `res/<slug>.json` | Reservoir summaries; daily % full, storage and flows |
| `discharge.geojson`, `q/<code>.json` | Gauge summaries; daily discharge |
| `groundwater.geojson`, `gw/<code>.json` | Well summaries and trends; full depth series |
| `story.json` | Water Journey landmarks, path, profile, stops, route to the sea, groundwater time-lapse |
| `img/*.png`, `img/bounds.json` | Raster overlays (Web Mercator) and their corner coordinates |
| context `.geojson` | Canals, water bodies, dams, industry, settlements, districts, taluks |
| `wris_basin.geojson`, `command_areas.geojson` | India-WRIS official outline and irrigation command areas |
| `validation.json` | Results of every cross-check, shown in the Sources view |

### 6.4 Front end

Plain ES modules with no build step:

| Module | Role |
| --- | --- |
| `main.js` | Creates the map (OpenFreeMap style plus Esri imagery, terrain source), adds layers in draw order, wires the views, controls, search, hover, click selection, the animated upstream trace and the flowing-river animation. It also renders the Sources view, including the cross-check results from `validation.json`, and exposes a small API used by the story. |
| `data.js` | Loads and caches data, builds the river and watershed topology, and does the upstream/downstream traversal, partial-watershed weighting and area-weighted aggregation (§5.2). Also sums reservoir flows into water years with coverage tracking (§5.6), shared by the panels and the story. |
| `layers.js` | The layer registry: name, theme, provenance, source, styling, legend and hover text for every layer, plus the "not yet available" entries. |
| `explorer.js` | Explorer selection: click a river reach to draw everything upstream (amber) and the path down to the Krishna (red) with its upstream area, modelled flow and partial-watershed weighting (§5.2); click a watershed or sub-basin and tick *Include everything upstream*. |
| `journey.js` | Water Journey animations driven by `story.json`: the droplet journey with camera follow, stop pauses, the Hidkal fill gauge, the synced elevation profile and the Krishna's route to the sea (ch. 4), and the 2000–2025 groundwater time-lapse with the basin median chart (ch. 5). All layers, timers and charts are removed when a chapter is left. |
| `panels.js` | Explorer detail panels (area, reach, gauge, reservoir, discharge, well) and their charts. |
| `story.js` | Water Journey chapters: scene definitions, callouts, the droplet journey with its synced profile, time-lapses, count-ups and the reservoir gauge. Each chapter's timers, animation loops, markers and charts are cleaned up when you leave it. |

**Libraries:** MapLibre GL JS 4.7.1, Chart.js 4.4.1, Archivo (Google Fonts).

**Performance:**

- **First load:** only what is on screen downloads at first, about 2.4 MB including base-map tiles (0.8 MB of it is our data). Hidden image layers and hidden map layers start empty and download when first shown.
- **Image size:** raster overlays are 8-bit palette PNGs, about 1.4 MB in total.

---

## 7. Units and terms

| Term | Meaning |
| --- | --- |
| TMC | Thousand million cubic feet (10⁹ ft³) = 28.317 million m³; the unit Karnataka uses for reservoir storage |
| MCM | Million cubic metres (10⁶ m³) |
| cusec | One cubic foot per second; 1 cusec for a day = 86,400 ft³ |
| m³/s (cumec) | Cubic metres per second; 1 m³/s ≈ 35.3 cusecs |
| mm of rain → volume | mm × km² ÷ 1000 = MCM |
| Water year | June to May, so one monsoon and the dry season after it |
| Normal | 1991–2020 average |
| Pfafstetter code | Hierarchical basin numbering; each extra digit is a nested sub-unit |
| Strahler order | Stream rank: two order-*n* streams meeting form an order-*n*+1 stream |
| D8 | Flow direction method: each cell drains to its steepest downhill neighbour |
| Depth to water | Metres from the ground surface down to the water table; larger means deeper |

---

## 8. Rebuilding the data and adapting to another sub-basin

```bash
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt
PYTHON=.venv/bin/python pipeline/run_all.sh
```

**To study another sub-basin**, such as Malaprabha (KWRIS 226) or Arkavati (232):

1. In `pipeline/common.py`, set `HYBAS_L7_ID`, `HYBAS_PFAF_PREFIX`, `MOUTH_REACH_ID`, `BBOX`, `BASIN_NAME` and the KWRIS IDs. To find these, look up the outlet reach in HydroRIVERS and its level-7 unit in HydroBASINS, as described in §5.1.
2. Update the reservoir locations (NRLD coordinates) in `05_observations.py`, the journey stops in `07_story.py`, and the published check values and CWC reservoir name in `08_official.py`. The India-WRIS outline and command areas are selected automatically from the new boundary.
3. Provide the matching KWRIS rainfall workbook in `Inputs/`.
4. Rerun the pipeline.

**KWRIS API:** KWRIS has moved from `kwris.aciwrm.org` to `water.karnataka.gov.in`. Its API page (`Web_Api.aspx`) documents the login as `POST /api/data/GetToken` with `userid` and `password` query parameters; `pipeline/kwris_client.py` uses exactly that, reads `KWRIS_USER` / `KWRIS_PASSWORD` from the environment, and covers the boundary, location and observation endpoints. As of 2026-10-17 the endpoint returns `null` for all three hackathon accounts, the same as for deliberately wrong credentials, so **new credentials are needed from ACIWRM (kwris.helpdesk@aciwrm.org)**. With them, `python pipeline/kwris_client.py locations` fetches the official KWRIS boundary and station lists, and the reservoir, discharge and groundwater values can be cross-checked.

**Credentials:** `Inputs/KWRIS APIs.xlsx` contains account passwords. Keep it out of any public repository or deployment; the code reads credentials only from environment variables.

**Logo:** `assets/make_logo.py` builds every logo variant in `web/img/` from `assets/logo-source.png`.

---

## 9. Limitations and next steps

### Testing status

- The new interactive features were exercised in headless Chromium (normal and *reduce motion* settings) against **synthetic fixture data**: a made-up river tree, four watersheds, a 180 km journey path and 20 invented wells. The checks covered the droplet playing, pausing at stops, the Hidkal gauge filling, the sea leg, the time-lapse slider and play button, upstream/downstream tracing (counts and panel figures), watershed selection with *Include everything upstream*, cleanup when changing view or chapter, and no console errors. The fixtures were not committed.
- **Not tested with real data.** `story.json`, `rivers.geojson`, `watersheds.geojson` and the other layers could not be generated where this was written (external data sources are blocked there), so the real files have never been loaded. If a pipeline output differs from the fields the code reads (`journey.path/km/profile/stops`, `to_sea.path`, `gw.wells/coords/median`; reach `id/next/up_km2/catch_km2/q_mod/ws`), expect a visible failure, so please run `pipeline/run_all.sh`, open the site and report what breaks.
- The MapLibre and Chart.js CDN builds were replaced with the identical npm versions during testing. The OpenFreeMap basemap and Esri imagery were not reachable, so the basemap was a blank background.
- Explorer's selection panels show area, flow and counts only. Rainfall, land-cover and population statistics for a selection need the zonal-statistics files from pipeline step 04, which are not built.

- **No water balance yet.** The dashboard shows how much rain falls and what reservoirs report, not how much becomes runoff, is consumed or leaves the basin. That needs a runoff model, withdrawal records and return flows.
- **The split between runoff, infiltration and evapotranspiration** (ch. 3) is conceptual, not measured.
- **OSM layers are incomplete**, especially small tanks and canals. Industry layers show mapped presence, not water use.
- **Household need** rests on an illustrative 100 L/person/day assumption.
- **The P3 ceiling** of 300 mm/day is a placeholder until station-specific IMD PMP-atlas limits are set. S2 uses an absolute 50 mm limit; the guide's 2 × SD alternative is not yet implemented.
- **Reach statistics** assume each watershed is uniform inside.
- **Markandeya** has only 2026 reservoir data on NWDP, so it has no complete water year yet.
- **Boundary:** derived from HydroBASINS and confirmed against the official India-WRIS watersheds (98.7% overlap). The KWRIS boundary itself awaits API access. Hidkal's own catchment (~1,374 km²) is much smaller than the basin.
- **Terrain:** the DEM is a surface model processed at ~90 m (§5.3).
- **Reservoir gaps:** many Hidkal water years are missing about a month of reports, so only 7 years are complete enough for averages.
- **Not yet available:** canal flows (KWRIS login), extraction points, the area actually irrigated each year (Bhuvan), and village boundaries. Designed command areas are now mapped from India-WRIS.
- **Data still needed for a water balance:**

  | Missing information | Why it matters | Likely source |
  | --- | --- | --- |
  | KWRIS's own Ghataprabha boundary and an official Hidkal catchment | The basin already agrees with India-WRIS (98.7%); these would close the last boundary gap | KWRIS / ACIWRM (API), Karnataka WRD project records |
  | Canal connections and yearly irrigated area within the command | Show which farms Hidkal water actually reaches each season | Karnataka Water Resources Department, KWRIS, Bhuvan |
  | Measured withdrawals, return flows and runoff parameters | Calculate real water availability downstream | Irrigation departments, reservoir operators, hydrological models |

- **Next steps:**
  - Request new KWRIS API credentials from ACIWRM (kwris.helpdesk@aciwrm.org), then fetch the KWRIS boundary and cross-check reservoir, discharge and groundwater values.
  - Add the area actually irrigated each season from Bhuvan land use, inside the India-WRIS command areas.
  - Add runoff modelling for a first water-balance estimate.
  - Set station-specific rainfall ceilings and add the double-mass (S8) check.
