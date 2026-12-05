"""Minimal client for the KWRIS data API.

KWRIS has moved from kwris.aciwrm.org to https://water.karnataka.gov.in (both hosts serve the API).
A token comes from POST /api/data/GetToken with `userid` and `password` as query parameters, where
the password must be AES-encrypted exactly as the portal's own sign-in script does it (AES-128-CBC,
PKCS7, key and IV both the ASCII string "8080808080808080", Base64). A plain password returns `null`.
Data calls then send the token as a Bearer header; it is valid for 24 hours.
Credentials are read from the environment, never stored in code:

    export KWRIS_USER=api_ghataprabha KWRIS_PASSWORD=...
    python kwris_client.py ping                 # log in and list basins (works)
    python kwris_client.py locations            # rain / groundwater / stream-gauge locations
    python kwris_client.py rainfall KK1GBGK71 2024-06-01 2024-09-30

Status (2026-10-17): login works for all three hackathon accounts, and GetHydrologicalBoundary
returns the basin list. Every endpoint that takes values (GetHydrologicalBoundary/{BasinID}/...,
Get*Location/{BasinID}/{SubBasinID}, GetRainfall/..., GetGroundWater/..., GetStreamGauge/...) is
answered by the web server's own "404 - File or directory not found" page, so those requests never
reach the API. That needs fixing on the KWRIS side (kwris.helpdesk@aciwrm.org). The explorer uses
NWDP and the provided workbook meanwhile.
"""
import base64
import json
import os
import sys

import requests
from cryptography.hazmat.primitives import padding
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from common import KWRIS_BASIN_ID, KWRIS_SUBBASIN_ID, RAW, UA

BASE = os.environ.get("KWRIS_BASE", "https://water.karnataka.gov.in")


def portal_encrypt(password):
    """Encrypt a password the way the KWRIS portal's sign-in script (SubmitsEncry) does."""
    key = iv = b"8080808080808080"
    padder = padding.PKCS7(128).padder()
    data = padder.update(password.encode()) + padder.finalize()
    enc = Cipher(algorithms.AES(key), modes.CBC(iv)).encryptor()
    return base64.b64encode(enc.update(data) + enc.finalize()).decode()


class KWRIS:
    def __init__(self, user=None, password=None):
        self.user = user or os.environ["KWRIS_USER"]
        self.password = password or os.environ["KWRIS_PASSWORD"]
        self.s = requests.Session()
        self.s.headers["User-Agent"] = UA

    def login(self):
        r = self.s.post(f"{BASE}/api/data/GetToken",
                        params={"userid": self.user, "password": portal_encrypt(self.password)},
                        headers={"Content-Length": "0"}, timeout=60)
        token = r.json() if r.ok else None
        if isinstance(token, dict):  # tolerate {"token": ...} / {"access_token": ...} shapes
            token = token.get("token") or token.get("access_token")
        if not token:
            raise RuntimeError(f"KWRIS returned no token (HTTP {r.status_code}): check the credentials")
        self.s.headers["Authorization"] = f"Bearer {token}"
        return self

    def get(self, path):
        r = self.s.get(f"{BASE}/api/data/{path}", timeout=120)
        r.raise_for_status()
        return r.json()

    def basins(self):
        return self.get("GetHydrologicalBoundary")

    # Master API
    def boundary(self, basin=KWRIS_BASIN_ID, subbasin=KWRIS_SUBBASIN_ID):
        return self.get(f"GetHydrologicalBoundary/{basin}/{subbasin}")

    def rainfall_locations(self, basin=KWRIS_BASIN_ID, subbasin=KWRIS_SUBBASIN_ID):
        return self.get(f"GetRainfallLocation/{basin}/{subbasin}")

    def groundwater_locations(self, basin=KWRIS_BASIN_ID, subbasin=KWRIS_SUBBASIN_ID):
        return self.get(f"GetGroundWaterLocation/{basin}/{subbasin}")

    def streamgauge_locations(self, basin=KWRIS_BASIN_ID, subbasin=KWRIS_SUBBASIN_ID):
        return self.get(f"GetStreamgaugeLocation/{basin}/{subbasin}")

    # Observation API (dates as YYYY-MM-DD)
    def rainfall(self, code, start, end):
        return self.get(f"GetRainfall/{code}/{start}/{end}")

    def groundwater(self, code, start, end):
        return self.get(f"GetGroundWater/{code}/{start}/{end}")

    def groundwater_dwlr(self, code, start, end):
        return self.get(f"GetGroundWaterDWLR/{code}/{start}/{end}")

    def streamgauge(self, code, start, end):
        return self.get(f"GetStreamGauge/{code}/{start}/{end}")


if __name__ == "__main__":
    api = KWRIS().login()
    cmd = sys.argv[1] if len(sys.argv) > 1 else "ping"
    if cmd == "ping":
        print(json.dumps(api.basins(), ensure_ascii=False)[:600])
    elif cmd == "locations":
        out = RAW / "kwris"
        out.mkdir(parents=True, exist_ok=True)
        for name, fn in (("boundary", api.boundary), ("rain_locations", api.rainfall_locations),
                         ("gw_locations", api.groundwater_locations), ("sg_locations", api.streamgauge_locations)):
            (out / f"{name}.json").write_text(json.dumps(fn()))
            print(f"saved {name}")
    elif cmd in ("rainfall", "groundwater", "streamgauge"):
        print(json.dumps(getattr(api, cmd)(*sys.argv[2:5]), indent=1)[:4000])
    else:
        sys.exit(__doc__)
