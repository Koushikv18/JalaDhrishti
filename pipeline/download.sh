#!/usr/bin/env bash
# Download the HydroSHEDS files the pipeline reads locally (~250 MB zipped).
# Everything else (Copernicus DEM, WorldCover, CHIRPS, WorldPop, OSM, NWDP, geoBoundaries)
# is fetched by the pipeline steps themselves and cached in data_raw/.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p data_raw/hydrosheds
cd data_raw/hydrosheds
for f in HydroBASINS/standard/hybas_as_lev07_v1c.zip HydroBASINS/standard/hybas_as_lev08_v1c.zip \
         HydroBASINS/standard/hybas_as_lev10_v1c.zip HydroRIVERS/HydroRIVERS_v10_as_shp.zip; do
  name=$(basename "$f")
  [ -e "${name%.zip}.shp" ] || [ -d "${name%.zip}" ] && { echo "have $name"; continue; }
  echo "downloading $name"
  curl -fSL -o "$name" "https://data.hydrosheds.org/file/$f"
  unzip -oq "$name" && rm "$name"
done
