import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings, saveSettings } from '../settings.js';
import { loadMeta, saveMeta, publicMeta, createMeta, threadsLength, resolveImages, GRAPH_VERSION } from '../meta.js';
import { createPoster, migratePosts, parseJadual, klToIso, isoToKl, packagesOf, LATE_MS } from '../poster.js';
import { parsePackages, packageBlock } from '../marketer.js';

const fresh = () => makeStore(openDb(':memory:'));
const TOK = 'EAAG' + 'x'.repeat(40);

function workspace() {
  const oc = mkdtempSync(join(tmpdir(), 'oc-'));
  mkdirSync(join(oc, 'workspace-editor'));
  const img = join(oc, 'workspace-editor', 'poster.png');
  writeFileSync(img, Buffer.from('89504e470d0a1a0a', 'hex'));
  const vid = join(oc, 'workspace-editor', 'reel.mp4');
  writeFileSync(vid, 'x');
  return { oc, img, vid, fileOpts: { ocHome: oc } };
}

// fetch palsu: rekod setiap panggilan, jawab ikut laluan.
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    const u = new URL(url);
    const form = opts.body instanceof FormData ? Object.fromEntries([...opts.body.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : '<file>'])) : null;
    const params = opts.body instanceof URLSearchParams ? Object.fromEntries(opts.body) : Object.fromEntries(u.searchParams);
    const c = { method: opts.method || 'GET', host: u.host, path: u.pathname, params, form };
    calls.push(c);
    for (const [re, reply] of routes) {
      if (re.test(`${c.method} ${u.host}${u.pathname}`)) {
        const r = typeof reply === 'function' ? reply(c) : reply;
        return { ok: !r.error, status: r.error ? 400 : 200, json: async () => r };
      }
    }
    return { ok: false, status: 404, json: async () => ({ error: { message: 'tiada laluan ' + u.pathname, code: 100 } }) };
  };
  return { fn, calls };
}

test('tetapan Meta: ID dan token disahkan, token disembunyikan, kosong = kekal', () => {
  const store = fresh();
  assert.equal(loadMeta(store).version, GRAPH_VERSION);
  saveMeta(store, { pageId: '1234567', pageToken: TOK, threadsId: '7654321', threadsToken: TOK + 'T' });
  const p = publicMeta(loadMeta(store));
  assert.equal(p.pageToken, '••••xxxx');
  assert.deepEqual(p.ready, { fb: true, ig: false, threads: true });
  assert.ok(!JSON.stringify(p).includes(TOK));
  saveMeta(store, { pageId: '1234567' }); // token tiada dalam input: kekal
  assert.equal(loadMeta(store).pageToken, TOK);
  saveMeta(store, { pageToken: '' });
  assert.equal(loadMeta(store).pageToken, '');
  assert.throws(() => saveMeta(store, { pageId: 'abc' }), /mesti nombor ID/);
  assert.throws(() => saveMeta(store, { pageToken: 'pendek' }), /token tidak sah/);
  assert.throws(() => saveMeta(store, { version: '25' }), /v25\.0/);
});

test('had Threads kira emoji ikut bait, dan semakan fail visual', () => {
  assert.equal(threadsLength('abc'), 3);
  assert.equal(threadsLength('a😀'), 5);
  const w = workspace();
  assert.equal(resolveImages([w.img], w.fileOpts)[0].type, 'image/png');
  assert.throws(() => resolveImages([w.vid], w.fileOpts), /Video belum disokong/);
  assert.throws(() => resolveImages(['/etc/passwd.png'], w.fileOpts), /tidak dibenarkan/);
});

test('Facebook: satu gambar terus ke /photos, teks sahaja ke /feed', async () => {
  const store = fresh(), w = workspace();
  saveMeta(store, { pageId: '1111111', pageToken: TOK });
  const f = fakeFetch([
    [/POST graph\.facebook\.com\/v25\.0\/1111111\/photos/, { id: '9', post_id: '1111111_9' }],
    [/POST graph\.facebook\.com\/v25\.0\/1111111\/feed/, { id: '1111111_10' }],
    [/GET graph\.facebook\.com\/v25\.0\/1111111_\d+/, c => ({ permalink_url: 'https://fb.com/p/' + c.path.split('/').pop() })],
  ]);
  const meta = createMeta({ store, fetchFn: f.fn, fileOpts: w.fileOpts });
  const r = await meta.publish('fb', { caption: 'Hai', media: [w.img] });
  assert.deepEqual(r, { id: '1111111_9', permalink: 'https://fb.com/p/1111111_9' });
  assert.equal(f.calls[0].form.published, 'true');
  assert.equal(f.calls[0].form.message, 'Hai');
  assert.equal(f.calls[0].form.source, '<file>');
  assert.equal(f.calls[0].form.access_token, TOK);
  const t = await meta.publish('fb', { caption: 'Teks sahaja', media: [] });
  assert.equal(t.id, '1111111_10');
  assert.equal(f.calls.at(-2).params.message, 'Teks sahaja');
});

test('Instagram: gambar melalui foto Page tersembunyi, bekas, tunggu siap, terbit', async () => {
  const store = fresh(), w = workspace();
  saveMeta(store, { pageId: '1111111', pageToken: TOK, igId: '2222222' });
  let polls = 0;
  const f = fakeFetch([
    [/POST .*\/1111111\/photos/, { id: '55' }],
    [/GET .*\/v25\.0\/55$/, { images: [{ source: 'https://scontent.fbcdn.net/55.jpg' }] }],
    [/POST .*\/2222222\/media$/, { id: 'C1' }],
    [/GET .*\/C1$/, () => ({ status_code: ++polls < 2 ? 'IN_PROGRESS' : 'FINISHED' })],
    [/POST .*\/2222222\/media_publish/, { id: 'M1' }],
    [/GET .*\/M1$/, { permalink: 'https://instagram.com/p/M1' }],
  ]);
  const meta = createMeta({ store, fetchFn: f.fn, sleep: async () => {}, fileOpts: w.fileOpts });
  const r = await meta.publish('ig', { caption: 'Cap', media: [w.img] });
  assert.deepEqual(r, { id: 'M1', permalink: 'https://instagram.com/p/M1' });
  assert.equal(f.calls[0].form.published, 'false');
  const cont = f.calls.find(c => c.path.endsWith('/2222222/media'));
  assert.deepEqual([cont.params.image_url, cont.params.caption], ['https://scontent.fbcdn.net/55.jpg', 'Cap']);
  assert.equal(polls, 2);
  await assert.rejects(meta.publish('ig', { caption: 'x', media: [] }), /sekurang-kurangnya satu gambar/);
});

test('Threads: teks sahaja, had aksara, dan ralat token tamat beri panduan', async () => {
  const store = fresh();
  saveMeta(store, { threadsId: '3333333', threadsToken: TOK });
  const f = fakeFetch([
    [/POST graph\.threads\.net\/v1\.0\/3333333\/threads$/, { id: 'T1' }],
    [/GET graph\.threads\.net\/v1\.0\/T1$/, { status: 'FINISHED' }],
    [/POST graph\.threads\.net\/v1\.0\/3333333\/threads_publish/, { id: 'P1' }],
    [/GET graph\.threads\.net\/v1\.0\/P1$/, { permalink: 'https://threads.net/p/P1' }],
  ]);
  const meta = createMeta({ store, fetchFn: f.fn, sleep: async () => {} });
  const r = await meta.publish('threads', { caption: 'Soalan?', media: [] });
  assert.equal(r.permalink, 'https://threads.net/p/P1');
  assert.equal(f.calls[0].params.media_type, 'TEXT');
  await assert.rejects(meta.publish('threads', { caption: 'x'.repeat(501), media: [] }), /melebihi 500/);
  const bad = createMeta({ store, fetchFn: fakeFetch([[/./, { error: { message: 'Session expired', code: 190 } }]]).fn });
  await assert.rejects(bad.publish('threads', { caption: 'a', media: [] }), /kod 190[\s\S]*Token tamat/);
  await assert.rejects(createMeta({ store: fresh() }).publish('fb', { caption: 'a', media: [] }), /belum disambung/);
});

test('token Threads diperbaharui seminggu sekali', async () => {
  const store = fresh();
  saveMeta(store, { threadsId: '3333333', threadsToken: TOK });
  const f = fakeFetch([[/GET graph\.threads\.net\/refresh_access_token/, { access_token: TOK + 'NEW' }]]);
  const meta = createMeta({ store, fetchFn: f.fn });
  assert.equal(await meta.refreshThreads(new Date()), false); // baru disimpan
  assert.equal(await meta.refreshThreads(new Date(Date.now() + 8 * 86400000)), true);
  assert.equal(loadMeta(store).threadsToken, TOK + 'NEW');
});

test('masa jadual, arahan "jadual", dan pakej dengan JADUAL', () => {
  assert.equal(klToIso('2026-12-08 20:30'), '2026-12-08T12:30:00.000Z');
  assert.equal(isoToKl('2026-12-08T12:30:00.000Z'), '2026-12-08 20:30');
  assert.equal(klToIso('esok'), null);
  assert.deepEqual(parseJadual('jadual 12'), { taskId: 12, version: null, platforms: [], at: null, bad: [] });
  assert.deepEqual(parseJadual('Jadual #12 B fb ig 2026-12-08 9:05'), { taskId: 12, version: 'B', platforms: ['fb', 'ig'], at: '2026-12-08 09:05', bad: [] });
  assert.deepEqual(parseJadual('jadual 12 tiktok').bad, ['tiktok']);
  assert.equal(parseJadual('jadual'), null);
  assert.match(packageBlock(false, '2026-12-07 (Isnin) 12:30'), /JADUAL: <tarikh[\s\S]*Sekarang: 2026-12-07 \(Isnin\) 12:30/);
  const p = parsePackages('=== PAKEJ: Threads ===\nMASA: malam\nJADUAL: 2026-12-08 9:05\nCAPTION:\nHai');
  assert.equal(p.sections[0].jadual, '2026-12-08 09:05');
  assert.equal(p.sections[0].platform, 'threads');
});

// Tugasan dengan langkah Marketer yang siap (tanpa kelulusan).
async function taskWith(store, output) {
  const ceo = ['{"reply":"ok","steps":[{"agent":"marketer","task":"pakej"}]}', '{"summary":"ok","redo":[]}'];
  const office = createOffice({ store, runAgent: async a => ({ text: a === 'ceo' ? ceo.shift() : output }) });
  saveSettings(store, { ...loadSettings(store), approval: { agents: [] } });
  const t = office.submit('post');
  await new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.taskId === t.id && e.status === 'done') res(); }));
  return { office, task: store.task(t.id) };
}

const pakej = img => `=== PAKEJ: Facebook ===
MASA: Isnin malam
JADUAL: 2026-12-08 20:30
VISUAL: ${img}
CAPTION:
Promo CCTV
HASHTAG:
#cctv
=== PAKEJ: Instagram ===
JADUAL: 2026-12-08 21:00
VISUAL: tiada
CAPTION:
IG tanpa gambar
=== PAKEJ: WhatsApp Status ===
JADUAL: 2026-12-08 21:00
CAPTION:
Status
=== PAKEJ: Threads ===
JADUAL: 2026-12-07 08:00
CAPTION:
Sudah lepas`;

test('jadual dari tugasan: platform auto-post sahaja, sebab dilangkau, jadual semula batal yang lama', async () => {
  const store = fresh(), w = workspace();
  const { task } = await taskWith(store, pakej(w.img));
  assert.equal(packagesOf(task).sections.length, 4);
  const now = new Date('2026-12-07T10:00:00+08:00');
  const poster = createPoster({ store, meta: {}, clock: () => now, fileOpts: w.fileOpts });
  const r = poster.schedule(task.id);
  assert.deepEqual(r.scheduled.map(p => [p.platform, p.at]), [['Facebook', '2026-12-08 20:30']]);
  const why = Object.fromEntries(r.skipped.map(s => [s.platform, s.reason]));
  assert.match(why.Instagram, /perlukan gambar/);
  assert.match(why['WhatsApp Status'], /dengan tangan/);
  assert.match(why.Threads, /sudah lepas/);
  const first = store.posts.forTask(task.id)[0];
  assert.deepEqual(first.media, [w.img]);
  assert.equal(first.caption, 'Promo CCTV\n\n#cctv');
  // Ganti masa: jadual lama dibatalkan.
  const r2 = poster.schedule(task.id, { platforms: ['fb', 'threads'], at: '2026-12-09 08:00' });
  assert.deepEqual(r2.scheduled.map(p => p.platform), ['Facebook', 'Threads']);
  assert.deepEqual(store.posts.forTask(task.id).map(p => p.status), ['batal', 'jadual', 'jadual']);
  assert.throws(() => poster.schedule(task.id, { at: 'esok' }), /YYYY-MM-DD HH:MM/);
  assert.throws(() => poster.schedule(999), e => e.code === 404);
});

test('jadual A/B: versi A secara lalai, B bila diminta', async () => {
  const store = fresh(), w = workspace();
  const out = `=== PAKEJ: Facebook (A) ===\nJADUAL: 2026-12-08 20:30\nCAPTION:\nVersi A\n=== PAKEJ: Facebook (B) ===\nJADUAL: 2026-12-08 20:30\nCAPTION:\nVersi B`;
  const { task } = await taskWith(store, out);
  const poster = createPoster({ store, meta: {}, clock: () => new Date('2026-12-07T10:00:00+08:00'), fileOpts: w.fileOpts });
  assert.equal(poster.schedule(task.id).version, 'A');
  assert.equal(store.posts.forTask(task.id).at(-1).caption, 'Versi A');
  poster.schedule(task.id, { version: 'B' });
  assert.equal(store.posts.forTask(task.id).at(-1).caption, 'Versi B');
});

test('tick: post yang cukup masa dihantar, gagal direkod, terlepas tidak dihantar lewat, draf ditanda dipost', async () => {
  const store = fresh(), w = workspace();
  const { task } = await taskWith(store, pakej(w.img));
  const lib = store.lib.add({ format: 'kalendar', text: 'Draf', tarikh: '2026-12-08' });
  store.lib.setHaqTask([lib], task.id);
  let now = new Date('2026-12-07T10:00:00+08:00');
  const published = [], events = [];
  const meta = {
    refreshThreads: async () => false,
    publish: async (platform, p) => { if (platform === 'threads') throw new Error('Meta: ralat (kod 1)'); published.push([platform, p.caption]); return { id: 'X1', permalink: 'https://fb.com/X1' }; },
  };
  const poster = createPoster({ store, meta, emit: (t, d) => events.push(d), clock: () => now, fileOpts: w.fileOpts });
  poster.schedule(task.id, { platforms: ['fb', 'threads'], at: '2026-12-07 10:30' });
  assert.equal(await poster.tick(), 0); // belum masa
  now = new Date('2026-12-07T10:31:00+08:00');
  assert.equal(await poster.tick(), 1);
  assert.deepEqual(published, [['fb', 'Promo CCTV\n\n#cctv']]);
  const [fb, th] = store.posts.forTask(task.id);
  assert.equal(fb.status, 'dipost');
  assert.equal(fb.permalink, 'https://fb.com/X1');
  assert.equal(th.status, 'gagal');
  assert.equal(store.lib.get(lib).status, 'dipost');
  assert.deepEqual(events.map(e => e.status), ['jadual', 'dipost', 'gagal']);
  // Cuba semula: dihantar pada tick seterusnya.
  poster.retry(th.id);
  assert.throws(() => poster.retry(fb.id), /tidak perlu dicuba semula/);
  meta.publish = async () => ({ id: 'T9', permalink: null });
  await poster.tick();
  assert.equal(store.posts.get(th.id).status, 'dipost');
  // Terlepas lebih 6 jam.
  poster.schedule(task.id, { platforms: ['fb'], at: '2026-12-07 11:00' });
  now = new Date(new Date('2026-12-07T11:00:00+08:00').getTime() + LATE_MS + 60000);
  await poster.tick();
  assert.equal(store.posts.forTask(task.id).at(-1).status, 'terlepas');
  // Batal hanya yang dijadual.
  poster.schedule(task.id, { platforms: ['fb'], at: '2026-12-09 11:00' });
  const last = store.posts.forTask(task.id).at(-1);
  assert.equal(poster.cancel(last.id).status, 'batal');
  assert.throws(() => poster.cancel(last.id), /tidak boleh dibatalkan/);
});

test('server mati semasa menghantar: post jadi gagal, tidak dihantar sendiri', () => {
  const db = openDb(':memory:');
  const store = makeStore(db);
  const id = store.posts.add(1, 'fb', 'x', [], new Date().toISOString());
  store.posts.set(id, 'menghantar');
  migratePosts(db); // seperti server dihidupkan semula
  const p = store.posts.get(id);
  assert.equal(p.status, 'gagal');
  assert.match(p.error, /Semak di platform dahulu/);
  assert.equal(store.posts.due(new Date(Date.now() + 1e9).toISOString()).length, 0);
});
