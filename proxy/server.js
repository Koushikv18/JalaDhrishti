// Local HTTP server running the Netlify health + advise handlers and optionally static web/ files.
// Loads optional .env from the repository root without overwriting existing environment variables.
const fs = require('fs');
const http = require('http');
const path = require('path');
const { handler, MAX_BODY_BYTES } = require('../netlify/functions/advise');
const { handler: healthHandler } = require('../netlify/functions/health');

const ROOT = path.resolve(__dirname, '..');
const ENV_FILE = path.join(ROOT, '.env');
const WEB_DIR = path.join(ROOT, 'web');
const PORT = Number(process.env.PORT || 8788);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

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

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  if (urlPath === '/health' || urlPath === '/.netlify/functions/health' || urlPath === '/api/health') {
    const out = await healthHandler({ httpMethod: req.method, headers: req.headers });
    res.writeHead(out.statusCode || 200, out.headers || { 'Content-Type': 'application/json' });
    res.end(out.body || '');
    return;
  }

  if (urlPath === '/advise' || urlPath === '/.netlify/functions/advise' || urlPath === '/api/advise') {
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
    return;
  }

  // Also serve web/ statically so `node proxy/server.js` runs both site + AI proxy in one command
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(WEB_DIR, rel);
  if (fullPath.startsWith(WEB_DIR) && fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify({ error: 'Not found. Open / for the app, /health for status, or POST /api/advise.' }));
});

server.listen(PORT, () => {
  console.log(`JalaDrishti server + AI proxy listening on http://localhost:${PORT}`);
});
