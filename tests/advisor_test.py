"""Unit & security tests for Gemini AI advisor context builder, fallback templates, proxy safeguards, and secret hygiene."""
from pathlib import Path
import json
import os
import subprocess

ROOT = Path(__file__).resolve().parent.parent


def run_node_esm(js_body: str) -> dict:
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_body],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def run_node_cjs(js_body: str) -> dict:
    proc = subprocess.run(
        ["node", "-e", js_body],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def test_work_type_rules():
    out = run_node_esm("""
import { classifyWorkType } from './web/js/advisor.js';
console.log(JSON.stringify({
  bneck: classifyWorkType({ bottlenecks: 4, has_audit_data: true }),
  encroach: classifyWorkType({ encroach_dummy: 1, encroached_edge_share: 0.45, bottlenecks: 2 }),
  lake: classifyWorkType({ lost_lake_ha: 5.2, bottlenecks: 0 }),
  cap: classifyWorkType({ overflow_ml: 400, bottlenecks: 0, encroached_edge_share: 0.1, has_audit_data: true }),
  mon: classifyWorkType({ bottlenecks: 0, lost_lake_ha: 0, encroached_edge_share: 0.0, data_confidence: 'low', has_audit_data: false }),
  conn: classifyWorkType({ bottlenecks: 0, connectivity_gap: true }),
}));
""")
    assert out["bneck"] == "maintenance"
    assert out["encroach"] == "encroachment_removal"
    assert out["lake"] == "lake_rejuvenation"
    assert out["cap"] == "capacity_restoration"
    assert out["mon"] == "monitoring"
    assert out["conn"] == "connectivity_repair"


def test_contexts_under_6kb_and_offline_fallback():
    out = run_node_esm("""
import * as fs from 'fs';
import { buildAuthorityContext, buildCitizenContext, MAX_CONTEXT_BYTES } from './web/js/advisor.js';
import { buildOfflineFallback } from './web/js/advisor_fallback.js';

const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));
const dir = JSON.parse(fs.readFileSync('web/data/escalation_directory.json', 'utf8'));
const authCtx = buildAuthorityContext({
  rainMm: 100,
  depthM: 1.0,
  nodes: casc.nodes,
  encroachShareByReach: new Map([[41351251, 0.45]]),
});
const citCtx = buildCitizenContext({
  lat: 12.935,
  lon: 77.527,
  issueType: 'Flooding now',
  floodingNow: true,
  description: 'Water entered junction drain',
  nearest: { ward: '19 - Kengeri', subbasin: 'Vrishabhavati', drain: 'Kengeri Drain (120 m)' },
  directoryEntries: dir.entries,
});

const authFb = buildOfflineFallback({ mode: 'authority', context: authCtx, language: 'en' });
const citFb = buildOfflineFallback({ mode: 'citizen', context: citCtx, language: 'en' });

console.log(JSON.stringify({
  authBytes: Buffer.byteLength(JSON.stringify(authCtx), 'utf8'),
  citBytes: Buffer.byteLength(JSON.stringify(citCtx), 'utf8'),
  limit: MAX_CONTEXT_BYTES,
  authItems: authFb.advice.items.length,
  authBanner: authFb.banner,
  citBanner: citFb.banner,
  firstStepAuthority: citFb.advice.escalation_steps[0]?.authority,
  allUnverified: citFb.advice.escalation_steps.every(s => s.last_verified === null),
}));
""")
    assert out["authBytes"] < 6000 and out["citBytes"] < 6000
    assert out["authItems"] >= 3
    assert out["authBanner"] == "Template advice (AI unavailable)"
    assert out["citBanner"] == "Template advice (AI unavailable)"
    assert "Emergency" in out["firstStepAuthority"] or "112" in out["firstStepAuthority"]
    assert out["allUnverified"] is True


def test_escalation_directory_unverified():
    data = json.loads((ROOT / "web/data/escalation_directory.json").read_text(encoding="utf-8"))
    names = [e["name"].lower() for e in data["entries"]]
    assert len(data["entries"]) == 7
    for required in ["civic", "engineer", "greater bengaluru", "lake", "lokayukta", "green tribunal", "112"]:
        assert any(required in n for n in names), f"Missing directory entry matching '{required}'"
    for e in data["entries"]:
        assert e["channel"] == "UNVERIFIED - fill in"
        assert e["number"] == "UNVERIFIED - fill in"
        assert e["last_verified"] is None


def test_proxy_safeguards_and_header_auth():
    out = run_node_cjs("""
const { handler, resetRateLimit } = require('./netlify/functions/advise');

(async () => {
  resetRateLimit();
  const baseEvent = {
    httpMethod: 'POST',
    headers: { 'x-forwarded-for': '10.0.0.1' },
    body: JSON.stringify({
      mode: 'authority',
      language: 'en',
      context: { scenario: { rain_mm: 100 }, problem_points: [{ id: 'p1', reach_or_location: 'R1', work_type: 'maintenance' }] },
    }),
  };

  // 1. Missing GEMINI_MODEL returns explicit JSON error
  const noModel = await handler(baseEvent, { env: { GEMINI_API_KEY: 'dummy-key', GEMINI_MODEL: '' } });
  // 2. Oversized payload (> 20 KB) rejected
  const bigEvent = { ...baseEvent, body: JSON.stringify({ mode: 'authority', context: { pad: 'x'.repeat(21000) } }) };
  const tooBig = await handler(bigEvent, { env: { GEMINI_API_KEY: 'dummy-key', GEMINI_MODEL: 'gemini-flash' } });
  // 3. Disallowed mode rejected
  const badMode = await handler({ ...baseEvent, body: JSON.stringify({ mode: 'admin', context: {} }) }, { env: { GEMINI_API_KEY: 'dummy-key', GEMINI_MODEL: 'gemini-flash' } });

  // 4. Mock Gemini call verifies x-goog-api-key header + locks work_type back to supplied context
  let capturedUrl = '';
  let capturedHeaderKey = '';
  const mockFetch = async (url, opts) => {
    capturedUrl = url;
    capturedHeaderKey = opts.headers['x-goog-api-key'];
    return {
      ok: true,
      json: async () => ({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                summary_line: 'Summary',
                items: [{
                  id: 'p1',
                  reach_or_location: 'R1',
                  work_type: 'lake_rejuvenation', // deliberately altered; server must lock back to 'maintenance'
                  what_is_wrong: 'Blocked drain',
                  why: 'Silt blocks flow',
                  urgency: 'High',
                  expected_effect: 'Saves 50 ML',
                  side_effects: 'none',
                  dependencies: 'none',
                  effort_tier: 'medium',
                }],
              }),
            }],
          },
        }],
      }),
    };
  };
  const okResp = await handler(baseEvent, { env: { GEMINI_API_KEY: 'test-secret-123', GEMINI_MODEL: 'gemini-test-flash' }, fetchImpl: mockFetch });
  const okParsed = JSON.parse(okResp.body);

  // 5. Rate limit after 20 requests in 10 minutes
  let rateLimitedCode = null;
  for (let i = 0; i < 25; i++) {
    const r = await handler({ ...baseEvent, headers: { 'x-forwarded-for': '10.0.0.2' } }, { env: { GEMINI_API_KEY: 'test-secret-123', GEMINI_MODEL: 'gemini-test-flash' }, fetchImpl: mockFetch });
    if (r.statusCode === 429) { rateLimitedCode = 429; break; }
  }

  console.log(JSON.stringify({
    noModelStatus: noModel.statusCode,
    noModelErr: JSON.parse(noModel.body).error,
    tooBigStatus: tooBig.statusCode,
    badModeStatus: badMode.statusCode,
    okStatus: okResp.statusCode,
    urlHasKey: capturedUrl.includes('test-secret-123'),
    headerKeyOk: capturedHeaderKey === 'test-secret-123',
    lockedWorkType: okParsed.advice.items[0].work_type,
    rateLimitedCode,
  }));
})();
""")
    assert out["noModelStatus"] == 500 and "GEMINI_MODEL" in out["noModelErr"]
    assert out["tooBigStatus"] == 413
    assert out["badModeStatus"] == 400
    assert out["okStatus"] == 200
    assert out["urlHasKey"] is False and out["headerKeyOk"] is True
    assert out["lockedWorkType"] == "maintenance"
    assert out["rateLimitedCode"] == 429


def test_no_api_key_or_secrets_in_web():
    ai_prefix = "AI" + "za"
    env_secret = os.environ.get("GEMINI_API_KEY", "").strip()
    offenders = []
    for path in (ROOT / "web").rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".ico", ".tif", ".woff2"}:
            continue
        txt = path.read_text(encoding="utf-8", errors="ignore")
        if ai_prefix in txt:
            offenders.append(f"{path}: contains forbidden key prefix")
        if "GEMINI_API_KEY" in txt:
            offenders.append(f"{path}: mentions GEMINI_API_KEY")
        if env_secret and env_secret in txt:
            offenders.append(f"{path}: leaks live GEMINI_API_KEY value")
    assert not offenders, "Secret check failed:\n" + "\n".join(offenders)


if __name__ == "__main__":
    tests = [
        test_work_type_rules,
        test_contexts_under_6kb_and_offline_fallback,
        test_escalation_directory_unverified,
        test_proxy_safeguards_and_header_auth,
        test_no_api_key_or_secrets_in_web,
    ]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} advisor unit tests passed.")
