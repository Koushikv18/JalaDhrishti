// Netlify Function & local proxy handler for grounded JalaDrishti AI advice & resident chat.
// Provider chain: Gemini (GEMINI_API_KEY) -> OpenAI fallback (OPENAI_API_KEY) -> offline template fallback.
// Keys live strictly in process.env / injected deps.env (never in web/, logs, or responses).
const { buildSystemPrompt, getResponseSchema } = require('./prompts');
const { buildOfflineFallback } = require('./offline_fallback');

const MAX_BODY_BYTES = 20 * 1024;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 15 * 1000;
const MAX_HISTORY_MESSAGES = 6;
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

const ipBuckets = new Map();

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function jsonResp(statusCode, obj) {
  return {
    statusCode,
    headers: CORS_HEADERS,
    body: JSON.stringify(obj),
  };
}

function getClientIp(headers = {}, fallbackIp = '127.0.0.1') {
  const h = {};
  for (const [k, v] of Object.entries(headers || {})) h[k.toLowerCase()] = v;
  const raw = h['x-nf-client-connection-ip'] || h['x-forwarded-for'] || h['client-ip'] || fallbackIp;
  return String(raw).split(',')[0].trim() || '127.0.0.1';
}

function checkRateLimit(ip, now = Date.now()) {
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const list = (ipBuckets.get(ip) || []).filter(ts => ts > cutoff);
  if (list.length >= RATE_LIMIT_MAX) {
    ipBuckets.set(ip, list);
    return { allowed: false, remaining: 0 };
  }
  list.push(now);
  ipBuckets.set(ip, list);
  return { allowed: true, remaining: RATE_LIMIT_MAX - list.length };
}

function resetRateLimit() {
  ipBuckets.clear();
}

function sanitizeMessage(msg, secrets = []) {
  let text = String(msg || 'Unexpected server error');
  for (const s of secrets) {
    if (s && typeof s === 'string' && s.trim()) {
      text = text.split(s.trim()).join('[REDACTED]');
    }
  }
  return text.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED]').replace(/sk-[0-9A-Za-z_-]{10,}/g, '[REDACTED]');
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .filter(m => m && typeof m === 'object' && typeof m.text === 'string' && m.text.trim())
    .slice(-MAX_HISTORY_MESSAGES)
    .map(m => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      text: m.text.trim().slice(0, 400),
    }));
}

function lockAuthorityWorkTypes(mode, advice, context) {
  if (mode === 'authority' && Array.isArray(advice?.items) && Array.isArray(context?.problem_points)) {
    const byId = new Map(context.problem_points.map(p => [String(p.id), p]));
    advice.items = advice.items.map((item, idx) => {
      const src = byId.get(String(item.id)) || context.problem_points[idx];
      return src?.work_type ? { ...item, work_type: src.work_type } : item;
    });
  }
  return advice;
}

async function callGemini({ fetchFn, apiKey, model, mode, language, userContent, timeoutMs }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const geminiBody = {
    systemInstruction: { parts: [{ text: buildSystemPrompt(mode, language) }] },
    contents: [{ role: 'user', parts: [{ text: JSON.stringify(userContent) }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: getResponseSchema(mode),
    },
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(geminiBody),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      let msg = `Gemini HTTP ${resp.status}`;
      try {
        const ej = JSON.parse(errTxt);
        if (ej?.error?.message) msg = `Gemini error (${resp.status}): ${ej.error.message}`;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error('Gemini returned empty text');
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAI({ fetchFn, apiKey, model, mode, language, userContent, timeoutMs }) {
  const endpoint = 'https://api.openai.com/v1/chat/completions';
  const sysPrompt = `${buildSystemPrompt(mode, language)}\nRespond ONLY with a single valid JSON object.`;
  const openAIBody = {
    model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: JSON.stringify(userContent) },
    ],
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(openAIBody),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      let msg = `OpenAI HTTP ${resp.status}`;
      try {
        const ej = JSON.parse(errTxt);
        if (ej?.error?.message) msg = `OpenAI error (${resp.status}): ${ej.error.message}`;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    const data = await resp.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error('OpenAI returned empty content');
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

async function handler(event, deps = {}) {
  const fetchFn = deps.fetchImpl || globalThis.fetch;
  const env = deps.env || process.env;
  const method = String(event?.httpMethod || '').toUpperCase();

  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  if (method !== 'POST') {
    return jsonResp(405, { error: 'Method not allowed. Use POST.' });
  }

  const rawBody = typeof event?.body === 'string'
    ? (event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body)
    : (event?.body ? JSON.stringify(event.body) : '');

  if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
    return jsonResp(413, { error: 'Request payload exceeds 20 KB limit.' });
  }

  let payload;
  try {
    payload = rawBody ? JSON.parse(rawBody) : null;
  } catch {
    return jsonResp(400, { error: 'Invalid JSON request body.' });
  }

  if (!payload || typeof payload !== 'object') {
    return jsonResp(400, { error: 'JSON object body required.' });
  }

  const { mode, context, question = '', history = [], language = 'en' } = payload;
  if (mode !== 'authority' && mode !== 'citizen' && mode !== 'chat') {
    return jsonResp(400, { error: 'Invalid mode. Allowed values: "authority", "citizen", "chat".' });
  }
  if (language !== 'en' && language !== 'kn') {
    return jsonResp(400, { error: 'Invalid language. Allowed values: "en", "kn".' });
  }
  if (!context || typeof context !== 'object') {
    return jsonResp(400, { error: 'Missing context object.' });
  }

  const ip = getClientIp(event.headers, event.clientIp);
  const rl = checkRateLimit(ip, deps.now || Date.now());
  if (!rl.allowed) {
    return jsonResp(429, { error: 'Rate limit exceeded (max 20 requests per 10 minutes).' });
  }

  const geminiKey = String(env.GEMINI_API_KEY || '').trim();
  const geminiModel = String(env.GEMINI_MODEL || '').trim() || DEFAULT_GEMINI_MODEL;
  const openaiKey = String(env.OPENAI_API_KEY || '').trim();
  const openaiModel = String(env.OPENAI_MODEL || '').trim() || DEFAULT_OPENAI_MODEL;
  const secrets = [geminiKey, openaiKey];
  const timeoutMs = deps.timeoutMs || TIMEOUT_MS;

  const trimmedHistory = normalizeHistory(history);
  const cleanQuestion = question ? String(question).slice(0, 400) : '';
  const userContent = {
    mode,
    language,
    question: cleanQuestion,
    ...(trimmedHistory.length ? { history: trimmedHistory } : {}),
    context,
  };

  let geminiErr = null;
  if (geminiKey) {
    try {
      const advice = lockAuthorityWorkTypes(
        mode,
        await callGemini({ fetchFn, apiKey: geminiKey, model: geminiModel, mode, language, userContent, timeoutMs }),
        context,
      );
      return jsonResp(200, {
        mode,
        language,
        provider: 'gemini',
        model: geminiModel,
        advice,
      });
    } catch (err) {
      geminiErr = sanitizeMessage(err?.name === 'AbortError' ? 'Gemini timed out' : err?.message, secrets);
    }
  } else {
    geminiErr = 'GEMINI_API_KEY not configured';
  }

  let openaiErr = null;
  if (openaiKey) {
    try {
      const advice = lockAuthorityWorkTypes(
        mode,
        await callOpenAI({ fetchFn, apiKey: openaiKey, model: openaiModel, mode, language, userContent, timeoutMs }),
        context,
      );
      return jsonResp(200, {
        mode,
        language,
        provider: 'openai',
        model: openaiModel,
        fallback_from: 'gemini',
        advice,
      });
    } catch (err) {
      openaiErr = sanitizeMessage(err?.name === 'AbortError' ? 'OpenAI timed out' : err?.message, secrets);
    }
  } else {
    openaiErr = 'OPENAI_API_KEY not configured';
  }

  const fb = buildOfflineFallback({ mode, context, question: cleanQuestion, language });
  return jsonResp(200, {
    mode,
    language,
    provider: 'offline',
    model: 'offline-template',
    banner: fb.banner,
    fallback_reason: sanitizeMessage(`${geminiErr}; ${openaiErr}`, secrets),
    advice: fb.advice,
  });
}

module.exports = {
  handler,
  checkRateLimit,
  resetRateLimit,
  normalizeHistory,
  MAX_BODY_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  TIMEOUT_MS,
  MAX_HISTORY_MESSAGES,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
};
