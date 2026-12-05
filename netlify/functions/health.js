// Netlify Function returning safe provider readiness flags (never exposes keys).
const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

async function handler(event, deps = {}) {
  const env = deps.env || process.env;
  const method = String(event?.httpMethod || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }
  if (method !== 'GET') {
    return { statusCode: 405, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Method not allowed' }) };
  }
  const gemini = Boolean(String(env.GEMINI_API_KEY || '').trim());
  const openai = Boolean(String(env.OPENAI_API_KEY || '').trim());
  return {
    statusCode: 200,
    headers: CORS_HEADERS,
    body: JSON.stringify({
      ok: true,
      providers: { gemini, openai },
    }),
  };
}

module.exports = { handler };
