import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { openDb, makeStore } from './db.js';
import { createOffice } from './office.js';
import { runAgent } from './openclaw.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = join(HERE, '..', 'web');
const PORT = Number(process.env.PORT || 3000);
// Default hanya tablet ini. Untuk buka dari telefon dalam WiFi: HOST=0.0.0.0 dan wajib set OFFICE_TOKEN.
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.OFFICE_TOKEN || '';

if (HOST !== '127.0.0.1' && HOST !== 'localhost' && !TOKEN) {
  console.error('HOST bukan localhost: set OFFICE_TOKEN dahulu supaya orang lain dalam WiFi tidak boleh arahkan agent anda.');
  process.exit(1);
}

const store = makeStore(openDb(process.env.DB_FILE || join(HERE, 'data', 'office.db')));
const office = createOffice({ store, runAgent });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png' };

function authed(req, url) {
  if (!TOKEN) return true;
  const got = req.headers.authorization?.replace(/^Bearer /, '') || url.searchParams.get('token') || '';
  const a = Buffer.from(got), b = Buffer.from(TOKEN);
  return a.length === b.length && timingSafeEqual(a, b);
}
function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 20000) throw new Error('Badan permintaan terlalu besar'); }
  return s ? JSON.parse(s) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      if (!authed(req, url)) return json(res, 401, { error: 'Token salah' });
      if (req.method === 'GET' && url.pathname === '/api/agents') return json(res, 200, { agents: office.agents(), queued: office.queued() });
      if (req.method === 'GET' && url.pathname === '/api/tasks') return json(res, 200, { tasks: store.tasks(50) });
      if (req.method === 'GET' && url.pathname === '/api/events') return json(res, 200, { events: store.events(60) });
      if (req.method === 'POST' && url.pathname === '/api/tasks') {
        const { instruction } = await body(req);
        return json(res, 201, { task: office.submit(instruction) });
      }
      const m = url.pathname.match(/^\/api\/tasks\/(\d+)$/);
      if (req.method === 'GET' && m) {
        const t = store.task(Number(m[1]));
        return t ? json(res, 200, { task: t }) : json(res, 404, { error: 'Tiada tugasan itu' });
      }
      if (req.method === 'GET' && url.pathname === '/api/stream') return stream(req, res);
      return json(res, 404, { error: 'Tiada laluan itu' });
    }
    return serveStatic(url.pathname, res);
  } catch (e) {
    json(res, 400, { error: e.message });
  }
});

function stream(req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  res.write(': ok\n\n');
  const send = ev => res.write(`id: ${ev.id}\ndata: ${JSON.stringify(ev)}\n\n`);
  office.bus.on('event', send);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { office.bus.off('event', send); clearInterval(ping); });
}

async function serveStatic(path, res) {
  const rel = normalize(decodeURIComponent(path)).replace(/^([/\\])+/, '') || 'index.html';
  const file = join(WEB, rel);
  if (!file.startsWith(WEB)) { res.writeHead(403); return res.end(); }
  try {
    const s = await stat(file);
    const f = s.isDirectory() ? join(file, 'index.html') : file;
    const data = await readFile(f);
    res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Tiada fail itu');
  }
}

server.listen(PORT, HOST, () => {
  console.log(`Ai Office berjalan: http://${HOST === '0.0.0.0' ? '<IP-tablet>' : HOST}:${PORT}`);
  if (TOKEN) console.log('Token diperlukan: buka dengan ?token=<OFFICE_TOKEN> sekali, ia akan diingat.');
});
