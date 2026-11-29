import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accessCheck } from './access';
import { aiApi } from './ai';
import { githubApi } from './github';
import { rateLimit } from './rateLimit';

/*
 * Production server: serves the built app and its two APIs. It runs in public mode:
 * no GitHub CLI credential, no private repositories, no custom AI URLs.
 */

const env = process.env;
const root = resolve(fileURLToPath(new URL('../dist', import.meta.url)));
const port = Number(env.PORT) || 3000;
const hosts = [env.PUBLIC_HOSTS, env.RENDER_EXTERNAL_HOSTNAME, env.RAILWAY_PUBLIC_DOMAIN].filter(Boolean).join(',');
const allowed = accessCheck(hosts);
const repoApi = githubApi(env.GITHUB_TOKEN || env.GH_TOKEN, new Map(), hosts, true);
const ai = aiApi(env, allowed, true);
const repoLimit = rateLimit(600, 60_000, env.TRUST_PROXY === 'true');
const aiLimit = rateLimit(30, 60_000, env.TRUST_PROXY === 'true');

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2'
};

function refuse(response: ServerResponse, status: number, error: string) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify({ error }));
}

/** Gives a handler the URL relative to its mount point, like the Vite middleware does. */
function mounted(request: IncomingMessage, prefix: string) {
  const rest = (request.url ?? '/').slice(prefix.length);
  request.url = rest.startsWith('/') ? rest : '/' + rest;
  return request;
}

async function serveFile(request: IncomingMessage, response: ServerResponse, pathname: string) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(response, 405, 'Method not allowed.');
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return refuse(response, 400, 'Bad path.'); }
  let file = join(root, normalize('/' + decoded));
  if (file !== root && !file.startsWith(root + sep)) return refuse(response, 403, 'Forbidden.');
  let info = await stat(file).catch(() => null);
  if (!info?.isFile()) {
    // Unknown assets are a 404; every other path is the app itself (including /owner/repo).
    if (decoded.startsWith('/assets/')) return refuse(response, 404, 'Not found.');
    file = join(root, 'index.html');
    info = await stat(file).catch(() => null);
    if (!info) return refuse(response, 500, 'Run "npm run build" before starting the server.');
  }
  response.writeHead(200, {
    'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Content-Length': info.size,
    'Cache-Control': decoded.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
  });
  if (request.method === 'HEAD') return response.end();
  createReadStream(file).on('error', () => response.destroy()).pipe(response);
}

createServer((request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const pathname = (request.url ?? '/').split('?')[0];
  void (async () => {
    if (pathname === '/api/repo' || pathname.startsWith('/api/repo/')) {
      if (!repoLimit(request)) return refuse(response, 429, 'Too many requests. Wait a minute and try again.');
      return repoApi(mounted(request, '/api/repo'), response);
    }
    if (pathname === '/api/ai' || pathname.startsWith('/api/ai/')) {
      if (!aiLimit(request)) return refuse(response, 429, 'Too many AI requests. Wait a minute and try again.');
      return ai(mounted(request, '/api/ai'), response);
    }
    return serveFile(request, response, pathname);
  })().catch(() => { if (!response.headersSent) refuse(response, 500, 'Something went wrong.'); else response.destroy(); });
}).listen(port, env.HOST || '0.0.0.0', () => console.log('Codestead is running on port ' + port));
