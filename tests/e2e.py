"""Headless-browser verification for JalaDrishti against web/data/.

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

    # Start here (default screen)
    start_txt = pg.inner_text("#panel")
    check("Is my area at risk of flooding?" in start_txt, "start: opens directly to Start here screen")
    check(pg.locator("#first-tip").is_visible(), "start: first-visit tip visible with close button")
    pg.click("#first-tip-close")
    check(not pg.locator("#first-tip").is_visible(), "start: first-visit tip dismisses cleanly")
    pg.click(".chip-btn[data-quick='0']")
    pg.wait_for_selector(".start-result", timeout=5000)
    res_txt = pg.inner_text(".start-result")
    check("Why we say this" in res_txt and "What you can do" in res_txt and "1533" in res_txt, "start: 1-tap area check renders risk card, reasons and 1533 advice")
    pg.fill("#start-search", "Rajajinagar")
    pg.wait_for_selector("#start-search-res li[data-idx]", timeout=5000)
    pg.click("#start-search-res li[data-idx] >> nth=0")
    check("Rajajinagar" in pg.inner_text(".start-result"), "start: inline search updates result card")

    # Map options -> hidden layers check
    nlay = pg.evaluate("document.querySelectorAll('#layer-panel .lrow[data-id]:not(.off)').length")
    check(nlay >= 14, f"layers: all Vrishabhavati layers loaded inside Map options ({nlay})")
    has_clutter = pg.evaluate("Boolean(document.querySelector(\"#layer-panel .lrow[data-id='parks'], #layer-panel .lrow[data-id='ecosensitive'], #layer-panel .lrow[data-id='worldcover']\"))")
    check(not has_clutter, "layers: low-value clutter layers removed")

    # The Story (6 chapters)
    pg.click("#nav button[data-view='journey']")
    pg.wait_for_selector("#yr", timeout=5000)
    check("Chapter 1 of 6" in pg.inner_text("#ch-counter") and "Why it matters to you:" in pg.inner_text("#panel"), "story ch1: shows Chapter 1 of 6 and Why-it-matters box")
    check("1,077" in pg.inner_text("#panel") and pg.locator("#play").count() == 0, "story ch1: shows 1,077 mm average without old Play animation")
    check("315" in pg.inner_text("#yr-mo-note"), "story ch1: shows May 2025 peak month (315.0 mm)")
    pg.fill("#yr", "1950")
    pg.dispatch_event("#yr", "input")
    check("1950:" in pg.inner_text("#yr-label"), "story ch1: slider updates year label to 1950")

    pg.click("#next")
    pg.wait_for_selector("#ch-body .legend-box")
    check("Chapter 2 of 6" in pg.inner_text("#ch-counter") and pg.locator("#north-arrow").is_visible(), "story ch2: large Next button advances & North arrow visible")
    check(pg.evaluate("!!jala.map.getSource('valley-divides-src')"), "story ch2: watershed border lines rendered")

    pg.click("#next")
    pg.wait_for_selector("#st-depth")
    check("Lost lakes could have held about" in pg.inner_text("#st-lost-headline"), "story ch3: shows lost-lake storage KPI")
    check("135 litres per person a day" in pg.inner_text("#st-sdg"), "story ch3: shows plain-language sustainability people-days")

    pg.click("#next")
    pg.wait_for_selector("#jplay")
    check(pg.evaluate("!!jala.map.getSource('droplet') && !!jala.map.getSource('journey-net') && !!jala.map.getSource('journey-path')"), "story ch4: smoothed river net, droplet and path sources exist")
    check("Peenya" in pg.inner_text("#stopcard") and "Why we stop here:" in pg.inner_text("#stopcard"), "story ch4: starts at headwaters with plain stop card")
    pg.click("#jnext")
    check("Rajajinagar" in pg.inner_text("#stopcard"), "story ch4: stop 2 steps to Rajajinagar")
    pg.click("#jsea")
    check("Bay of Bengal" in pg.inner_text("#stopcard") and "Cauvery confluence" in pg.inner_text("#stopcard"), "story ch4: sea route card shows waypoints")
    check(pg.evaluate("jala.map.getSource('sea-route')._data.features[0].geometry.coordinates.length > 1"), "story ch4: continuous sea route drawn")

    pg.click("#next")
    pg.wait_for_selector("#ch-body table")
    check(pg.evaluate("!jala.map.getSource('droplet') && !jala.map.getSource('sea-route') && !jala.map.getSource('journey-net')"), "story ch5: ch4 overlays cleaned up")
    check("25" in pg.inner_text("#ch-body"), "story ch5: shows 25 known flood spots inside valley")

    pg.click("#next")
    pg.wait_for_selector("#ch-body .legend-box")
    check(pg.evaluate("!!jala.map.getSource('matched-wards-src')"), "story ch6: 24 drain-matched wards highlighted")

    # Explore the map
    pg.click("#nav button[data-view='explorer']")
    pg.wait_for_selector("#lens-bar", state="attached")
    pg.click(".lens-btn[data-lens='lakes']")
    check("69 lakes alive today" in pg.inner_text("#lens-desc"), "explorer: preset lens updates layers and plain explanation")
    check(pg.locator("#map-legend").is_visible(), "legend: reusable map legend visible")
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
    nearest_txt = pg.inner_text("#nearest-box")
    check("The nearest lake is" in nearest_txt and "The nearest known flood spot is" in nearest_txt, "explorer: click reports plain nearest lake & flood spot sentence")

    # Rain & Complaints
    pg.click("#nav button[data-view='review']")
    pg.wait_for_selector("#c-gmonth", timeout=5000)
    rev_txt = pg.inner_text("#panel")
    check("What am I looking at?" in rev_txt and "El Niño" in rev_txt, "review: opens with What-am-I-looking-at box and ENSO chart")
    check("6,352" in rev_txt and ("1,26,974" in rev_txt or "126,974" in rev_txt), "review: displays observed city & water complaint totals")

    # What if it rains?
    pg.click("#nav button[data-view='cascade']")
    pg.wait_for_selector(".preset-btn", timeout=5000)
    sim_txt = pg.inner_text("#c-out")
    check("Kengeri" in sim_txt and "times" in sim_txt and "High risk" in sim_txt, "rain: plain-language summary shown first")
    check("What should we fix first?" in sim_txt and pg.locator("#c-out .fix-item input[data-fix]").count() >= 5, "rain: numbered Top 10 fixes with toggles")
    pg.click(".preset-btn[data-mm='160']")
    check("extreme storm" in pg.inner_text("#c-plain-summary").lower(), "rain: preset button switches scenario to extreme storm")
    pg.select_option("#c-block", str(rv[0]["properties"]["id"]))
    check("Blocked drain impact:" in pg.inner_text("#c-out") and pg.evaluate("jala.map.getSource('cascade-hops')._data.features.length >= 1"), "rain: blockage highlights downstream neighbourhoods & hops")
    pg.click("#c-out input[data-fix] >> nth=0")
    check("Fixes tested (1):" in pg.inner_text("#c-out"), "rain: toggling fix shows stress reduction")
    pg.click("#c-out details > summary")
    det_txt = pg.inner_text("#c-out details")
    det_tbl = pg.inner_text("#c-out details table")
    check("ML" in det_txt and "m³/s" in det_txt and "(100)" not in det_tbl and "100/100" not in det_tbl, "rain: technical details disclose ML/m3s cleanly")
    pg.click("#c-forecast-btn")
    pg.wait_for_selector("#c-forecast-box .notice", timeout=5000)
    check("Forecast " in pg.inner_text("#c-forecast-box") or "unavailable" in pg.inner_text("#c-forecast-box"), "rain: forecast button handles offline/live mode")

    # About the data
    pg.click("#nav button[data-view='sources']")
    pg.wait_for_selector("#panel .source-card", timeout=5000)
    src_txt = pg.inner_text("#panel")
    check("What am I looking at?" in src_txt and "Honest check:" in src_txt, "about: opens with plain honesty summary")
    pg.click("#panel details >> nth=0 >> summary")
    open_src_txt = pg.inner_text("#panel")
    check("Local waterlogging risk" in open_src_txt and "Routed conveyance index" in open_src_txt and "May–Jun onset" in open_src_txt, "about: researcher drawer compares local vs routed across Jan-Jun & May-Jun")
    check("Did the local index validate? No" in open_src_txt, "about: states plainly that local index did not validate")
    val_json = json.loads((DATA_DIR / "validation.json").read_text(encoding="utf-8"))
    gv_json = val_json["grievance_validation"]
    check(all(k in gv_json["local_waterlogging_index"] for k in ("all_jan_jun", "monsoon_may_jun")) and all(k in gv_json["routed_conveyance_index"] for k in ("all_jan_jun", "monsoon_may_jun")), "data: validation.json intact with local & routed variants")
    wards_feats = json.loads((DATA_DIR / "wards.geojson").read_text(encoding="utf-8"))["features"]
    check(all("local_risk_index" in f["properties"] for f in wards_feats), "data: all wards keep local_risk_index")
    check(pg.locator("#panel .source-card a[rel='noopener noreferrer']").count() >= 9, "about: dataset cards include external links")

    # Kannada toggle & Quick tour
    pg.click("#lang-btn")
    check("ಇಲ್ಲಿ ಪ್ರಾರಂಭಿಸಿ" in pg.inner_text("#nav button[data-view='start']") and "ಕಣಿವೆ ಕಥೆ" in pg.inner_text("#nav button[data-view='journey']"), "i18n: Kannada toggle translates Start here & Story nav")
    pg.click("#lang-btn")
    pg.click("#demo-btn")
    check("Stop tour" in pg.inner_text("#demo-btn"), "tour: auto-play starts cleanly")
    pg.click("#demo-btn")

    # Mobile 360px layout, legend collapse, touch targets, zero horizontal overflow
    mpg = b.new_page(viewport={"width": 360, "height": 740})
    mpg.route("**/*", route)
    mpg.on("pageerror", lambda e: errors.append(str(e)))
    mpg.goto("http://127.0.0.1:8766/index.html#debug")
    mpg.wait_for_function("window.jala && window.jala.map.loaded()", timeout=20000)
    overflow = mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
    btn_ok = mpg.evaluate("Array.from(document.querySelectorAll('#nav button')).every(b => b.getBoundingClientRect().height >= 44)")
    leg_collapsed = mpg.evaluate("document.querySelector('#leg-toggle')?.getAttribute('aria-expanded') === 'false'")
    check(not overflow, "mobile 360px: zero horizontal page overflow")
    check(btn_ok, "mobile 360px: all nav buttons >= 44px touch target")
    check(leg_collapsed, "mobile 360px: map legend collapsed by default")
    b.close()

print("\nconsole/page errors:", errors or "none")
sys.exit(1 if fails or errors else 0)
