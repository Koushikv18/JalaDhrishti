"""Headless-browser smoke test for the web app, with no internet needed.

* CDN scripts/styles are served from a local npm install (npm registry is reachable where the
  real CDNs are not), the base-map style is replaced by a blank one, and web/data/ map layers are
  replaced by the SYNTHETIC fixtures from make_fixtures.py. Nothing here is real data.
* rain_summary.json is the real file from web/data/.
Usage: python tests/e2e.py   (needs: playwright + chromium, npm)
"""
import json, subprocess, sys, threading, http.server, functools, mimetypes, os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
VEND = Path("/tmp/jala-vendor/node_modules"); FIX = Path("/tmp/jala-fixtures")
if not VEND.exists():
    Path(VEND.parent).mkdir(parents=True, exist_ok=True)
    subprocess.run(["npm", "install", "--prefix", str(VEND.parent), "maplibre-gl@4.7.1", "chart.js@4.4.1"], check=True)
subprocess.run([sys.executable, str(ROOT / "tests/make_fixtures.py"), str(FIX)], check=True, stdout=subprocess.DEVNULL)

H = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(ROOT / "web"))
H.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), H); threading.Thread(target=srv.serve_forever, daemon=True).start()

BLANK = {"version": 8, "sources": {}, "layers": [{"id": "bg", "type": "background", "paint": {"background-color": "#e8efe6"}}]}
def route(r):
    u = r.request.url
    if "maplibre-gl.js" in u: return r.fulfill(path=str(VEND / "maplibre-gl/dist/maplibre-gl.js"), content_type="application/javascript")
    if "maplibre-gl.css" in u: return r.fulfill(path=str(VEND / "maplibre-gl/dist/maplibre-gl.css"), content_type="text/css")
    if "chart.umd" in u: return r.fulfill(path=str(VEND / "chart.js/dist/chart.umd.js"), content_type="application/javascript")
    if "openfreemap" in u: return r.fulfill(json=BLANK)
    if "127.0.0.1" not in u: return r.abort()
    name = u.split("/data/")[-1].split("?")[0] if "/data/" in u else None
    if name and (FIX / name).exists(): return r.fulfill(path=str(FIX / name), content_type="application/json")
    r.continue_()

fails, errors = [], []
def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok: fails.append(msg)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 1300, "height": 800}); pg.route("**/*", route)
    pg.on("pageerror", lambda e: errors.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(m.text))
    pg.goto("http://127.0.0.1:8765/index.html#debug"); pg.wait_for_selector("#layer-panel .lrow[data-id]", state="attached", timeout=20000)
    pg.wait_for_function("window.jala && window.jala.map.loaded()", timeout=20000)
    nlay = pg.evaluate("document.querySelectorAll('#layer-panel .lrow[data-id]:not(.off)').length")
    check(nlay >= 6, f"layers with data are enabled in the layer panel ({nlay})")

    # --- Chapter 4: droplet journey
    pg.click(".steps button[data-k='3']"); pg.wait_for_selector("#jplay")
    check(pg.evaluate("!!jala.map.getSource('droplet') && !!jala.map.getSource('journey-path')"), "ch4: droplet and path sources exist")
    check("Headwaters" in pg.inner_text("#stopcard"), "ch4: starts at the headwaters stop")
    pg.click("#jplay"); pg.wait_for_function("document.querySelector('#stopcard').innerText.includes('Hidkal')", timeout=15000)
    check("63.4% full" in pg.inner_text("#stopcard"), "ch4: Hidkal card shows the reservoir fill")
    pg.wait_for_function("document.querySelector('#stopcard').innerText.includes('Lolsur') && document.querySelector('#stopcard').innerText.includes('41.7')", timeout=15000)
    check(True, "ch4: Gokak card shows measured mean flow")
    pg.screenshot(path="/tmp/ch4.png")
    pg.click("#jplay")  # pause
    pg.click("#jsea"); check("Bay of Bengal" in pg.inner_text("#stopcard"), "ch4: route-to-the-sea card")
    check(pg.evaluate("jala.map.getSource('sea-route')._data.features[0].geometry.coordinates.length > 1"), "ch4: sea route drawn")

    # --- Chapter 5: time-lapse
    pg.click(".steps button[data-k='4']"); pg.wait_for_selector("#gw-yr")
    check(pg.evaluate("!jala.map.getSource('droplet') && !jala.map.getSource('sea-route')"), "ch5: ch4 overlays removed on leaving")
    check("2025" in pg.inner_text("#gw-label"), "ch5: opens on the latest year")
    pg.fill("#gw-yr", "2005"); pg.dispatch_event("#gw-yr", "input")
    check("2005" in pg.inner_text("#gw-label"), "ch5: slider updates the year label")
    d = pg.evaluate("jala.map.getSource('gw-lapse')._data.features.filter(f=>f.properties.depth!=null).length")
    check(d > 5, f"ch5: wells carry depths for the chosen year ({d})")
    pg.click("#gw-play"); pg.wait_for_timeout(1300)
    check(int(pg.input_value("#gw-yr")) != 2005, "ch5: play advances the year")
    pg.click("#gw-play"); pg.screenshot(path="/tmp/ch5.png")

    # --- Explorer: click a river reach, then a watershed
    pg.click("#nav button[data-view='explorer']"); pg.wait_for_selector("#detail", state="attached")
    rv = json.loads((FIX / "rivers.geojson").read_text())["features"]
    f = next(f for f in rv if f["properties"]["ord"] == 2)   # a tributary reach
    mid = f["geometry"]["coordinates"]; pt = [(mid[0][0] + mid[1][0]) / 2, (mid[0][1] + mid[1][1]) / 2]
    pg.wait_for_function("jala.map.loaded()", timeout=10000)
    pg.evaluate("(p) => jala.map.jumpTo({center: p, zoom: 10})", pt)
    pg.wait_for_function("jala.map.loaded()", timeout=10000)
    xy = pg.evaluate("(p) => { const q = jala.map.project(p); return [q.x, q.y]; }", pt)
    box = pg.locator("#map").bounding_box()
    pg.mouse.click(box["x"] + xy[0], box["y"] + xy[1]); pg.wait_for_selector("#detail .swatch", timeout=5000)
    pg.wait_for_function("jala.map.getSource('trace-up')._data.features.length > 0 && jala.map.getSource('trace-down')._data.features.length > 0", timeout=5000)
    check(True, "explorer: river click draws upstream (amber) and downstream (red) traces")
    check("weighted area" in pg.inner_text("#detail"), "explorer: reach panel shows weighted upstream statistics")
    pg.screenshot(path="/tmp/explorer-reach.png")
    pg.click("#layers-btn"); pg.check("#layer-panel .lrow[data-id='watersheds'] input[type=checkbox]")
    pg.uncheck("#layer-panel .lrow[data-id='rivers'] input[type=checkbox]"); pg.click("#layers-btn")
    pg.evaluate("jala.map.jumpTo({center: [74.9, 16.1], zoom: 8})"); pg.wait_for_function("jala.map.loaded()", timeout=10000)
    c = pg.evaluate("(() => { const p = jala.map.project([75.5, 15.85]); return [p.x, p.y]; })()")
    pg.mouse.click(box["x"] + c[0], box["y"] + c[1]); pg.wait_for_selector("#incl-up", timeout=5000)
    n1 = pg.evaluate("jala.map.getSource('sel-ws')._data.features.length")
    pg.check("#incl-up"); pg.wait_for_function(f"jala.map.getSource('sel-ws')._data.features.length > {n1}", timeout=5000)
    check(True, "explorer: 'include everything upstream' extends the watershed selection")
    pg.click("#nav button[data-view='review']")
    check(pg.evaluate("jala.map.getSource('trace-up')._data.features.length === 0"), "explorer: traces cleared when leaving the view")
    b.close()

print("\nconsole/page errors:", errors or "none")
sys.exit(1 if fails or errors else 0)
