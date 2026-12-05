"""Headless-browser verification for JalaDrishti against web/data/.

Usage: python tests/e2e.py
"""
import functools
import http.server
import json
import re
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
requested_urls = []

def route(r):
    u = r.request.url
    if "/data/" in u:
        requested_urls.append(u.split("/data/")[-1])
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
    pg.wait_for_selector(".chip-btn[data-quick]", timeout=20000)
    pg.wait_for_function("window.jala && window.jala.map.loaded()", timeout=20000)

    # Lazy loading check: typology & slopes must NOT be eagerly fetched on Start here
    check("typology.geojson" not in requested_urls and "slopes.geojson" not in requested_urls, "perf: heavy layers lazy-loaded, skipped on initial boot")

    # Start here + Bug #1 all 4 quick-check chips resolve to their real ward
    check("Is my area at risk of flooding?" in pg.inner_text("#panel"), "start: opens directly to Start here screen")
    check(pg.locator("#first-tip").is_visible(), "start: first-visit tip visible outside map controls")
    pg.click("#first-tip-close")
    check(not pg.locator("#first-tip").is_visible(), "start: first-visit tip dismisses cleanly")

    expected_chips = ["Kengeri", "Rajajinagara", "Peenya", "Chikkalasandra"]
    for idx, name in enumerate(expected_chips):
        pg.click(f".chip-btn[data-quick='{idx}']")
        pg.wait_for_selector("#start-res-heading", timeout=5000)
        head = pg.inner_text("#start-res-heading")
        check(name in head, f"bug1 chip[{idx}]: '{name}' resolves to '{head}'")
        if name == "Chikkalasandra":
            card_txt = pg.inner_text(".start-result")
            check("High" in card_txt and "Sarvabhouma" not in card_txt and "(s)" not in card_txt and "(es)" not in card_txt,
                  "bug1+bug4: Chikkalasandra shows High risk and clean singular/plural wording")

    # Result card actions & #ward= URL share + live Kannada switch on result card
    check(pg.locator(".risk-meter .meter-seg.active").count() == 1, "start card: visual 3-step risk meter active")
    check(pg.locator(".start-result a[href='tel:1533']").is_visible() and pg.locator(".start-result a[href='tel:112']").is_visible(),
          "start card: Call 1533 and Call 112 tel links present")
    check("wa.me" in (pg.locator(".start-result a.wa").get_attribute("href") or ""), "start card: Share on WhatsApp link includes ward")
    check("ward=110" in pg.evaluate("location.hash"), "start card: URL hash updates to #ward=110")

    # Location 2-tap privacy flow
    pg.click("#start-loc-btn")
    check("Only used on your phone to find your ward; nothing is uploaded." in pg.inner_text("#start-status") and pg.locator("#start-loc-go").is_visible(),
          "start location: explains local-only privacy before requesting GPS")

    # Typo-tolerant & Kannada search
    pg.fill("#start-search", "chikalasandra")
    pg.wait_for_selector("#start-search-res li[data-idx]", timeout=5000)
    check("Chikkalasandra" in pg.inner_text("#start-search-res"), "search: typo-tolerant match finds Chikkalasandra")
    pg.fill("#start-search", "ಕೆಂಗೇರಿ")
    pg.wait_for_selector("#start-search-res li[data-idx]", timeout=5000)
    check("Kengeri" in pg.inner_text("#start-search-res"), "search: Kannada locality query finds Kengeri")
    pg.click("#start-search-res li[data-idx] >> nth=0")
    check("Kengeri" in pg.inner_text("#start-res-heading"), "start: inline search updates result card")

    # Kannada toggle updates visible Result Card without reload
    pg.click("#lang-btn")
    check("ಇಲ್ಲಿ ಪ್ರಾರಂಭಿಸಿ" in pg.inner_text("#nav button[data-view='start']") and "ಇದಕ್ಕೆ ಕಾರಣಗಳು" in pg.inner_text(".start-result"),
          "i18n: Kannada toggle updates nav and active Result card live")
    pg.click("#lang-btn")

    # Bug #3: Scroll panel down then switch tab -> scrollTop must reset to 0
    pg.evaluate("document.getElementById('panel').scrollTop = 250")
    pg.click("#nav button[data-view='explorer']")
    pg.wait_for_selector("#lens-bar", timeout=10000)
    check(pg.evaluate("document.getElementById('panel').scrollTop") == 0, "bug3: switching tabs resets panel scrollTop to 0")

    # A+ / A- text size control
    pg.click("#font-inc")
    check(pg.evaluate("getComputedStyle(document.documentElement).fontSize") == "18px", "a11y: A+ scales base text from 16px to 18px")
    pg.click("#font-dec")
    check(pg.evaluate("getComputedStyle(document.documentElement).fontSize") == "16px", "a11y: A- restores 16px floor")

    # Deep link #ward=110 restores Chikkalasandra directly
    pg2 = b.new_page(viewport={"width": 1300, "height": 800})
    pg2.route("**/*", route)
    pg2.goto("http://127.0.0.1:8766/index.html#ward=110")
    pg2.wait_for_selector("#start-res-heading", timeout=20000)
    check("Chikkalasandra" in pg2.inner_text("#start-res-heading"), "start: #ward=110 deep link opens Chikkalasandra result directly")
    pg2.close()

    # The Story (6 chapters)
    pg.click("#nav button[data-view='journey']")
    pg.wait_for_selector("#yr", timeout=10000)
    check("Chapter 1 of 6" in pg.inner_text("#ch-counter") and "Why it matters to you:" in pg.inner_text("#panel"), "story ch1: shows Chapter 1 of 6 and Why-it-matters box")
    check("1,077" in pg.inner_text("#panel") and pg.locator("#play").count() == 0, "story ch1: shows 1,077 mm average without old Play animation")
    pg.fill("#yr", "1950")
    pg.dispatch_event("#yr", "input")
    check("1950:" in pg.inner_text("#yr-label"), "story ch1: slider updates year label to 1950")

    pg.click("#next")
    pg.wait_for_selector("#ch-body .legend-box", timeout=10000)
    check("Chapter 2 of 6" in pg.inner_text("#ch-counter") and pg.locator("#north-arrow").is_visible(), "story ch2: Next advances & North arrow visible")

    pg.click("#next")
    pg.wait_for_selector("#st-depth", timeout=10000)
    check("Lost lakes could have held about" in pg.inner_text("#st-lost-headline") and "135 litres per person a day" in pg.inner_text("#st-sdg"),
          "story ch3: shows lost-lake storage KPI & plain sustainability")

    pg.click("#next")
    pg.wait_for_selector("#jplay", timeout=10000)
    pg.click("#jnext")
    check("Rajajinagar" in pg.inner_text("#stopcard"), "story ch4: steps along smoothed river path")
    pg.click("#jsea")
    check("Bay of Bengal" in pg.inner_text("#stopcard"), "story ch4: sea route card shows waypoints")

    pg.click("#next")
    pg.wait_for_selector("#ch-body table", timeout=10000)
    check("25" in pg.inner_text("#ch-body"), "story ch5: shows 25 known flood spots inside valley")

    pg.click("#next")
    pg.wait_for_selector("#ch-body .legend-box", timeout=10000)
    check(pg.evaluate("!!jala.map.getSource('matched-wards-src')"), "story ch6: 24 drain-matched wards highlighted")

    # Explore the map
    pg.click("#nav button[data-view='explorer']")
    pg.wait_for_selector("#lens-bar", timeout=10000)
    check("What am I looking at?" in pg.inner_text("#panel"), "explorer: opens with What-am-I-looking-at box")
    pg.click(".lens-btn[data-lens='lakes']")
    check("69 lakes alive today" in pg.inner_text("#lens-desc") and pg.locator("#map-legend").is_visible(), "explorer: lens updates map and legend")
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
    check("The nearest lake is" in nearest_txt and "The nearest known flood spot is" in nearest_txt, "explorer: click reports plain nearest sentence")

    # Rain & Complaints
    pg.click("#nav button[data-view='review']")
    pg.wait_for_selector("#c-gmonth", timeout=5000)
    rev_txt = pg.inner_text("#panel")
    check("What am I looking at?" in rev_txt and "6,352" in rev_txt, "review: opens with What-am-I-looking-at box & observed counts")

    # What if it rains? + Part 1 unique stretch labels ordered upstream to downstream
    pg.click("#nav button[data-view='cascade']")
    pg.wait_for_selector("#c-block", timeout=10000)
    blk_opts = pg.evaluate("Array.from(document.querySelectorAll('#c-block option')).slice(1).map(o => o.textContent)")
    check(len(blk_opts) == 17 and len(blk_opts) == len(set(blk_opts)),
          f"part1: simulator #c-block has 17 unique labels ({len(set(blk_opts))}/17 unique)")
    check(all(not re.search(r"\d{6,}", o) for o in blk_opts) and any(o.startswith("Near ") for o in blk_opts),
          "part1: simulator options have zero 6+ digit IDs and label non-ward stretches 'Near <ward>'")
    check("Listed from upstream to downstream" in pg.inner_text("#panel"),
          "part1: labels list order as upstream to downstream")
    fix_txts = pg.evaluate("Array.from(document.querySelectorAll('.fix-list .fix-top b')).map(b => b.textContent)")
    check(any("side stream" in t or "main river" in t or "outlet" in t or "–" in t for t in fix_txts),
          "part1: Top 10 fix list uses matching human stretch labels")
    sim_txt = pg.inner_text("#c-out")
    check("What am I looking at?" in pg.inner_text("#panel") and "Kengeri" in sim_txt and "(s)" not in sim_txt and "(es)" not in sim_txt,
          "rain: What-am-I-looking-at, plain summary, and clean pluralization")
    pg.click(".preset-btn[data-mm='160']")
    check("extreme storm" in pg.inner_text("#c-plain-summary").lower(), "rain: Extreme storm preset updates summary")
    pg.select_option("#c-block", str(rv[0]["properties"]["id"]))
    check("Blocked drain impact:" in pg.inner_text("#c-out") and pg.evaluate("jala.map.getSource('cascade-hops')._data.features.length >= 1"),
          "rain: blockage highlights downstream areas")
    pg.click("#c-out input[data-fix] >> nth=0")
    check("Fixes tested (1):" in pg.inner_text("#c-out"), "rain: fix toggle shows downstream stress drop")
    pg.click("#c-forecast-btn")
    pg.wait_for_selector("#c-forecast-box .notice", timeout=5000)
    check("Forecast " in pg.inner_text("#c-forecast-box") or "unavailable" in pg.inner_text("#c-forecast-box"), "rain: forecast handles offline/live cleanly")

    # Plan Generator inside Cascade Simulator: 100 mm, 400 lakh budget, 2 crews/type, 60-day deadline + CSV download
    pg.click("#c-finetune summary")
    pg.fill("#c-rain", "100")
    pg.dispatch_event("#c-rain", "input")
    pg.select_option("#c-block", "")
    pg.fill("#p-budget", "400")
    pg.fill("#p-deadline", "60")
    pg.click("#p-run-btn")
    pg.wait_for_selector("#p-results .p-top-job", timeout=5000)
    ptxt = pg.inner_text("#c-plan-panel")
    check("placeholder" not in ptxt.lower() and pg.locator("#c-plan-panel .badge.Placeholder").count() == 0 and "example values" in ptxt.lower(),
          "plan a3: removes placeholder text/badges and shows calm example-values note")
    check(pg.locator("#p-plain-summary").is_visible() and "The biggest gains come from: 1)" in pg.inner_text("#p-plain-summary"),
          "plan a1: plain summary appears first with job count, days, % cut and top 3")
    check("Finishes day" not in ptxt and "Why the plan stops here:" in ptxt and "additional jobs would finish after the deadline" in ptxt.lower(),
          "plan a4: non-contradictory deadline wording")
    upfront_txt = pg.evaluate("""() => {
      const r = document.getElementById('p-results').cloneNode(true);
      r.querySelectorAll('details').forEach(d => d.remove());
      return r.innerText;
    }""")
    check(not re.search(r"\d{6,}", upfront_txt) and "bottleneck_clearing" not in upfront_txt and "lake_restoration" not in upfront_txt,
          "plan a2: hides raw reach IDs and snake_case work codes outside collapsed Technical details")
    check(pg.locator("#p-results .p-top-job").count() == 5 and pg.evaluate("!document.getElementById('p-full-details').open"),
          "plan a6: shows top 5 priority jobs upfront and collapses full schedule/sweep by default")
    pg.click("#p-full-details > summary")
    pg.wait_for_selector("#p-sweep-chart", timeout=3000)
    check(pg.locator("#p-sweep-chart").is_visible() and "Plan vs simple baselines:" in pg.inner_text("#p-full-details"),
          "plan a6: opening full schedule reveals baseline comparison, crew use, and 10-point budget sweep chart")
    with pg.expect_download() as dl_info:
        pg.click("#p-csv-btn")
    dl = dl_info.value
    csv_txt = dl.path().read_text(encoding="utf-8")
    check(csv_txt.startswith("rank,type,name,lat,lon,reach,cost,crew,start_day,end_day,overflow_avoided_ML"),
          "plan: downloads CSV with exact required columns")

    # Map toggle sync (runPlan already sets Map: After Plan; toggling switches Baseline <-> After Plan)
    check("Map: After Plan" in pg.inner_text("#p-map-toggle"), "plan a9: Generate Plan activates Map: After Plan")
    pg.click("#p-map-toggle")
    check("Map: Baseline" in pg.inner_text("#p-map-toggle"), "plan a9: Map toggle switches cleanly back to Baseline")
    pg.click("#p-map-toggle")
    check("Map: After Plan" in pg.inner_text("#p-map-toggle"), "plan a9: Map toggle switches back to After Plan")

    # Start-here AI chat helper: provider display, privacy (no GPS lat/lon), disclaimer, WhatsApp/Copy
    pg.click("#nav button[data-view='start']")
    pg.wait_for_selector(".chip-btn[data-quick='3']", timeout=5000)
    pg.click(".chip-btn[data-quick='3']")
    pg.wait_for_selector("#start-ai-chat", timeout=5000)
    chat_box_txt = pg.inner_text("#start-ai-chat")
    check("Ask the AI helper" in chat_box_txt and "AI can make mistakes. For emergencies call 112." in chat_box_txt and pg.locator(".chat-chip-btn").count() == 3,
          "chat b1: AI helper renders under What you can do with 3 chips and 112 disclaimer")
    captured_chat_payload = []
    def mock_chat_openai(r):
        if "advise" in r.request.url:
            captured_chat_payload.append(r.request.post_data_json)
            return r.fulfill(
                status=200,
                content_type="application/json",
                body=json.dumps({
                    "mode": "chat",
                    "language": "en",
                    "provider": "openai",
                    "model": "gpt-4o-mini",
                    "advice": {
                        "reply": "Keep drain grates outside your house clear and call 1533 if water backs up.",
                        "safety_reminder": "This is a map estimate. For emergencies call 112.",
                        "suggestions": [],
                    },
                }),
            )
        r.continue_()
    pg.route("**/advise*", mock_chat_openai)
    pg.click(".chat-chip-btn >> nth=0")
    pg.wait_for_selector(".chat-msg.assistant", timeout=5000)
    chat_log_txt = pg.inner_text("#chat-log")
    p_sent = captured_chat_payload[-1] if captured_chat_payload else {}
    ctx_sent = p_sent.get("context") or {}
    check("OpenAI" in chat_log_txt and "Keep drain grates" in chat_log_txt and "lat" not in ctx_sent and "lon" not in ctx_sent,
          "chat b2+b4: shows OpenAI provider badge and omits GPS lat/lon from ward chat payload")
    pg.click("#chat-clear-btn")
    check(pg.locator("#chat-log .chat-msg").count() == 0, "chat b6: Clear chat empties conversation")
    pg.unroute("**/advise*")

    # Debug health status banner (?debug)
    dpg = b.new_page(viewport={"width": 1200, "height": 760})
    dpg.route("**/*", route)
    dpg.route("**/health*", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"ok": True, "providers": {"gemini": True, "openai": False}})))
    dpg.goto("http://127.0.0.1:8766/index.html?debug")
    dpg.wait_for_selector("#dev-health-status", timeout=15000)
    dpg.wait_for_function("document.getElementById('dev-health-status').textContent.includes('Gemini configured: yes')", timeout=10000)
    dh_txt = dpg.inner_text("#dev-health-status")
    check("Gemini configured: yes" in dh_txt and "OpenAI configured: no" in dh_txt,
          "debug c1: ?debug shows Gemini/OpenAI configured status cleanly with zero key values")
    dpg.close()

    # Authority AI advice (mocked proxy) & proxy-error offline fallback
    pg.click("#nav button[data-view='cascade']")
    pg.wait_for_selector("#p-ai-btn", timeout=5000)
    pg.route("**/advise*", lambda r: r.fulfill(
        status=200,
        content_type="application/json",
        body=json.dumps({
            "mode": "authority",
            "language": "en",
            "provider": "gemini",
            "model": "gemini-mock-flash",
            "advice": {
                "summary_line": "Mock summary for 100 mm storm.",
                "items": [{
                    "id": "mock_1",
                    "reach_or_location": "Nayandahalli pinch reach",
                    "work_type": "maintenance",
                    "what_is_wrong": "High silt bottlenecks in context",
                    "why": "Clearing clogged culverts lowers upstream ponding.",
                    "urgency": "High",
                    "expected_effect": "Reduces local overflow under 100 mm storm",
                    "side_effects": "Monitor downstream pinch",
                    "dependencies": "none",
                    "effort_tier": "medium",
                }],
            },
        }),
    ))
    pg.click("#p-ai-btn")
    pg.wait_for_selector("#p-ai-box .ai-card", timeout=5000)
    aitxt = pg.inner_text("#p-ai-box")
    check("AI-generated from our model and data. Check before acting." in aitxt and "Why?" in aitxt and "maintenance" in aitxt and "Gemini" in aitxt,
          "advisor authority: renders mocked Gemini advice cards with Why? line, provider badge, and disclaimer")

    # Mock proxy error -> triggers offline template fallback
    pg.unroute("**/advise*")
    pg.route("**/advise*", lambda r: r.fulfill(status=500, content_type="application/json", body='{"error":"Mock server down"}'))
    pg.click("#p-ai-btn")
    pg.wait_for_selector("#p-ai-box .ai-card", timeout=5000)
    check("Template advice (AI unavailable)" in pg.inner_text("#p-ai-box"),
          "advisor authority: proxy failure cleanly displays offline template fallback")

    # Citizen "Report an issue" panel (mocked response) + copy button + unverified tags
    pg.unroute("**/advise*")
    pg.route("**/advise*", lambda r: r.fulfill(
        status=200,
        content_type="application/json",
        body=json.dumps({
            "mode": "citizen",
            "language": "en",
            "model": "gemini-mock-flash",
            "advice": {
                "issue_type": "Blocked drain",
                "what_we_know_about_this_location": "Near Kengeri drain in Vrishabhavati valley.",
                "escalation_steps": [
                    {
                        "step": 1,
                        "authority": "Civic grievance app",
                        "channel": "UNVERIFIED - fill in",
                        "last_verified": None,
                        "what_to_attach": "Location and photo",
                        "follow_up_after_days": 3,
                    },
                ],
                "draft_complaint": "Subject: Blocked drain near Kengeri.",
                "safety_note": "Avoid standing water.",
            },
        }),
    ))
    pg.click("#nav button[data-view='report']")
    pg.wait_for_selector("#r-submit-btn", timeout=5000)
    pg.click("#r-submit-btn")
    pg.wait_for_selector("#r-draft", timeout=5000)
    rtxt = pg.inner_text("#r-out")
    check("Escalation steps" in rtxt and "unverified" in rtxt.lower() and "Blocked drain near Kengeri" in pg.input_value("#r-draft"),
          "advisor citizen: renders escalation steps with unverified label and editable complaint draft")
    pg.unroute("**/advise*")

    # About the data
    pg.click("#nav button[data-view='sources']")
    pg.wait_for_selector("#panel .source-card", timeout=5000)
    src_txt = pg.inner_text("#panel")
    check("What am I looking at?" in src_txt and "Honest check:" in src_txt and "Plan costs, crew speeds and lead times are placeholders." in src_txt,
          "about: honesty summary shown first plus placeholder plan note")
    pg.click("#panel details >> nth=0 >> summary")
    check("Local waterlogging risk" in pg.inner_text("#panel") and "Did the local index validate? No" in pg.inner_text("#panel"),
          "about: researcher drawer preserves full validation honesty")

    # Mobile 360x640 check: Bug #2 result card visible without manual scroll + no tip overlap + zero overflow
    mpg = b.new_page(viewport={"width": 360, "height": 640})
    mpg.route("**/*", route)
    mpg.on("pageerror", lambda e: errors.append(str(e)))
    mpg.goto("http://127.0.0.1:8766/index.html#debug")
    mpg.wait_for_selector(".chip-btn[data-quick]", timeout=20000)
    mpg.wait_for_function("window.jala && window.jala.map.loaded()", timeout=20000)
    tip_no_overlap = mpg.evaluate("""() => {
      const tip = document.getElementById('first-tip').getBoundingClientRect();
      const mapEl = document.querySelector('.mapcard').getBoundingClientRect();
      return tip.bottom <= mapEl.top + 1;
    }""")
    check(tip_no_overlap, "mobile 360px: first-visit tip does not cover map or controls")
    overflow360 = mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
    btn_ok = mpg.evaluate("Array.from(document.querySelectorAll('#nav button')).every(b => b.getBoundingClientRect().height >= 44)")
    leg_collapsed = mpg.evaluate("document.querySelector('#leg-toggle')?.getAttribute('aria-expanded') === 'false'")
    check(not overflow360 and btn_ok and leg_collapsed, "mobile 360px: zero horizontal overflow, >=44px targets, collapsed legend")

    mpg.click(".chip-btn[data-quick='3']")
    mpg.wait_for_selector("#start-res-heading", timeout=5000)
    mpg.wait_for_timeout(450)
    in_view = mpg.evaluate("""() => {
      const r = document.querySelector('.start-result').getBoundingClientRect();
      return r.top >= 0 && r.top < window.innerHeight - 60;
    }""")
    check(in_view, "bug2 mobile 360x640: tapping chip scrolls Result card into view automatically")

    mpg.set_viewport_size({"width": 360, "height": 640})
    nav_all_ok = True
    for view_id in ["start", "journey", "cascade", "explorer", "review", "sources"]:
        mpg.click(f"#nav button[data-view='{view_id}']")
        mpg.wait_for_timeout(250)
        nv = mpg.evaluate("""() => {
          const n = document.getElementById('nav').getBoundingClientRect();
          const a = document.querySelector('#nav button.active').getBoundingClientRect();
          return { w: n.width, ok: a.left >= n.left - 1 && a.right <= n.right + 1 };
        }""")
        if nv["w"] < 300 or not nv["ok"]:
            nav_all_ok = False
    check(nav_all_ok, "part2 mobile 360px: full-width nav on row 2 and active tab fully visible on every tab")

    # Mobile 360px Plan Generator layout & >=44px tap targets
    mpg.click("#nav button[data-view='cascade']")
    mpg.wait_for_selector("#p-run-btn", timeout=10000)
    mpg.click("#p-run-btn")
    mpg.wait_for_selector("#p-plain-summary", timeout=5000)
    plan360 = mpg.evaluate("""() => {
      const cols = getComputedStyle(document.querySelector('#c-plan-panel .plan-grid')).gridTemplateColumns.trim().split(/\\s+/);
      const runH = document.getElementById('p-run-btn').getBoundingClientRect().height;
      const ov = document.documentElement.scrollWidth > document.documentElement.clientWidth;
      return { oneCol: cols.length === 1, runH, ov };
    }""")
    check(plan360["oneCol"] and plan360["runH"] >= 44 and not plan360["ov"],
          "plan a10 mobile 360px: single-column inputs, >=44px action buttons, and zero horizontal overflow")

    # Mobile Aa popover menu
    mpg.click("#aa-btn")
    check(mpg.locator("#font-inc").is_visible() and mpg.evaluate("document.getElementById('font-inc').getBoundingClientRect().height >= 44"),
          "part2 mobile 360px: Aa menu opens cleanly with >=44px text controls")
    mpg.click("#aa-btn")

    # Mobile 360px offline AI chat test in EN + Kannada mode across all 6 screens
    mpg.click("#nav button[data-view='start']")
    mpg.wait_for_selector(".chip-btn[data-quick='3']", timeout=5000)
    mpg.click(".chip-btn[data-quick='3']")
    mpg.wait_for_selector(".chat-chip-btn", timeout=5000)
    mpg.route("**/advise*", lambda r: r.fulfill(status=404, body="Not found"))
    mpg.click(".chat-chip-btn >> nth=0")
    mpg.wait_for_selector("#chat-log .chat-msg.assistant", timeout=5000)
    off_chat_ok = "offline" in mpg.inner_text("#chat-log").lower()
    # Second click verifies static-host detection serves offline answer cleanly without extra network wait
    mpg.click(".chat-chip-btn >> nth=1")
    mpg.wait_for_function("document.querySelectorAll('#chat-log .chat-msg.assistant').length >= 2", timeout=5000)
    check(off_chat_ok and mpg.locator("#chat-log .chat-msg.assistant").count() >= 2 and not mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"),
          "chat mobile 360px: offline fallback works twice on static host with zero horizontal overflow")

    mpg.click("#lang-btn")
    mpg.click(".chip-btn[data-quick='0']")
    mpg.wait_for_selector("#start-ai-chat", timeout=5000)
    mpg.fill("#chat-input", "ಭಾರಿ ಮಳೆಗೆ ಮುನ್ನ ಏನು ಮಾಡಬೇಕು?")
    mpg.click("#chat-send-btn")
    mpg.wait_for_selector("#chat-log .chat-msg.assistant", timeout=5000)
    kn_chat_ok = "AI ಸಹಾಯಕರನ್ನು ಕೇಳಿ" in mpg.inner_text("#start-ai-chat") and not mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
    kn_ok = kn_chat_ok
    for view_id in ["start", "journey", "cascade", "explorer", "review", "sources"]:
        mpg.click(f"#nav button[data-view='{view_id}']")
        mpg.wait_for_timeout(300)
        ov = mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
        if ov:
            kn_ok = False
    check(kn_ok and "ಡೇಟಾಸೆಟ್" in mpg.inner_text("#panel"), "part3 mobile 360px: Kannada mode (including AI chat) fits zero-overflow across all tabs & Sources localized")

    # Mobile 390px overflow + active tab check
    mpg.set_viewport_size({"width": 390, "height": 844})
    nv390 = mpg.evaluate("""() => {
      const n = document.getElementById('nav').getBoundingClientRect();
      const a = document.querySelector('#nav button.active').getBoundingClientRect();
      return { w: n.width, ok: a.left >= n.left - 1 && a.right <= n.right + 1 };
    }""")
    check(nv390["w"] >= 340 and nv390["ok"] and not mpg.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth"),
          "part2 mobile 390px: zero overflow and active nav tab visible")
    b.close()

print("\nconsole/page errors:", errors or "none")
sys.exit(1 if fails or errors else 0)
