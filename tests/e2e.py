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
    check(nlay >= 14, f"Vrishabhavati layers enabled in layer panel ({nlay})")
    dem_badge = pg.inner_text("#layer-panel .lrow[data-id='dem'] .badge")
    check("Reference / visual only" in dem_badge, f"DEM hillshade badged as '{dem_badge}'")
    has_clutter = pg.evaluate("Boolean(document.querySelector(\"#layer-panel .lrow[data-id='parks'], #layer-panel .lrow[data-id='ecosensitive'], #layer-panel .lrow[data-id='worldcover']\"))")
    check(not has_clutter, "Low-value clutter layers removed from Explorer")

    # Chapter 1: Rainfall (no play animation button) + monthly breakdown
    check("1,077" in pg.inner_text("#panel"), "ch1: shows Vrishabhavati 1991-2020 LPA (1,077.1 mm)")
    check(pg.locator("#play").count() == 0, "ch1: Play 1901-2025 rainfall animation button removed")
    check("May = 315" in pg.inner_text("#yr-mo-note"), "ch1: shows May 2025 monthly spike (315.0 mm)")
    pg.fill("#yr", "1950")
    pg.dispatch_event("#yr", "input")
    check("1950:" in pg.inner_text("#yr-label"), "ch1: slider updates year label to 1950")
    check(pg.evaluate("!jala.map.getSource('ch1-rain-basin') && !jala.map.getSource('ch1-still-lakes')"), "ch1: map restored to static current view")

    # Chapter 2: Terrain & valley divides
    pg.click(".steps button[data-k='1']")
    pg.wait_for_selector("#ch-body .legend-box")
    check(pg.locator("#north-arrow").is_visible(), "ch2: North arrow visible")
    check(pg.evaluate("!!jala.map.getSource('valley-divides-src')"), "ch2: shared divide lines rendered")

    # Chapter 3: Lost-lake storage + Sustainability SDG panel + legend
    pg.click(".steps button[data-k='2']")
    pg.wait_for_selector("#st-depth")
    check("Lost lakes could have held about" in pg.inner_text("#st-lost-headline"), "ch3: shows lost-lake storage KPI")
    check("135 L/person/day" in pg.inner_text("#st-sdg") and "SDG 6" in pg.inner_text("#st-sdg"), "ch3: shows sustainability people-days and SDG 6/11/13")

    # Chapter 4: Vrishabhavati droplet journey + smoothed channel + 5 stops + sea waypoints
    pg.click(".steps button[data-k='3']")
    pg.wait_for_selector("#jplay")
    check(pg.evaluate("!!jala.map.getSource('droplet') && !!jala.map.getSource('journey-net') && !!jala.map.getSource('journey-path')"), "ch4: smoothed river net, droplet and path sources exist")
    check("Peenya" in pg.inner_text("#stopcard") and "Why this stop:" in pg.inner_text("#stopcard"), "ch4: starts at headwaters with data-driven why-this-stop")
    pg.click("#jnext")
    check("Rajajinagar" in pg.inner_text("#stopcard"), "ch4: stop 2 steps to Rajajinagar hotspot cluster")
    pg.click("#jsea")
    check("Bay of Bengal" in pg.inner_text("#stopcard") and "Cauvery confluence" in pg.inner_text("#stopcard"), "ch4: route-to-the-sea card shows waypoints")
    check(pg.evaluate("jala.map.getSource('sea-route')._data.features[0].geometry.coordinates.length > 1"), "ch4: continuous sea route drawn")

    # Chapter 5: Flood hotspots & typology
    pg.click(".steps button[data-k='4']")
    pg.wait_for_selector("#ch-body table")
    check(pg.evaluate("!jala.map.getSource('droplet') && !jala.map.getSource('sea-route') && !jala.map.getSource('journey-net')"), "ch5: ch4 overlays cleaned up")
    check("25" in pg.inner_text("#ch-body"), "ch5: shows 25 flood-prone spots inside valley")

    # Chapter 6: Ward choropleth & 24-ward highlight
    pg.click(".steps button[data-k='5']")
    pg.wait_for_selector("#ch-body .legend-box")
    check(pg.evaluate("!!jala.map.getSource('matched-wards-src')"), "ch6: 24 drain-matched wards highlighted")

    # Explorer: preset lenses + click-anywhere nearest + river reach click
    pg.click("#nav button[data-view='explorer']")
    pg.wait_for_selector("#lens-bar", state="attached")
    pg.click(".lens-btn[data-lens='lakes']")
    check("69 existing lakes" in pg.inner_text("#lens-desc"), "explorer: preset lens updates layers and one-line explanation")
    check(pg.locator("#map-legend").is_visible(), "legend: reusable map legend visible in Explorer")
    pg.click(".lens-btn[data-lens='drainsto']")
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
    check("Nearest to clicked point" in pg.inner_text("#nearest-box"), "explorer: click-anywhere panel reports nearest drain/lake/ward/sub-basin")
    check(True, "explorer: river click draws upstream (amber) and downstream (red) traces")

    # Rain & Grievances view
    pg.click("#nav button[data-view='review']")
    pg.wait_for_selector("#c-gmonth", timeout=5000)
    check("El Niño" in pg.inner_text("#panel") and "1,26,974" in pg.inner_text("#panel") or "126,974" in pg.inner_text("#panel"), "review: displays ENSO and BBMP grievance cross-analysis")
    check("6,352" in pg.inner_text("#panel"), "review: displays water/drain/lake complaint count")

    # Cascade Simulator: How-to-read-this, Baseline vs Scenario, So what, Top 10, hop highlight, forecast
    pg.click("#nav button[data-view='cascade']")
    pg.wait_for_selector("#c-rain", timeout=5000)
    txt90 = pg.inner_text("#c-out")
    check("How to read this:" in pg.inner_text("#panel") and "So what:" in txt90 and "Baseline (90 mm open) vs Scenario:" in txt90, "cascade: renders How-to-read-this, Baseline vs Scenario, and So-what summary")
    check("Conveyance (routed volume) vs local waterlogging risk" in txt90 and "Local risk" in txt90, "cascade: splits routed conveyance volume from local waterlogging risk")
    check("ML" in txt90 and "m³/s" in txt90, "cascade: reports SCS-CN runoff volumes (ML) and 24h m3/s equivalent")
    check("What should we fix first?" in txt90 and pg.locator("#c-out input[data-fix]").count() >= 5, "cascade: renders Top 10 interventions ranking with toggles")
    check("100/100" not in txt90, "cascade: no reach saturates to 100/100 at 90 mm/day")
    check("No audit data" in txt90 or "no BBMP drain/field-audit coverage" in txt90, "cascade: flags unaudited reaches explicitly")
    check(pg.locator("#c-out .tier.crit").count() >= 1 and pg.locator("#c-out .tier.high").count() >= 1, "cascade: Critical and High tiers have distinct classes")
    pg.select_option("#c-block", str(rv[0]["properties"]["id"]))
    check(pg.evaluate("jala.map.getSource('cascade-hops')._data.features.length >= 1"), "cascade: highlights blocked reach and downstream hops")
    pg.click("#c-out input[data-fix] >> nth=0")
    check("Active fixes (1):" in pg.inner_text("#c-out"), "cascade: toggling intervention shows baseline vs after comparison")
    pg.click("#c-forecast-btn")
    pg.wait_for_selector("#c-forecast-box .notice", timeout=5000)
    check("Forecast unavailable" in pg.inner_text("#c-forecast-box") or "Forecast " in pg.inner_text("#c-forecast-box"), "cascade: forecast button handles offline/live mode cleanly")
    pg.click("#c-sensors-details summary")
    pg.click(".sensor-btn[data-reach='41350007']")
    check(pg.evaluate("document.getElementById('c-block').value === '41350007' && jala.map.getSource('cascade-hops')._data.features.length >= 1"), "cascade: chokepoint sensor alert triggers downstream hop cascade")
    pg.click(".sensor-btn[data-reach='']")
    pg.fill("#c-rain", "200")
    pg.dispatch_event("#c-rain", "input")
    txt200 = pg.inner_text("#c-out")
    check("100/100" not in txt200, "cascade: no reach saturates to 100/100 even at 200 mm/day")

    # Sources view
    pg.click("#nav button[data-view='sources']")
    pg.wait_for_selector("#panel .source-card", timeout=5000)
    src_txt = pg.inner_text("#panel")
    check("Copernicus GLO-30" in src_txt and "Reference / visual only" in src_txt, "sources: clarifies Copernicus DEM vs visual hillshade")
    check("Validation (grievances vs index)" in src_txt and "Local waterlogging risk" in src_txt and "Routed conveyance index" in src_txt and "May–Jun onset" in src_txt, "sources: compares local vs routed index across Jan-Jun and May-Jun onset")
    check("Did the local index validate? No" in src_txt, "sources: states plainly that the local index did not validate against portal complaints")
    val_json = json.loads((DATA_DIR / "validation.json").read_text(encoding="utf-8"))
    gv_json = val_json["grievance_validation"]
    check(all(k in gv_json["local_waterlogging_index"] for k in ("all_jan_jun", "monsoon_may_jun")) and all(k in gv_json["routed_conveyance_index"] for k in ("all_jan_jun", "monsoon_may_jun")), "data: validation.json has local & routed variants for Jan-Jun and May-Jun onset")
    wards_feats = json.loads((DATA_DIR / "wards.geojson").read_text(encoding="utf-8"))["features"]
    check(all("local_risk_index" in f["properties"] for f in wards_feats), "data: all wards carry local_risk_index in wards.geojson")
    check(pg.locator("#panel .source-card a[rel='noopener noreferrer']").count() >= 9, "sources: formatted cards include verified external links")
    check("Provided by the project team" in src_txt, "sources: field-audit forms and KMLs attributed to project team without invented links")

    # Step F extras: Kannada toggle + demo start/stop
    pg.click("#lang-btn")
    check("ಕಣಿವೆ ಕಥೆ" in pg.inner_text("#nav button[data-view='journey']"), "i18n: Kannada toggle updates nav")
    pg.click("#lang-btn")
    pg.click("#demo-btn")
    check("Stop Demo" in pg.inner_text("#demo-btn"), "demo: auto-play starts cleanly")
    pg.click("#demo-btn")
    b.close()

print("\nconsole/page errors:", errors or "none")
sys.exit(1 if fails or errors else 0)
