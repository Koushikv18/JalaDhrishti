# Preparing SWD files for EDA

This repository contains KML/KMZ and CSV files. Use the provided script to convert and clean them for exploratory data analysis.

Requirements

- Install Python packages:

```bash
pip install -r requirements.txt
```

Run the preparation script

```bash
python scripts/prepare_for_eda.py --input-dir . --output-dir outputs
```

Outputs created under `outputs/`:

- `kmls/` - extracted KML files from KMZ
- `geojson/` - converted KML/KMZ layers as GeoJSON
- `csv_cleaned/` - cleaned CSVs
- `csv_geojson/` - CSVs converted to GeoJSON when lat/lon detected

Notes

- Converting KML/KMZ requires `fiona`/`geopandas` with GDAL installed on your system. On Windows, use conda for easiest install:

```bash
conda create -n geodpy python=3.10
conda activate geodpy
conda install geopandas fiona rtree pyproj -c conda-forge
pip install -r requirements.txt
```

If you want, I can add a Jupyter notebook template next for initial EDA.
