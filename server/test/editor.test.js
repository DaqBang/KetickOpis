import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings, saveSettings } from '../settings.js';
import { loadEditor, saveEditor, editorBlock, EDITOR_DEFAULTS } from '../editor.js';
import { detectVisual, validVisual, visualBlock, visualList, VISUALS } from '../visuals.js';

const base = { ...EDITOR_DEFAULTS };
const fresh = () => makeStore(openDb(':memory:'));

test('tetapan Editor default bila belum disimpan', () => {
  const store = fresh();
  assert.deepEqual(loadEditor(store), EDITOR_DEFAULTS);
  assert.equal(loadSettings(store).editor.gaya, 'moden');
});

test('simpan tetapan Editor, kemudian baca semula', () => {
  const store = fresh();
  const e = saveEditor(store, { ...base, gaya: 'mewah', warna: '  biru #0a3d91, putih ', teksTetap: 'WhatsApp 012-3456789' });
  assert.equal(e.gaya, 'mewah');
  assert.equal(e.warna, 'biru #0a3d91, putih');
  assert.equal(loadEditor(store).teksTetap, 'WhatsApp 012-3456789');
});

test('simpan Tetapan CEO dan Writer tidak padam Tetapan Editor', () => {
  const store = fresh();
  saveEditor(store, { ...base, elak: 'ELAK-INI' });
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.' });
  assert.equal(loadSettings(store).editor.elak, 'ELAK-INI');
});

test('tetapan Editor tidak sah ditolak', () => {
  const store = fresh();
  assert.throws(() => saveEditor(store, { ...base, prompt: '  ' }), /Prompt Editor kosong/);
  assert.throws(() => saveEditor(store, { ...base, prompt: 'x'.repeat(6001) }), /terlalu panjang/);
  assert.throws(() => saveEditor(store, { ...base, gaya: 'kartun' }), /gaya tidak sah/);
  assert.throws(() => saveEditor(store, { ...base, logo: 'x'.repeat(301) }), /Logo/);
  assert.throws(() => saveEditor(store, { ...base, warna: 5 }), /mesti teks/);
  assert.throws(() => saveEditor(store, null), /tidak sah/);
});

test('blok Editor: ruangan kosong tidak ditulis, yang diisi ditulis', () => {
  const kosong = editorBlock(base);
  assert.doesNotMatch(kosong, /Warna jenama/);
  assert.doesNotMatch(kosong, /Logo:/);
  assert.match(kosong, /Gaya visual: Moden/);
  const e = { ...base, prompt: 'PROMPT-EDITOR', warna: 'biru', logo: '~/.openclaw/workspace-editor/brand/logo.png', teksTetap: '012-3456789', elak: 'merah menyala' };
  const b = editorBlock(e);
  assert.match(b, /^PROMPT-EDITOR/);
  assert.match(b, /Warna jenama: biru/);
  assert.match(b, /logo\.png/);
  assert.match(b, /Teks tetap .*012-3456789/);
  assert.match(b, /ELAKKAN: merah menyala/);
});

test('teka jenis visual dari kata kunci', () => {
  assert.equal(detectVisual('Buat poster promosi CCTV'), 'poster');
  assert.equal(detectVisual('Post Instagram untuk pakej 4 kamera'), 'ig_post');
  assert.equal(detectVisual('Poster untuk Facebook'), 'fb_post');
  assert.equal(detectVisual('Gambar IG potret'), 'ig_potret');
  assert.equal(detectVisual('Status WhatsApp raya'), 'wa_status');
  assert.equal(detectVisual('Thumbnail video YouTube'), 'thumbnail');
  assert.equal(detectVisual('Banner cover Facebook'), 'banner_fb');
  assert.equal(detectVisual('Video TikTok 30 saat'), 'video_reel');
  assert.equal(detectVisual('Video untuk YouTube'), 'video_landskap');
  assert.equal(detectVisual('Slideshow gambar pemasangan'), 'slideshow');
  // Tugasan dulu, kemudian arahan asal. Tiada petunjuk: null.
  assert.equal(detectVisual('Buat visual', 'Kempen poster'), 'poster');
  assert.equal(detectVisual('Buat visual', 'Kempen raya'), null);
});

test('jenis visual tidak sah diabaikan', () => {
  assert.equal(validVisual(' IG_Post '), 'ig_post');
  assert.equal(validVisual('lukisan'), null);
  assert.equal(validVisual(undefined), null);
});

test('blok visual ada saiz tepat; jenis tiada beri kosong', () => {
  assert.match(visualBlock('ig_post'), /1080 x 1080/);
  assert.match(visualBlock('wa_status'), /250 piksel/);
  assert.match(visualBlock('video_reel'), /H\.264/);
  assert.equal(visualBlock('entah'), '');
  assert.equal(visualBlock(null), '');
  for (const id of Object.keys(VISUALS)) assert.ok(visualList().includes(id));
});

async function run(ceoPlan, instruction, setup) {
  const store = fresh();
  setup?.(store);
  const calls = [];
  let n = 0;
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: n++ === 0 ? ceoPlan : '{"summary":"Siap","redo":[]}' };
    return { text: 'hasil ' + agent };
  };
  const office = createOffice({ store, runAgent });
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  const task = office.submit(instruction);
  await done;
  return { calls, store, task: store.task(task.id) };
}

test('Tetapan Editor sampai kepada Editor sahaja, dengan saiz jenis visual', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis caption"},{"agent":"editor","task":"Buat gambar","format":"ig_post"}]}';
  const { calls, task } = await run(plan, 'Buat post', store => saveEditor(store, { ...base, prompt: 'PROMPT-EDITOR-SAYA', warna: 'biru laut', teksTetap: 'Call 012-3456789' }));
  const ed = calls.find(c => c.agent === 'editor'), w = calls.find(c => c.agent === 'writer');
  assert.match(ed.msg, /^PROMPT-EDITOR-SAYA/);
  assert.match(ed.msg, /Warna jenama: biru laut/);
  assert.match(ed.msg, /Call 012-3456789/);
  assert.match(ed.msg, /1080 x 1080/);
  assert.doesNotMatch(w.msg, /PROMPT-EDITOR-SAYA/);
  assert.doesNotMatch(w.msg, /1080 x 1080/);
  assert.equal(task.steps.find(s => s.agent === 'editor').format, 'ig_post');
});

test('format editor tidak sah diganti tekaan, dan tiada petunjuk bermakna tiada saiz', async () => {
  let r = await run('{"reply":"ok","steps":[{"agent":"editor","task":"Buat poster","format":"lukisan"}]}', 'Buat poster');
  assert.equal(r.task.steps[0].format, 'poster');
  assert.match(r.calls.find(c => c.agent === 'editor').msg, /1240 x 1754/);
  r = await run('{"reply":"ok","steps":[{"agent":"editor","task":"Buat visual"}]}', 'Buat visual raya');
  assert.equal(r.task.steps[0].format, null);
  assert.doesNotMatch(r.calls.find(c => c.agent === 'editor').msg, /Jenis hasil:/);
});

test('CEO diberi senarai jenis visual', async () => {
  const { calls } = await run('{"reply":"ok","steps":[]}', 'Salam');
  assert.match(calls[0].msg, /ig_post \(Post Instagram\)/);
  assert.match(calls[0].msg, /slideshow/);
});

// ---------- Alat video Editor (editortools.js) ----------
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installTools, toolsBlock, toolPath, wantsTools } from '../editortools.js';

function withOc(fn) {
  const oc = mkdtempSync(join(tmpdir(), 'oc-'));
  const prev = process.env.OPENCLAW_HOME;
  process.env.OPENCLAW_HOME = oc;
  return Promise.resolve(fn(oc)).finally(() => { process.env.OPENCLAW_HOME = prev ?? ''; if (prev === undefined) delete process.env.OPENCLAW_HOME; rmSync(oc, { recursive: true, force: true }); });
}

test('pasang alat: tiada workspace Editor bermakna tidak dipasang, ada bermakna disalin dan dikemas kini', () => withOc(oc => {
  assert.equal(installTools({ oc }).ok, false);
  mkdirSync(join(oc, 'workspace-editor'));
  const a = installTools({ oc });
  assert.equal(a.ok, true);
  assert.equal(a.updated, true);
  assert.equal(a.path, toolPath(oc));
  assert.ok(existsSync(a.path));
  assert.equal(installTools({ oc }).updated, false);
  writeFileSync(a.path, '// lama');
  assert.equal(installTools({ oc }).updated, true);
  assert.match(readFileSync(a.path, 'utf8'), /Alat video Hanan/);
}));

test('arahan alat hanya bila alat dipasang dan tugasan melibatkan video', () => withOc(async oc => {
  assert.equal(toolsBlock(oc), '');
  mkdirSync(join(oc, 'workspace-editor'));
  installTools({ oc });
  assert.match(toolsBlock(oc), /hanan-video\.mjs slideshow/);
  assert.ok(wantsTools({ format: 'video_reel', task: 'Buat' }));
  assert.ok(wantsTools({ format: 'poster', task: 'Tambah muzik pada klip' }));
  assert.ok(!wantsTools({ format: 'poster', task: 'Buat poster promosi' }));

  const plan = '{"reply":"ok","steps":[{"agent":"editor","task":"Buat video 20 saat","format":"video_reel"},{"agent":"editor","task":"Buat poster","format":"poster"}]}';
  const { calls } = await run(plan, 'Buat kempen');
  const eds = calls.filter(c => c.agent === 'editor');
  assert.match(eds[0].msg, /Alat video siap guna/);
  assert.doesNotMatch(eds[1].msg, /Alat video siap guna/);
}));
