// Netlify Function & local proxy handler for Google Gemini grounded flood advice.
// Reads GEMINI_API_KEY and GEMINI_MODEL strictly from process.env (never hardcoded, never in web/).
const { buildSystemPrompt, getResponseSchema } = require('./prompts');

const MAX_BODY_BYTES = 20 * 1024;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 15 * 1000;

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

function sanitizeMessage(msg, apiKey) {
  const text = String(msg || 'Unexpected server error');
  return apiKey ? text.split(apiKey).join('[REDACTED]') : text;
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

  const { mode, context, question = '', language = 'en' } = payload;
  if (mode !== 'authority' && mode !== 'citizen') {
    return jsonResp(400, { error: 'Invalid mode. Allowed values: "authority", "citizen".' });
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

  const apiKey = String(env.GEMINI_API_KEY || '').trim();
  const model = String(env.GEMINI_MODEL || '').trim();

  if (!apiKey) {
    return jsonResp(500, { error: 'GEMINI_API_KEY is not set on the server environment.' });
  }
  if (!model) {
    return jsonResp(500, {
      error: 'GEMINI_MODEL is empty. Set GEMINI_MODEL in your environment (e.g. a current Gemini Flash model from Google docs).',
    });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const userContent = {
    mode,
    language,
    question: question ? String(question).slice(0, 400) : '',
    context,
  };

  const geminiBody = {
    systemInstruction: {
      parts: [{ text: buildSystemPrompt(mode, language) }],
    },
    contents: [
      {
        role: 'user',
        parts: [{ text: JSON.stringify(userContent) }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema: getResponseSchema(mode),
    },
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs || TIMEOUT_MS);

  try {
    const resp = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(geminiBody),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!resp.ok) {
      const errTxt = await resp.text().catch(() => '');
      let parsedMsg = `Gemini API returned HTTP ${resp.status}`;
      try {
        const ej = JSON.parse(errTxt);
        if (ej?.error?.message) parsedMsg = `Gemini API error (${resp.status}): ${ej.error.message}`;
      } catch {
        // ignore non-JSON error body
      }
      return jsonResp(502, { error: sanitizeMessage(parsedMsg, apiKey) });
    }

    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return jsonResp(502, { error: 'Gemini returned an empty response.' });
    }

    let advice;
    try {
      advice = JSON.parse(text);
    } catch {
      return jsonResp(502, { error: 'Gemini response was not valid JSON.' });
    }

    // Deterministically enforce supplied work_type in authority mode so the AI never overrides it
    if (mode === 'authority' && Array.isArray(advice.items) && Array.isArray(context.problem_points)) {
      const byId = new Map(context.problem_points.map(p => [String(p.id), p]));
      advice.items = advice.items.map((item, idx) => {
        const src = byId.get(String(item.id)) || context.problem_points[idx];
        return src?.work_type ? { ...item, work_type: src.work_type } : item;
      });
    }

    return jsonResp(200, {
      mode,
      language,
      model,
      advice,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return jsonResp(504, { error: 'Gemini API request timed out after 15 seconds.' });
    }
    return jsonResp(502, { error: sanitizeMessage(err?.message || 'Upstream AI proxy failure', apiKey) });
  }
}

module.exports = {
  handler,
  checkRateLimit,
  resetRateLimit,
  MAX_BODY_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  TIMEOUT_MS,
};
