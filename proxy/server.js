// Local HTTP server running the Netlify advise handler at http://localhost:8788
// Loads optional .env from the repository root without overwriting existing environment variables.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { handler, MAX_BODY_BYTES } = require('../netlify/functions/advise');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const PORT = Number(process.env.PORT || 8788);

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (key && !(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(ENV_FILE);

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ ok: true, hasKey: Boolean(process.env.GEMINI_API_KEY), hasModel: Boolean(process.env.GEMINI_MODEL) }));
    return;
  }

  if (urlPath !== '/advise' && urlPath !== '/.netlify/functions/advise') {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Not found. POST to /advise or /.netlify/functions/advise.' }));
    return;
  }

  const chunks = [];
  let totalBytes = 0;
  let aborted = false;

  req.on('data', chunk => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_BODY_BYTES + 1024) {
      aborted = true;
      res.writeHead(413, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: 'Request payload exceeds 20 KB limit.' }));
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', async () => {
    if (aborted) return;
    try {
      const event = {
        httpMethod: req.method,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
        clientIp: req.socket?.remoteAddress || '127.0.0.1',
      };
      const out = await handler(event);
      res.writeHead(out.statusCode || 500, out.headers || { 'Content-Type': 'application/json' });
      res.end(out.body || '');
    } catch {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: 'Local AI proxy failure.' }));
    }
  });
});

server.listen(PORT, () => {
  console.log(`JalaDrishti AI proxy listening on http://localhost:${PORT}/advise`);
});
