import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { join, normalize, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { openDb, makeStore } from './db.js';
import { createOffice } from './office.js';
import { runAgent } from './openclaw.js';
import { extractFiles, resolveAllowed, saveToShared } from './files.js';
import { loadSettings, saveSettings, DEFAULTS, COMPANY_FIELDS, PROMPT_MAX } from './settings.js';
import { createWhatsApp, saveWaSettings } from './whatsapp.js';
import { structure, FORMATS } from './formats.js';
import { STATUSES, kindName } from './library.js';
import { handover, expandShortcut, markWinner, upcomingEvents } from './haq.js';
import { createMeta, loadMeta, saveMeta, publicMeta } from './meta.js';
import { createPoster } from './poster.js';
import { createReporter } from './insights.js';
import { loadNames, saveName, DEFAULT_NAMES, NAME_MAX } from './names.js';
import { loadWriter, saveWriter, WRITER_DEFAULTS, WRITER_FIELDS, WRITER_PROMPT_MAX, LANGS, EMOJIS } from './writer.js';
import { loadEditor, saveEditor, EDITOR_DEFAULTS, EDITOR_FIELDS, EDITOR_PROMPT_MAX, GAYA } from './editor.js';
import { VISUALS } from './visuals.js';
import { loadMarketer, saveMarketer, parsePackages, MARKETER_DEFAULTS, MARKETER_FIELDS, MARKETER_PROMPT_MAX, MAX_SEMINGGU, PLATFORMS } from './marketer.js';
import { installTools } from './editortools.js';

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

const DB_FILE = process.env.DB_FILE || join(HERE, 'data', 'office.db');
const store = makeStore(openDb(DB_FILE));
const office = createOffice({ store, runAgent });
// Alat video Editor: salin ke workspace Editor. Gagal pasang tidak menghentikan server.
{
  const t = installTools();
  console.log(t.ok ? `Alat video Editor ${t.updated ? 'dipasang' : 'sedia'}: ${t.path}` : `Alat video Editor tidak dipasang: ${t.reason}`);
  // Marketer guna alat yang sama untuk ubah saiz visual ikut platform.
  const m = installTools({ ws: 'workspace-marketer' });
  console.log(m.ok ? `Alat saiz platform Marketer ${m.updated ? 'dipasang' : 'sedia'}: ${m.path}` : `Alat saiz platform Marketer tidak dipasang: ${m.reason}`);
}
// Auto-post Marketer: Facebook, Instagram, Threads. Semak post yang cukup masa setiap minit.
const meta = createMeta({ store });
const poster = createPoster({ store, meta, emit: office.log });
// Laporan prestasi mingguan (Isnin 9 pagi) dari Meta Insights.
const reporter = createReporter({ store, office, meta });
setInterval(() => {
  poster.tick().catch(e => console.error('[post]', e.message));
  reporter.tick().catch(e => console.error('[laporan]', e.message));
}, 60000).unref();
// Sesi WhatsApp disimpan sebelah pangkalan data (server/data/), jadi `office.sh update` tidak memadamnya.
const wa = createWhatsApp({ office, store, poster, reporter, authDir: join(dirname(DB_FILE), 'whatsapp-auth') });
wa.start();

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
async function body(req, max = 20000) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > max) throw new Error('Badan permintaan terlalu besar'); }
  return s ? JSON.parse(s) : {};
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      if (!authed(req, url)) return json(res, 401, { error: 'Token salah' });
      if (req.method === 'GET' && url.pathname === '/api/agents') {
        const names = loadNames(store);
        return json(res, 200, { agents: office.agents().map(a => ({ ...a, name: names[a.id] || a.name })), queued: office.queued(), names });
      }
      if (req.method === 'GET' && url.pathname === '/api/names') return json(res, 200, { names: loadNames(store), defaults: DEFAULT_NAMES, max: NAME_MAX });
      if (req.method === 'PUT' && url.pathname === '/api/names') {
        const { id, name } = await body(req);
        try {
          const names = saveName(store, String(id || ''), name);
          office.bus.emit('event', { id: 0, type: 'names', at: new Date().toISOString(), names });
          return json(res, 200, { names });
        } catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      const ag = url.pathname.match(/^\/api\/agents\/([a-z]+)$/);
      if (req.method === 'GET' && ag) {
        const d = office.detail(ag[1]);
        return d ? json(res, 200, d) : json(res, 404, { error: 'Tiada agent itu' });
      }
      if (req.method === 'GET' && url.pathname === '/api/tasks') return json(res, 200, { tasks: store.tasks(50).map(withFiles) });
      if (req.method === 'GET' && url.pathname === '/api/file') return sendFile(req, res, url);
      if (req.method === 'POST' && url.pathname === '/api/file/save') {
        const { path } = await body(req);
        try { return json(res, 200, saveToShared(path)); }
        catch (e) { return json(res, e.code === 404 || e.code === 403 ? e.code : 500, { error: e.message }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/settings') {
        return json(res, 200, { settings: loadSettings(store), defaults: DEFAULTS, fields: COMPANY_FIELDS, promptMax: PROMPT_MAX });
      }
      if (req.method === 'PUT' && url.pathname === '/api/settings') {
        return json(res, 200, { settings: saveSettings(store, await body(req, 80000)) });
      }
      if (req.method === 'GET' && url.pathname === '/api/writer') {
        return json(res, 200, { writer: loadWriter(store), defaults: WRITER_DEFAULTS, fields: WRITER_FIELDS, promptMax: WRITER_PROMPT_MAX, langs: LANGS, emojis: EMOJIS });
      }
      if (req.method === 'PUT' && url.pathname === '/api/writer') {
        return json(res, 200, { writer: saveWriter(store, await body(req, 40000)) });
      }
      if (req.method === 'GET' && url.pathname === '/api/editor') {
        return json(res, 200, {
          editor: loadEditor(store), defaults: EDITOR_DEFAULTS, fields: EDITOR_FIELDS, promptMax: EDITOR_PROMPT_MAX, gaya: GAYA,
          visuals: Object.fromEntries(Object.entries(VISUALS).map(([k, v]) => [k, { name: v.name, kind: v.kind, w: v.w, h: v.h }])),
        });
      }
      if (req.method === 'PUT' && url.pathname === '/api/editor') {
        return json(res, 200, { editor: saveEditor(store, await body(req, 40000)) });
      }
      if (req.method === 'GET' && url.pathname === '/api/marketer') {
        return json(res, 200, {
          marketer: loadMarketer(store), defaults: MARKETER_DEFAULTS, fields: MARKETER_FIELDS, promptMax: MARKETER_PROMPT_MAX, maxSeminggu: MAX_SEMINGGU,
          platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [k, { name: v.name, rule: v.rule }])),
          events: upcomingEvents(loadMarketer(store).kempen, undefined, 90).filter(e => !e.kecil),
        });
      }
      if (req.method === 'PUT' && url.pathname === '/api/marketer') {
        return json(res, 200, { marketer: saveMarketer(store, await body(req, 40000)) });
      }
      // Pustaka tulisan dan kalendar kandungan.
      if (req.method === 'GET' && url.pathname === '/api/library') {
        const p = url.searchParams;
        return json(res, 200, {
          // Fail yang masih wujud dilampirkan supaya PWA boleh pratonton: item Editor dari balasannya, draf Writer dari visual yang dipasang.
          items: store.lib.list({ q: p.get('q') || '', format: p.get('format') || '', starred: p.get('starred') === '1', kalendar: p.get('kalendar') === '1', agent: p.get('visual') === '1' ? 'editor' : '' })
            .map(it => ({ ...it, kind: kindName(it), files: extractFiles(it.agent === 'editor' ? it.text : it.media.join('\n')) })),
          formats: { ...Object.fromEntries(Object.entries(FORMATS).map(([k, f]) => [k, f.name])), ...Object.fromEntries(Object.entries(VISUALS).map(([k, v]) => [k, v.name])), visual: 'Visual' },
          statuses: STATUSES,
        });
      }
      const lb = url.pathname.match(/^\/api\/library\/(\d+)$/);
      if (lb && req.method === 'PATCH') {
        try { return json(res, 200, { item: store.lib.update(Number(lb[1]), await body(req, 40000)) }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      // Serah draf kepada Marketer (Haq): tugasan baharu untuk sediakan pakej post.
      const lh = url.pathname.match(/^\/api\/library\/(\d+)\/haq$/);
      if (lh && req.method === 'POST') {
        try { const r = handover({ store, office }, [Number(lh[1])]); return json(res, 200, { taskId: r.task.id, item: store.lib.get(Number(lh[1])) }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      if (lb && req.method === 'DELETE') {
        try { store.lib.remove(Number(lb[1])); return json(res, 200, { ok: true }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/whatsapp') return json(res, 200, wa.status());
      if (req.method === 'PUT' && url.pathname === '/api/whatsapp') {
        const cfg = saveWaSettings(store, await body(req));
        if (cfg.enabled) await wa.start(); else await wa.stop();
        return json(res, 200, wa.status());
      }
      if (req.method === 'POST' && url.pathname === '/api/whatsapp/pair') {
        const { number } = await body(req);
        return json(res, 200, await wa.pair(number));
      }
      if (req.method === 'POST' && url.pathname === '/api/whatsapp/logout') { await wa.logout(); return json(res, 200, wa.status()); }
      if (req.method === 'GET' && url.pathname === '/api/events') return json(res, 200, { events: store.events(60) });
      if (req.method === 'POST' && url.pathname === '/api/tasks') {
        const { instruction, parentId } = await body(req);
        return json(res, 201, { task: office.submit(expandShortcut(instruction, loadMarketer(store)), { parentId: parentId ?? null }) });
      }
      // Sambungan Meta (token tidak dihantar penuh) dan jadual post.
      if (req.method === 'GET' && url.pathname === '/api/meta') return json(res, 200, publicMeta(loadMeta(store)));
      if (req.method === 'PUT' && url.pathname === '/api/meta') {
        try { return json(res, 200, publicMeta(saveMeta(store, await body(req, 10000)))); }
        catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/meta/test') return json(res, 200, { result: await meta.test() });
      if (req.method === 'POST' && url.pathname === '/api/meta/instagram') {
        try { return json(res, 200, publicMeta(saveMeta(store, { igId: await meta.findInstagram() }))); }
        catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/posts') return json(res, 200, { upcoming: store.posts.upcoming(50) });
      if (req.method === 'POST' && url.pathname === '/api/report') {
        try { const t = await reporter.report({ force: true }); return json(res, 200, { taskId: t?.id ?? null }); }
        catch (e) { return json(res, 400, { error: e.message }); }
      }
      const sc = url.pathname.match(/^\/api\/tasks\/(\d+)\/schedule$/);
      if (req.method === 'POST' && sc) {
        const b = await body(req);
        try { return json(res, 200, { ...poster.schedule(Number(sc[1]), { platforms: b.platforms || [], version: b.version || null, at: b.at || null }), task: withFiles(store.task(Number(sc[1]))) }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      const pa = url.pathname.match(/^\/api\/posts\/(\d+)\/(cancel|retry)$/);
      if (req.method === 'POST' && pa) {
        try { const p = pa[2] === 'cancel' ? poster.cancel(Number(pa[1])) : poster.retry(Number(pa[1])); return json(res, 200, { post: p, task: p.task_id ? withFiles(store.task(p.task_id)) : null }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      // A/B: pemilik tanda versi yang menang (semua platform, atau satu platform).
      const ab = url.pathname.match(/^\/api\/tasks\/(\d+)\/ab$/);
      if (req.method === 'POST' && ab) {
        const { winner, platform } = await body(req);
        try { return json(res, 200, { platforms: markWinner(store, Number(ab[1]), winner, platform || ''), task: withFiles(store.task(Number(ab[1]))) }); }
        catch (e) { return json(res, e.code === 404 ? 404 : 400, { error: e.message }); }
      }
      const rt = url.pathname.match(/^\/api\/tasks\/(\d+)\/retry$/);
      if (req.method === 'POST' && rt) return json(res, 200, { task: withFiles(office.retry(Number(rt[1]))) });
      const ch = url.pathname.match(/^\/api\/tasks\/(\d+)\/choose$/);
      if (req.method === 'POST' && ch) {
        const { n } = await body(req);
        return json(res, 200, { task: withFiles(office.choose(Number(ch[1]), n)) });
      }
      const ap = url.pathname.match(/^\/api\/tasks\/(\d+)\/approve$/);
      if (req.method === 'POST' && ap) {
        const { approve, note } = await body(req);
        return json(res, 200, { task: withFiles(office.decide(Number(ap[1]), approve === true, note)) });
      }
      const m = url.pathname.match(/^\/api\/tasks\/(\d+)$/);
      if (req.method === 'GET' && m) {
        const t = store.task(Number(m[1]));
        return t ? json(res, 200, { task: withFiles(t) }) : json(res, 404, { error: 'Tiada tugasan itu' });
      }
      if (req.method === 'GET' && url.pathname === '/api/stream') return stream(req, res);
      return json(res, 404, { error: 'Tiada laluan itu' });
    }
    return serveStatic(url.pathname, res);
  } catch (e) {
    json(res, 400, { error: e.message });
  }
});

// Lampirkan fail yang disebut dalam hasil setiap langkah (hanya yang wujud dalam workspace OpenClaw).
function withFiles(t) {
  return { ...t, ab: store.ab.forTask(t.id).map(r => ({ platform: r.platform, win: r.win })),
    posts: store.posts.forTask(t.id).map(p => ({ id: p.id, platform: p.platform, status: p.status, at: p.at, permalink: p.permalink, error: p.error, insights: p.insights })), steps: t.steps.map(s => ({
    ...s,
    files: s.output ? extractFiles(s.output) : [],
    // Hasil Writer dipecah ikut bahagian (formats.js) supaya PWA boleh beri butang salin setiap bahagian.
    ...(s.agent === 'writer' && s.output ? { parts: structure(s.output, s.format) } : {}),
    // Hasil Marketer dipecah ikut pakej platform (marketer.js), guna UI salin yang sama.
    ...(s.agent === 'marketer' && s.output ? { parts: parsePackages(s.output) } : {}),
    // Versi Writer: setiap versi dipecah ikut bahagian juga.
    variants: s.variants ? JSON.parse(s.variants).map(v => ({ text: v, parts: structure(v, s.format), files: extractFiles(v) })) : null,
  })) };
}

function sendFile(req, res, url) {
  const f = resolveAllowed(url.searchParams.get('path') || '');
  if (!f) return json(res, 404, { error: 'Fail tiada atau tidak dibenarkan' });
  const head = {
    'content-type': f.type,
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=60',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "sandbox; default-src 'none'; img-src 'self'; media-src 'self'",
  };
  if (url.searchParams.get('download')) {
    head['content-disposition'] = `attachment; filename="${f.name.replace(/[^\w.-]/g, '_')}"`;
    delete head['content-security-policy'];
  }
  // Julat bait supaya video boleh dicari (seek) dalam pelayar.
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && f.size > 0) {
    let start = m[1] ? Number(m[1]) : f.size - Number(m[2]);
    let end = m[1] && m[2] ? Number(m[2]) : f.size - 1;
    if (start < 0) start = 0;
    if (start > end || start >= f.size) { res.writeHead(416, { 'content-range': `bytes */${f.size}` }); return res.end(); }
    end = Math.min(end, f.size - 1);
    res.writeHead(206, { ...head, 'content-range': `bytes ${start}-${end}/${f.size}`, 'content-length': end - start + 1 });
    return createReadStream(f.real, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...head, 'content-length': f.size });
  createReadStream(f.real).pipe(res);
}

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
  console.log(`KetickOpis berjalan: http://${HOST === '0.0.0.0' ? '<IP-tablet>' : HOST}:${PORT}`);
  if (TOKEN) console.log('Token diperlukan: buka dengan ?token=<OFFICE_TOKEN> sekali, ia akan diingat.');
});
