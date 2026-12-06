// Beberapa versi Editor dan pustaka visual. OPENCLAW_HOME mesti ditetapkan sebelum files.js dimuat,
// jadi semua modul dimuat dengan import dinamik selepas itu.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';

const OC = join(mkdtempSync(join(tmpdir(), 'hp-')), '.openclaw');
mkdirSync(join(OC, 'workspace-editor', 'poster'), { recursive: true });
process.env.OPENCLAW_HOME = OC;
const img = n => { const p = join(OC, 'workspace-editor', 'poster', n); writeFileSync(p, 'x'); return p; };
const A = img('a.png'), B = img('b.png'), C = img('c.png');

const { openDb, makeStore } = await import('../db.js');
const { createOffice } = await import('../office.js');
const { saveEditor, loadEditor, editorVariants, editorVariantBlock, EDITOR_DEFAULTS } = await import('../editor.js');
const { workerPrompt } = await import('../agents.js');
const { loadSettings } = await import('../settings.js');
const { migrateLibrary, makeLibrary, refsBlock, kindName } = await import('../library.js');
const { createWhatsApp, saveWaSettings } = await import('../whatsapp.js');

const fresh = () => makeStore(openDb(':memory:'));
const base = { ...EDITOR_DEFAULTS };

test('bilangan versi Editor: default 1, 1 hingga 3, klien lama kekalkan nilai', () => {
  const store = fresh();
  assert.equal(loadEditor(store).variasi, 1);
  assert.equal(saveEditor(store, { ...base, variasi: 3 }).variasi, 3);
  const { variasi, ...lama } = base;
  assert.equal(saveEditor(store, lama).variasi, 3);
  assert.throws(() => saveEditor(store, { ...base, variasi: 4 }), /1 hingga 3/);
  assert.throws(() => saveEditor(store, { ...base, variasi: 0 }), /1 hingga 3/);
  assert.throws(() => saveEditor(store, { ...base, variasi: 'dua' }), /1 hingga 3/);
});

test('versi hanya untuk gambar: bukan video, bukan satu versi, bukan pembetulan', () => {
  const e2 = { ...base, variasi: 2 };
  assert.ok(editorVariants({ format: 'ig_post', task: 'Buat gambar' }, e2));
  assert.ok(editorVariants({ task: 'Buat visual' }, e2)); // tiada jenis: dianggap gambar
  assert.ok(!editorVariants({ format: 'video_reel', task: 'Buat' }, e2));
  assert.ok(!editorVariants({ format: 'poster', task: 'Tambah muzik' }, e2));
  assert.ok(!editorVariants({ format: 'poster', task: 'x', single: true }, e2));
  assert.ok(!editorVariants({ format: 'poster', task: 'x' }, base));
  assert.match(editorVariantBlock(3), /=== VERSI 1 ===, === VERSI 2 ===, === VERSI 3 ===/);
});

test('prompt Editor ada arahan versi bila dihidupkan, dan pembetulan minta satu versi', () => {
  const settings = { ...loadSettings(fresh()), editor: { ...base, variasi: 2 } };
  const step = { agent: 'editor', task: 'Buat poster', format: 'poster' };
  assert.match(workerPrompt(step, 'x', null, settings), /Hasilkan 2 VERSI visual/);
  assert.doesNotMatch(workerPrompt({ ...step, single: true }, 'x', null, settings), /VERSI visual/);
  assert.doesNotMatch(workerPrompt({ ...step, format: 'video_reel' }, 'x', null, settings), /VERSI visual/);
});

async function flow({ editorOut, variasi = 2, wait = 'awaiting' }) {
  const store = fresh();
  saveEditor(store, { ...base, variasi });
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: calls.filter(c => c.agent === 'ceo').length === 1 ? '{"reply":"ok","steps":[{"agent":"editor","task":"Buat poster promosi","format":"poster"}]}' : '{"summary":"Siap","redo":[]}' };
    return { text: editorOut };
  };
  const office = createOffice({ store, runAgent });
  const events = [];
  office.bus.on('event', e => events.push(e));
  const reached = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === wait) res(e); }));
  const task = office.submit('Buat poster');
  const ev = await reached;
  return { store, office, events, ev, id: task.id, calls };
}

test('Editor beri dua versi: tugasan tunggu pilihan, pilih versi jadi hasil, dan masuk Pustaka', async () => {
  const out = `=== VERSI 1 ===\n${A}\nLatar biru\n=== VERSI 2 ===\n${B}\nLatar gelap`;
  const { store, office, ev, id, events } = await flow({ editorOut: out });
  assert.equal(ev.choose, true);
  assert.equal(ev.agent, 'editor');
  assert.equal(ev.variants.length, 2);
  assert.equal(store.task(id).status, 'awaiting');
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  office.choose(id, 2);
  await done;
  const step = store.task(id).steps[0];
  assert.equal(step.chosen, 2);
  assert.match(step.output, /Latar gelap/);
  assert.doesNotMatch(step.output, /Latar biru/);
  const lib = store.lib.list({ agent: 'editor' });
  assert.equal(lib.length, 1);
  assert.equal(lib[0].format, 'poster');
  assert.equal(lib[0].agent, 'editor');
  assert.match(lib[0].text, /b\.png/);
  assert.ok(events.some(e => e.type === 'library' && e.agent === 'editor' && e.ids.length === 1));
});

test('Editor tidak ikut penanda versi: dianggap satu hasil dan tugasan terus siap', async () => {
  const { store, id } = await flow({ editorOut: `Siap: ${A}`, wait: 'done' });
  assert.equal(store.task(id).status, 'done');
  assert.equal(store.lib.list({ agent: 'editor' }).length, 1);
});

test('satu versi dikonfigurasi: tiada arahan versi dan tiada menunggu', async () => {
  const { calls, store, id } = await flow({ editorOut: `Siap: ${A}`, variasi: 1, wait: 'done' });
  assert.doesNotMatch(calls.find(c => c.agent === 'editor').msg, /VERSI/);
  assert.equal(store.task(id).steps[0].variants, null);
});

// ---------- Pustaka ----------

test('simpan hasil Editor hanya bila ada fail yang wujud; jenis tiada jadi "visual"', () => {
  const lib = fresh().lib;
  assert.deepEqual(lib.addFromEditor(1, 'poster', 'Tiada fail di sini'), []);
  assert.deepEqual(lib.addFromEditor(1, 'poster', `Fail hantu: ${OC}/workspace-editor/poster/tiada.png`), []);
  const [id] = lib.addFromEditor(2, 'entah', `Siap ${C}`);
  assert.equal(lib.get(id).format, 'visual');
  assert.equal(lib.get(id).agent, 'editor');
  assert.equal(kindName(lib.get(id)), 'Visual');
  assert.equal(kindName({ agent: 'editor', format: 'ig_post' }), 'Post Instagram');
  assert.equal(kindName({ agent: 'writer', format: 'caption_fb' }), 'Caption Facebook');
  assert.equal(kindName({ agent: 'writer', format: null }), 'Tulisan');
});

test('pustaka: tapis visual sahaja, dan carian tidak bercampur', () => {
  const lib = fresh().lib;
  lib.add({ format: 'caption_ig', text: 'Caption raya' });
  lib.addFromEditor(1, 'ig_post', `Poster raya ${A}`);
  assert.equal(lib.list().length, 2);
  assert.deepEqual(lib.list({ agent: 'editor' }).map(i => i.format), ['ig_post']);
  assert.deepEqual(lib.list({ agent: 'writer' }).map(i => i.format), ['caption_ig']);
  assert.equal(lib.list({ q: 'raya', agent: 'editor' }).length, 1);
  // ⭐ pada item Editor ialah penanda sahaja: ia tidak dipakai sebagai contoh gaya Writer.
  lib.update(2, { starred: true });
  assert.equal(lib.examples('ig_post').length, 0);
  assert.equal(lib.examples('caption_ig').length, 0);
  lib.update(1, { starred: true });
  assert.equal(lib.examples('caption_ig').length, 1);
});

test('"pustaka #id" pada item visual beri label dan laluan fail', () => {
  const lib = fresh().lib;
  const [id] = lib.addFromEditor(1, 'poster', `Poster siap ${A}`);
  const block = refsBlock(lib, `Tukar warna dari pustaka #${id}`);
  assert.match(block, /Poster, fail visual/);
  assert.match(block, /a\.png/);
});

test('pangkalan data lama tanpa lajur agent dinaik taraf, item lama ialah Writer', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE library (id INTEGER PRIMARY KEY AUTOINCREMENT, task_id INTEGER, format TEXT, platform TEXT, tarikh TEXT, visual TEXT, text TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draf', starred INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  db.exec("INSERT INTO library (format, text) VALUES ('caption_fb', 'lama')");
  migrateLibrary(db);
  migrateLibrary(db); // boleh dijalankan berulang
  const lib = makeLibrary(db);
  assert.equal(lib.list()[0].agent, 'writer');
  assert.ok(lib.addFromEditor(1, 'poster', `Siap ${A}`).length);
});

// ---------- WhatsApp ----------

function fakeLib() {
  const sockets = [];
  return { sockets, lib: {
    DisconnectReason: { loggedOut: 401 }, browser: ['x', 'y', 'z'],
    useMultiFileAuthState: async () => ({ state: { creds: { registered: true } }, saveCreds: () => {} }),
    makeWASocket: () => {
      const ev = new EventEmitter();
      const s = { ev, sent: [], user: { id: '60111111111:5@s.whatsapp.net' }, sendMessage: async (jid, c) => { s.sent.push({ jid, c }); return { key: { id: 'BOT' + s.sent.length } }; }, end: () => {}, logout: async () => {} };
      sockets.push(s);
      return s;
    },
  } };
}
const tick = () => new Promise(r => setTimeout(r, 30));
const msgFrom = text => ({ key: { remoteJid: '60123456789@s.whatsapp.net', fromMe: false }, message: { conversation: text } });

async function waSetup(editorOut) {
  const store = fresh();
  saveEditor(store, { ...base, variasi: 2 });
  let ceo = 0;
  const runAgent = async agent => (agent === 'ceo'
    ? { text: ++ceo === 1 ? '{"reply":"ok","steps":[{"agent":"editor","task":"Buat poster","format":"poster"}]}' : '{"summary":"Siap","redo":[]}' }
    : { text: editorOut });
  const office = createOffice({ store, runAgent });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: { error: () => {} }, fileOpts: { ocHome: OC } });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  const say = async t => { sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom(t)] }); await tick(); };
  return { store, office, sock: sockets[0], say };
}

test('WhatsApp: versi visual dihantar sebagai gambar, pilih 1 menyambung tugasan', async () => {
  const { store, office, sock, say } = await waSetup(`=== VERSI 1 ===\n${A}\nBiru\n=== VERSI 2 ===\n${B}\nGelap`);
  await say('Buat poster');
  await new Promise(r => setTimeout(r, 100));
  const ask = sock.sent.find(m => /Editor siapkan 2 versi/.test(m.c.text || ''));
  assert.ok(ask, 'mesej pilihan versi');
  assert.match(ask.c.text, /pilih 1/);
  const imgs = sock.sent.filter(m => m.c.image);
  assert.equal(imgs.length, 2);
  assert.match(imgs[0].c.image.url, /a\.png$/);
  assert.match(imgs[0].c.caption, /^Versi 1: a\.png/);
  assert.match(imgs[1].c.caption, /^Versi 2: b\.png/);
  await say('pilih 1');
  await new Promise(r => setTimeout(r, 100));
  assert.ok(sock.sent.some(m => /Versi 1 dipilih untuk tugasan #1/.test(m.c.text || '')));
  assert.equal(store.task(1).steps[0].chosen, 1);
});

test('WhatsApp: pustaka visual senarai dan hantar fail; pustaka biasa tunjuk 🎨', async () => {
  const { store, sock, say } = await waSetup('x');
  store.lib.add({ format: 'caption_fb', text: 'Promosi CCTV raya' });
  store.lib.addFromEditor(1, 'poster', `Poster raya ${A}`);
  await say('pustaka');
  const all = sock.sent.at(-1).c.text;
  assert.match(all, /\*#2\* Poster 🎨\na\.png/);
  assert.match(all, /\*#1\* Caption Facebook\nPromosi CCTV raya/);
  const before = sock.sent.length;
  await say('pustaka visual');
  const msgs = sock.sent.slice(before);
  assert.match(msgs[0].c.text, /\*#2\* Poster 🎨/);
  assert.doesNotMatch(msgs[0].c.text, /Promosi CCTV/);
  assert.match(msgs[1].c.image.url, /a\.png$/);
  assert.match(msgs[1].c.caption, /^#2 a\.png/);
  const fresh2 = await waSetup('x');
  await fresh2.say('pustaka visual');
  assert.match(fresh2.sock.sent.at(-1).c.text, /Belum ada visual/);
});
