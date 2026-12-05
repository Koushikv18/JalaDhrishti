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
import { buildAuthorityContext, buildCitizenContext, buildChatContext, MAX_CONTEXT_BYTES } from './web/js/advisor.js';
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
const chatCtx = buildChatContext({
  wardName: '110 - Chikkalasandra',
  riskTier: 'high',
  riskScore: 72,
  reasons: ['2 known flood spots within 1.5 km'],
  complaints: 14,
  directoryEntries: dir.entries,
});

const authFb = buildOfflineFallback({ mode: 'authority', context: authCtx, language: 'en' });
const citFb = buildOfflineFallback({ mode: 'citizen', context: citCtx, language: 'en' });
const chatFbEn = buildOfflineFallback({ mode: 'chat', context: chatCtx, question: 'What should I do before heavy rain?', language: 'en' });
const chatFbKn = buildOfflineFallback({ mode: 'chat', context: chatCtx, question: 'ಕಾಲುವೆ ಕಟ್ಟಿದ್ದರೆ ಯಾರಿಗೆ ಕರೆ ಮಾಡಬೇಕು?', language: 'kn' });

console.log(JSON.stringify({
  authBytes: Buffer.byteLength(JSON.stringify(authCtx), 'utf8'),
  citBytes: Buffer.byteLength(JSON.stringify(citCtx), 'utf8'),
  chatBytes: Buffer.byteLength(JSON.stringify(chatCtx), 'utf8'),
  chatHasGeo: 'lat' in chatCtx || 'lon' in chatCtx,
  limit: MAX_CONTEXT_BYTES,
  authItems: authFb.advice.items.length,
  authBanner: authFb.banner,
  citBanner: citFb.banner,
  chatProvider: chatFbEn.provider,
  chatReplyLen: chatFbEn.advice.reply.length,
  chatKnHas1533: chatFbKn.advice.reply.includes('1533'),
  firstStepAuthority: citFb.advice.escalation_steps[0]?.authority,
  allUnverified: citFb.advice.escalation_steps.every(s => s.last_verified === null),
}));
""")
    assert out["authBytes"] < 6000 and out["citBytes"] < 6000 and out["chatBytes"] < 6000
    assert out["chatHasGeo"] is False
    assert out["authItems"] >= 3
    assert out["authBanner"] == "Template advice (AI unavailable)"
    assert out["citBanner"] == "Template advice (AI unavailable)"
    assert out["chatProvider"] == "offline" and out["chatReplyLen"] > 20 and out["chatKnHas1533"] is True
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


def test_proxy_safeguards_and_provider_chain():
    out = run_node_cjs("""
const { handler, resetRateLimit, DEFAULT_GEMINI_MODEL, DEFAULT_OPENAI_MODEL } = require('./netlify/functions/advise');
const { handler: healthHandler } = require('./netlify/functions/health');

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

  // Mock fetch that handles Gemini & OpenAI paths
  let capturedUrl = '';
  let capturedHeaderKey = '';
  const mockGeminiOk = async (url, opts) => {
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
                  work_type: 'lake_rejuvenation', // altered; server must lock back to 'maintenance'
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

  // 1. Empty GEMINI_MODEL uses documented default model instead of erroring
  const defaultModelResp = await handler(baseEvent, { env: { GEMINI_API_KEY: 'test-secret-123', GEMINI_MODEL: '' }, fetchImpl: mockGeminiOk });
  const defaultModelParsed = JSON.parse(defaultModelResp.body);

  // 2. Oversized payload (> 20 KB) rejected
  const bigEvent = { ...baseEvent, body: JSON.stringify({ mode: 'authority', context: { pad: 'x'.repeat(21000) } }) };
  const tooBig = await handler(bigEvent, { env: { GEMINI_API_KEY: 'dummy-key', GEMINI_MODEL: 'gemini-flash' } });

  // 3. Disallowed mode rejected
  const badMode = await handler({ ...baseEvent, body: JSON.stringify({ mode: 'admin', context: {} }) }, { env: { GEMINI_API_KEY: 'dummy-key' } });

  // 4. Gemini 429 + OpenAI success fallback (with empty OPENAI_MODEL using default + trimmed 6-msg history in chat mode)
  let openAIHistoryLen = 0;
  let geminiErrSecretSeen = false;
  const mockGeminiFailOpenAIOk = async (url, opts) => {
    if (url.includes('generativelanguage.googleapis.com')) {
      return { ok: false, status: 429, text: async () => JSON.stringify({ error: { message: 'Quota exceeded for AIzaFakeSecret123456' } }) };
    }
    const bodyObj = JSON.parse(opts.body);
    const userPayload = JSON.parse(bodyObj.messages[1].content);
    openAIHistoryLen = (userPayload.history || []).length;
    return {
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify({
              reply: 'Keep drain grates clear and move vehicles to higher ground.',
              safety_reminder: 'AI can make mistakes. For emergencies call 112.',
              suggestions: [],
            }),
          },
        }],
      }),
    };
  };
  const chatEvent = {
    httpMethod: 'POST',
    headers: { 'x-forwarded-for': '10.0.0.9' },
    body: JSON.stringify({
      mode: 'chat',
      language: 'en',
      question: 'What should I do before heavy rain?',
      history: Array.from({ length: 10 }, (_, idx) => ({ role: idx % 2 === 0 ? 'user' : 'assistant', text: `Msg ${idx}` })),
      context: { ward_name: 'Kengeri', risk_tier: 'high', reasons: ['Flood spots near'] },
    }),
  };
  const openaiResp = await handler(chatEvent, {
    env: { GEMINI_API_KEY: 'AIzaFakeSecret123456', OPENAI_API_KEY: 'sk-test-secret-999', OPENAI_MODEL: '' },
    fetchImpl: mockGeminiFailOpenAIOk,
  });
  const openaiParsed = JSON.parse(openaiResp.body);

  // 5. Both missing / failing falls back cleanly to offline template with zero secret exposure
  const offlineResp = await handler(chatEvent, {
    env: { GEMINI_API_KEY: '', OPENAI_API_KEY: 'sk-secret-dont-leak' },
    fetchImpl: async () => { throw new Error('Connection failed using sk-secret-dont-leak'); },
  });
  const offlineParsed = JSON.parse(offlineResp.body);
  geminiErrSecretSeen = offlineResp.body.includes('sk-secret-dont-leak') || openaiResp.body.includes('AIzaFakeSecret123456');

  // 6. Health endpoint reflects configured flags only (no keys)
  const health = await healthHandler({ httpMethod: 'GET' }, { env: { GEMINI_API_KEY: 'g-secret', OPENAI_API_KEY: '' } });
  const healthBody = JSON.parse(health.body);

  // 7. Rate limit after 20 requests in 10 minutes
  let rateLimitedCode = null;
  for (let i = 0; i < 25; i++) {
    const r = await handler({ ...baseEvent, headers: { 'x-forwarded-for': '10.0.0.2' } }, { env: { GEMINI_API_KEY: 'test-secret-123' }, fetchImpl: mockGeminiOk });
    if (r.statusCode === 429) { rateLimitedCode = 429; break; }
  }

  console.log(JSON.stringify({
    defaultStatus: defaultModelResp.statusCode,
    defaultProvider: defaultModelParsed.provider,
    defaultModel: defaultModelParsed.model,
    expectedDefaultGemini: DEFAULT_GEMINI_MODEL,
    tooBigStatus: tooBig.statusCode,
    badModeStatus: badMode.statusCode,
    urlHasKey: capturedUrl.includes('test-secret-123'),
    headerKeyOk: capturedHeaderKey === 'test-secret-123',
    lockedWorkType: defaultModelParsed.advice.items[0].work_type,
    openaiStatus: openaiResp.statusCode,
    openaiProvider: openaiParsed.provider,
    openaiModel: openaiParsed.model,
    expectedDefaultOpenAI: DEFAULT_OPENAI_MODEL,
    openAIHistoryLen,
    offlineStatus: offlineResp.statusCode,
    offlineProvider: offlineParsed.provider,
    secretLeaked: geminiErrSecretSeen,
    healthGemini: healthBody.providers.gemini,
    healthOpenAI: healthBody.providers.openai,
    healthHasSecret: health.body.includes('g-secret'),
    rateLimitedCode,
  }));
})();
""")
    assert out["defaultStatus"] == 200 and out["defaultProvider"] == "gemini"
    assert out["defaultModel"] == out["expectedDefaultGemini"]
    assert out["tooBigStatus"] == 413
    assert out["badModeStatus"] == 400
    assert out["urlHasKey"] is False and out["headerKeyOk"] is True
    assert out["lockedWorkType"] == "maintenance"
    assert out["openaiStatus"] == 200 and out["openaiProvider"] == "openai"
    assert out["openaiModel"] == out["expectedDefaultOpenAI"]
    assert out["openAIHistoryLen"] == 6
    assert out["offlineStatus"] == 200 and out["offlineProvider"] == "offline"
    assert out["secretLeaked"] is False
    assert out["healthGemini"] is True and out["healthOpenAI"] is False and out["healthHasSecret"] is False
    assert out["rateLimitedCode"] == 429


def test_no_api_key_or_secrets_in_web():
    ai_prefix = "AI" + "za"
    oai_prefix = "sk-" + "proj"
    env_secret = os.environ.get("GEMINI_API_KEY", "").strip()
    oai_secret = os.environ.get("OPENAI_API_KEY", "").strip()
    offenders = []
    for path in (ROOT / "web").rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp", ".ico", ".tif", ".woff2"}:
            continue
        txt = path.read_text(encoding="utf-8", errors="ignore")
        if ai_prefix in txt or oai_prefix in txt:
            offenders.append(f"{path}: contains forbidden key prefix")
        if "GEMINI_API_KEY" in txt or "OPENAI_API_KEY" in txt:
            offenders.append(f"{path}: mentions API key env var")
        if env_secret and env_secret in txt:
            offenders.append(f"{path}: leaks live GEMINI_API_KEY value")
        if oai_secret and oai_secret in txt:
            offenders.append(f"{path}: leaks live OPENAI_API_KEY value")
    assert not offenders, "Secret check failed:\n" + "\n".join(offenders)


if __name__ == "__main__":
    tests = [
        test_work_type_rules,
        test_contexts_under_6kb_and_offline_fallback,
        test_escalation_directory_unverified,
        test_proxy_safeguards_and_provider_chain,
        test_no_api_key_or_secrets_in_web,
    ]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} advisor unit tests passed.")
