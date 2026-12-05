"""Fetch Ghataprabha observations from the National Water Data Portal (CKAN datastore API).

Cached in data_raw/nwdp/:
  rain_stations.json    official coordinates of the KWRIS rain gauges in our rainfall workbook
  reservoirs.json       Reservoir Data (Manual - Daily) Karnataka, Ghataprabha sub-basin rows
  discharge.json        Discharge Gauge Manual Daily Karnataka (1972-2020 + 2021-2025), Ghataprabha
  groundwater.json      Ground Water Level Manual Monthly Karnataka (1971-2030), Ghataprabha
"""
import json
import time

import pandas as pd
import requests

from common import BASIN_NAME, INPUTS, RAW, UA

API = "https://nwdp.nwic.gov.in/api/3/action/datastore_search"
DEST = RAW / "nwdp"
RES = {
    "rain_2023_2025": "656c5b3a-b6f5-44ee-adeb-710c015037a9",
    "rain_2019_2020": "3fa95caa-4359-4766-9e8f-a86980910db5",
    "reservoir": "26800982-045c-41de-821d-b1ca080a79a8",
    "discharge_1972_2020": "a21e8e48-d5e3-4a35-8274-007e52f92daf",
    "discharge_2021_2025": "d1bf65de-1010-47e5-beb6-23ff7ac82888",
    "gw_1971_2020": "00ee62df-76d2-4431-85dd-a5da3bfc36f0",
    "gw_2021_2025": "ac075bf0-3894-4387-89c7-ae242f2cb060",
    "gw_2026_2030": "4e393536-9a75-4ae8-a246-64a2530e16a9",
}


def search(resource, page=32000, max_records=None, **params):
    """Page through datastore_search; returns the list of records."""
    out, offset = [], 0
    while True:
        if max_records:
            page = min(page, max_records - offset)
        p = {"resource_id": resource, "limit": page, "offset": offset}
        p.update({k: json.dumps(v) if isinstance(v, (dict, list)) else v for k, v in params.items()})
        for attempt in range(4):
            try:
                r = requests.get(API, params=p, headers={"User-Agent": UA}, timeout=300)
                r.raise_for_status()
                res = r.json()["result"]
                break
            except Exception as e:  # noqa: BLE001 - flaky government endpoint, retry
                print(f"    retry ({e})")
                time.sleep(10 * (attempt + 1))
        else:
            raise RuntimeError(f"NWDP request failed: {resource}")
        recs = res["records"]
        out.extend(recs)
        offset += len(recs)
        if len(recs) < page or offset >= res.get("total", 0) or (max_records and offset >= max_records):
            return out


def cached(name, fn):
    path = DEST / f"{name}.json"
    if path.exists():
        print(f"  cached {path.name}")
        return
    data = fn()
    path.write_text(json.dumps(data))
    print(f"  {name}: {len(data)} records")


def rain_stations():
    codes = pd.read_excel(INPUTS / "GHATAPRABHA RF KWRIS 1991-2025.xlsx", usecols=["WIMS Code"])["WIMS Code"].unique()
    found = {}
    for code in codes:
        for key in ("rain_2023_2025", "rain_2019_2020"):
            recs = search(RES[key], max_records=1, filters={"Station Code": code},
                          fields="Station Code,Location Name,District,Taluk,Block,Sub Basin,Latitude,Longitude")
            if recs:
                found[code] = recs[0]
                break
        print(f"    {code}: {'ok' if code in found else 'not in NWDP'}")
    return found


def strip_keys(recs):
    # Some NWDP column names contain embedded newlines ("Sub \nBasin").
    return [{" ".join(k.split()): v for k, v in r.items() if k not in ("_id", "rank")} for r in recs]


if __name__ == "__main__":
    DEST.mkdir(parents=True, exist_ok=True)
    cached("rain_stations", rain_stations)
    cached("reservoirs", lambda: [r for r in strip_keys(search(RES["reservoir"], q=BASIN_NAME))
                                  if r.get("Sub Basin") == BASIN_NAME])
    cached("discharge", lambda: strip_keys(
        search(RES["discharge_1972_2020"], filters={"Sub Basin": BASIN_NAME}) +
        search(RES["discharge_2021_2025"], filters={"Sub Basin": BASIN_NAME})))
    cached("groundwater", lambda: strip_keys(
        search(RES["gw_1971_2020"], filters={"Sub Basin": BASIN_NAME}) +
        search(RES["gw_2021_2025"], filters={"Sub Basin": BASIN_NAME}) +
        search(RES["gw_2026_2030"], filters={"Sub Basin": BASIN_NAME})))
