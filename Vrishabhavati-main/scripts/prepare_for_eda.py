#!/usr/bin/env python3
"""Prepare KML/KMZ/CSV files for exploratory data analysis.

Usage:
  python scripts/prepare_for_eda.py --input-dir . --output-dir outputs

This script will:
 - unzip KMZ files to extract KMLs
 - convert KMLs to GeoJSON (one file per layer)
 - clean CSVs, detect lat/lon and convert to GeoJSON if present
 - write cleaned CSVs and GeoJSON outputs under the output directory
"""
from pathlib import Path
import zipfile
import argparse
import logging
import shutil

import pandas as pd
import geopandas as gpd
import fiona


logging.basicConfig(level=logging.INFO, format="%(levelname)s: %(message)s")


def ensure_dir(p: Path):
    p.mkdir(parents=True, exist_ok=True)


def unzip_kmz(kmz_path: Path, out_dir: Path):
    logging.info(f"Unzipping KMZ: {kmz_path.name}")
    try:
        with zipfile.ZipFile(kmz_path, 'r') as zf:
            for member in zf.namelist():
                if member.lower().endswith('.kml'):
                    target = out_dir / f"{kmz_path.stem}-{Path(member).name}"
                    ensure_dir(target.parent)
                    with zf.open(member) as src, open(target, 'wb') as dst:
                        shutil.copyfileobj(src, dst)
                    logging.info(f"  extracted -> {target}")
    except zipfile.BadZipFile:
        logging.warning(f"  not a valid KMZ (zip) file: {kmz_path}")


def convert_kml_to_geojson(kml_path: Path, out_dir: Path):
    logging.info(f"Converting KML: {kml_path.name}")
    try:
        layers = fiona.listlayers(kml_path)
    except Exception:
        logging.warning(f"  could not list layers for {kml_path}; attempting single-layer read")
        layers = [None]

    for layer in layers:
        try:
            if layer:
                gdf = gpd.read_file(kml_path, driver='KML', layer=layer)
                out_name = f"{kml_path.stem}-{layer}.geojson"
            else:
                gdf = gpd.read_file(kml_path)
                out_name = f"{kml_path.stem}.geojson"

            if gdf.empty:
                logging.info(f"  layer {layer} is empty, skipping")
                continue

            out_path = out_dir / out_name
            ensure_dir(out_path.parent)
            gdf.to_file(out_path, driver='GeoJSON')
            logging.info(f"  wrote -> {out_path}")
        except Exception as e:
            logging.warning(f"  failed to convert layer {layer}: {e}")


def clean_and_convert_csv(csv_path: Path, out_dir: Path):
    logging.info(f"Processing CSV: {csv_path.name}")
    try:
        df = pd.read_csv(csv_path)
    except Exception as e:
        logging.warning(f"  failed to read CSV: {e}")
        return

    # Basic cleaning
    df.columns = df.columns.str.strip()
    df = df.drop_duplicates()

    cleaned_dir = out_dir / 'csv_cleaned'
    ensure_dir(cleaned_dir)
    cleaned_csv = cleaned_dir / csv_path.name
    df.to_csv(cleaned_csv, index=False)
    logging.info(f"  cleaned CSV -> {cleaned_csv}")

    # Try to detect latitude and longitude columns
    cols = [c.lower() for c in df.columns]
    lat_keys = [c for c in df.columns if c.lower() in ('lat', 'latitude', 'y')]
    lon_keys = [c for c in df.columns if c.lower() in ('lon', 'lng', 'longitude', 'x')]

    if lat_keys and lon_keys:
        lat_col = lat_keys[0]
        lon_col = lon_keys[0]
        try:
            gdf = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df[lon_col], df[lat_col]), crs='EPSG:4326')
            geo_dir = out_dir / 'csv_geojson'
            ensure_dir(geo_dir)
            out_path = geo_dir / f"{csv_path.stem}.geojson"
            gdf.to_file(out_path, driver='GeoJSON')
            logging.info(f"  wrote geojson -> {out_path}")
        except Exception as e:
            logging.warning(f"  failed to create GeoDataFrame from CSV: {e}")


def main(input_dir: Path, output_dir: Path):
    input_dir = input_dir.resolve()
    output_dir = output_dir.resolve()
    logging.info(f"Input directory: {input_dir}")
    logging.info(f"Output directory: {output_dir}")

    ensure_dir(output_dir)
    kml_out = output_dir / 'kmls'
    geo_out = output_dir / 'geojson'
    ensure_dir(kml_out)
    ensure_dir(geo_out)

    # Unzip KMZ files
    for kmz in input_dir.rglob('*.kmz'):
        unzip_kmz(kmz, kml_out)

    # Process KML files (including those extracted from KMZ)
    for kml in list(input_dir.rglob('*.kml')) + list(kml_out.rglob('*.kml')):
        convert_kml_to_geojson(kml, geo_out)

    # Process CSV files
    for csv in input_dir.rglob('*.csv'):
        clean_and_convert_csv(csv, output_dir)

    logging.info('Preprocessing complete.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Prepare KML/KMZ/CSV for EDA')
    parser.add_argument('--input-dir', '-i', type=Path, default=Path('.'), help='Input directory')
    parser.add_argument('--output-dir', '-o', type=Path, default=Path('outputs'), help='Output directory')
    args = parser.parse_args()
    main(args.input_dir, args.output_dir)
