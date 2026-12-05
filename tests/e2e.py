"""Headless-browser verification for the Vrishabhavati dashboard against web/data/.

Usage: python tests/e2e.py
"""
import functools
import http.server
import json
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
TMP = Path(tempfile.gettempdir())
VEND = TMP / "jala-vendor" / "node_modules"
DATA_DIR = ROOT / "web" / "data"

if not VEND.exists():
    VEND.parent.mkdir(parents=True, exist_ok=True)
    npm = shutil.which("npm") or "npm"
    subprocess.run([npm, "install", "--prefix", str(VEND.parent), "maplibre-gl@4.7.1", "chart.js@4.4.1"], check=True)

H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT / "web"))
H.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8766), H)
threading.Thread(target=srv.serve_forever, daemon=True).start()

BLANK = {"version": 8, "sources": {}, "layers": [{"id": "bg", "type": "background", "paint": {"background-color": "#e8efe6"}}]}

def route(r):
    u = r.request.url
    if "maplibre-gl.js" in u:
        return r.fulfill(path=str(VEND / "maplibre-gl/dist/maplibre-gl.js"), content_type="application/javascript")
    if "maplibre-gl.css" in u:
        return r.fulfill(path=str(VEND / "maplibre-gl/dist/maplibre-gl.css"), content_type="text/css")
    if "chart.umd" in u:
        return r.fulfill(path=str(VEND / "chart.js/dist/chart.umd.js"), content_type="application/javascript")
    if "openfreemap" in u:
        return r.fulfill(json=BLANK)
    if "127.0.0.1" not in u:
        return r.abort()
    r.continue_()

fails, errors = [], []
def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok:
        fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 1300, "height": 800})
    pg.route("**/*", route)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(m.text))

    pg.goto("http://127.0.0.1:8766/index.html#debug")
    pg.wait_for_selector("#layer-panel .lrow[data-id]", state="attached", timeout=20000)
    pg.wait_for_function("window.jala && window.jala.map.loaded()", timeout=20000)
    nlay = pg.evaluate("document.querySelectorAll('#layer-panel .lrow[data-id]:not(.off)').length")
    check(nlay >= 15, f"Vrishabhavati layers enabled in layer panel ({nlay})")

    # Chapter 1: Rainfall
    check("1,077" in pg.inner_text("#panel"), "ch1: shows Vrishabhavati 1991-2020 LPA (1,077.1 mm)")
    pg.fill("#yr", "1950")
    pg.dispatch_event("#yr", "input")
    check("1950:" in pg.inner_text("#yr-label"), "ch1: slider updates year label to 1950")

    # Chapter 4: Vrishabhavati droplet journey
    pg.click(".steps button[data-k='3']")
    pg.wait_for_selector("#jplay")
    check(pg.evaluate("!!jala.map.getSource('droplet') && !!jala.map.getSource('journey-path')"), "ch4: droplet and path sources exist")
    check("Peenya" in pg.inner_text("#stopcard"), "ch4: starts at Vrishabhavati headwaters (Peenya/Yeshwanthpur)")
    pg.click("#jnext")
    check("Nayandahalli" in pg.inner_text("#stopcard"), "ch4: next stop steps to Nayandahalli")
    pg.click("#jsea")
    check("Bay of Bengal" in pg.inner_text("#stopcard"), "ch4: route-to-the-sea card")
    check(pg.evaluate("jala.map.getSource('sea-route')._data.features[0].geometry.coordinates.length > 1"), "ch4: sea route drawn")

    # Chapter 5: Flood hotspots & typology
    pg.click(".steps button[data-k='4']")
    pg.wait_for_selector("#ch-body table")
    check(pg.evaluate("!jala.map.getSource('droplet') && !jala.map.getSource('sea-route')"), "ch5: ch4 overlays cleaned up")
    check("25" in pg.inner_text("#ch-body"), "ch5: shows 25 flood-prone spots inside valley")

    # Explorer: river reach click + watershed click
    pg.click("#nav button[data-view='explorer']")
    pg.wait_for_selector("#detail", state="attached")
    rv = json.loads((DATA_DIR / "rivers.geojson").read_text())["features"]
    next_ids = {f["properties"]["next"] for f in rv if f["properties"].get("next")}
    f = next(f for f in rv if f["properties"]["id"] in next_ids and f["properties"].get("next"))
    cs = f["geometry"]["coordinates"]
    k = len(cs) // 2
    pt = [(cs[max(0, k - 1)][0] + cs[k][0]) / 2, (cs[max(0, k - 1)][1] + cs[k][1]) / 2]
    pg.evaluate("(p) => jala.map.jumpTo({center: p, zoom: 12})", pt)
    pg.wait_for_function("jala.map.loaded()", timeout=10000)
    xy = pg.evaluate("(p) => { const q = jala.map.project(p); return [q.x, q.y]; }", pt)
    box = pg.locator("#map").bounding_box()
    pg.mouse.click(box["x"] + xy[0], box["y"] + xy[1])
    pg.wait_for_selector("#detail .swatch", timeout=5000)
    pg.wait_for_function("jala.map.getSource('trace-up')._data.features.length > 0 && jala.map.getSource('trace-down')._data.features.length > 0", timeout=5000)
    check(True, "explorer: river click draws upstream (amber) and downstream (red) traces")

    # Rain & Grievances view
    pg.click("#nav button[data-view='review']")
    pg.wait_for_selector("#c-gmonth", timeout=5000)
    check("1,26,974" in pg.inner_text("#panel") or "126,974" in pg.inner_text("#panel"), "review: displays BBMP grievance totals")
    check("6,434" in pg.inner_text("#panel"), "review: displays water/drain/lake complaint count")

    # Sources view
    pg.click("#nav button[data-view='sources']")
    pg.wait_for_selector("#panel details", timeout=5000)
    check("Vrishabhavati" in pg.inner_text("#panel"), "sources: displays Vrishabhavati sources")
    b.close()

print("\nconsole/page errors:", errors or "none")
sys.exit(1 if fails or errors else 0)
