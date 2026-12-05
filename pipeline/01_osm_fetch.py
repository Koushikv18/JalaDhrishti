"""Fetch OpenStreetMap features for the study area from the Overpass API (cached in data_raw/osm)."""
import json
import time

import requests

from common import BBOX, RAW, UA

OVERPASS = "https://overpass-api.de/api/interpreter"
S, W, N, E = BBOX[1], BBOX[0], BBOX[3], BBOX[2]
B = f"({S},{W},{N},{E})"

QUERIES = {
    "waterways": f'way["waterway"~"^(river|canal)$"]{B};',
    "waterbodies": f'(nwr["natural"="water"]{B};nwr["landuse"="reservoir"]{B};);',
    "dams": f'(nwr["waterway"~"^(dam|weir)$"]{B};nwr["man_made"="dam"]{B};);',
    "industry": f'(nwr["landuse"="industrial"]{B};nwr["man_made"="works"]{B};);',
    "places": f'node["place"~"^(city|town|village)$"]{B};',
}


def fetch(name, body):
    dest = RAW / "osm" / f"{name}.json"
    if dest.exists():
        print(f"  cached {dest.name}")
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    q = f"[out:json][timeout:180];{body}out geom;"
    for attempt in range(4):
        r = requests.post(OVERPASS, data={"data": q}, headers={"User-Agent": UA}, timeout=240)
        if r.status_code == 200:
            data = r.json()
            dest.write_text(json.dumps(data))
            print(f"  {name}: {len(data['elements'])} elements")
            return
        print(f"  {name}: HTTP {r.status_code}, retrying")
        time.sleep(20 * (attempt + 1))
    raise RuntimeError(f"Overpass failed for {name}")


if __name__ == "__main__":
    for n, b in QUERIES.items():
        fetch(n, b)
        time.sleep(3)
