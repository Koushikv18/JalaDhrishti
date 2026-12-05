#!/usr/bin/env bash
# Rebuild every layer in web/data from the sources. Steps cache their downloads in data_raw/,
# so re-runs are fast; delete a file there to force a fresh download.
set -euo pipefail
cd "$(dirname "$0")"
PY=${PYTHON:-python3}
./download.sh
$PY 01_osm_fetch.py      # OpenStreetMap via Overpass
$PY 02_hydro.py          # HydroBASINS / HydroRIVERS -> basins, sub-basins, watersheds, rivers
$PY 03_nwdp_fetch.py     # NWDP: gauge coordinates, reservoirs, discharge, groundwater
$PY 04_rasters.py        # DEM, WorldCover, CHIRPS, WorldPop -> images + zonal stats
$PY 05_observations.py   # rainfall QC, reservoir / discharge / groundwater series
$PY 06_context.py        # OSM infrastructure + admin boundaries
$PY 07_story.py        # Water Journey: landmarks, river path + profile, route to the sea
$PY 08_official.py     # India-WRIS outline, command areas, NRLD dams + cross-checks -> validation.json
$PY 09_rain_summary.py   # offline rainfall summary for the web app (needs only Inputs/)
