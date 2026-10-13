// Serves .vercel/output the way Vercel routes it, for checking a build before pushing:
// config.json routes in order, static files from static/, and the bundled function for /api.
// It is a small stand-in for the platform, not the platform. Build first: npm run vercel-build
//
//   PORT=3301 npm run vercel:local
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
// Match the hosted runtime: production mode behind an HTTPS proxy.
process.env.NODE_ENV = 'production';
process.env.VERCEL = '1';

const OUT = path.resolve('.vercel/output');
const config = JSON.parse(readFileSync(`${OUT}/config.json`, 'utf8'));
const require = createRequire(import.meta.url);
const mod = require(`${OUT}/functions/api.func/index.js`);
const handler = mod.default ?? mod;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json' };

function staticFile(urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const file = path.join(OUT, 'static', path.normalize(rel));
  if (!file.startsWith(path.join(OUT, 'static'))) return null;
  return existsSync(file) && statSync(file).isFile() ? file : null;
}
function send(res, file, status = 200) {
  res.statusCode = status;
  res.setHeader('content-type', TYPES[path.extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
}

const port = Number(process.env.PORT ?? 3301);
createServer((req, res) => {
  const urlPath = new URL(req.url, 'http://x').pathname;
  req.headers['x-forwarded-proto'] = 'https';
  req.headers['x-forwarded-for'] ??= '127.0.0.1';
  for (const route of config.routes) {
    if (route.handle === 'filesystem') {
      const file = staticFile(urlPath);
      if (file) return send(res, file);
      continue;
    }
    if (!new RegExp(route.src).test(urlPath)) continue;
    for (const [k, v] of Object.entries(route.headers ?? {})) res.setHeader(k, v);
    if (route.continue) continue;
    if (route.status) {
      res.statusCode = route.status;
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      return res.end('NOT_FOUND');
    }
    if (route.dest === '/api') return handler(req, res); // the function sees the original URL
    const file = staticFile(route.dest);
    if (file) return send(res, file);
  }
  res.statusCode = 404;
  res.end('NOT_FOUND');
}).listen(port, () => console.log(`Vercel output preview on http://localhost:${port}`));
