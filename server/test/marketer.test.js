import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { loadSettings, saveSettings } from '../settings.js';
import { saveEditor, EDITOR_DEFAULTS } from '../editor.js';
import { loadMarketer, saveMarketer, marketerBlock, parsePackages, MARKETER_DEFAULTS } from '../marketer.js';
import { workerPrompt, ceoPrompt, redoPrompt } from '../agents.js';

const base = { ...MARKETER_DEFAULTS };
const fresh = () => makeStore(openDb(':memory:'));

test('tetapan Marketer default bila belum disimpan', () => {
  const store = fresh();
  assert.deepEqual(loadMarketer(store), MARKETER_DEFAULTS);
  assert.deepEqual(loadSettings(store).marketer.platforms, ['fb', 'ig']);
});

test('simpan tetapan Marketer, kemudian baca semula', () => {
  const store = fresh();
  const m = saveMarketer(store, { ...base, platforms: ['fb', 'tiktok', 'fb'], seminggu: 5, hashtag: '  #cctv #tiandy ', waktu: 'Isnin 8.30 malam' });
  assert.deepEqual(m.platforms, ['fb', 'tiktok']);
  assert.equal(m.seminggu, 5);
  assert.equal(m.hashtag, '#cctv #tiandy');
  assert.equal(loadMarketer(store).waktu, 'Isnin 8.30 malam');
});

test('simpan Tetapan CEO dan Editor tidak padam Tetapan Marketer', () => {
  const store = fresh();
  saveMarketer(store, { ...base, cta: 'CTA-INI' });
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.' });
  saveEditor(store, { ...EDITOR_DEFAULTS });
  assert.equal(loadSettings(store).marketer.cta, 'CTA-INI');
});

test('tetapan Marketer tidak sah ditolak', () => {
  const store = fresh();
  assert.throws(() => saveMarketer(store, { ...base, prompt: ' ' }), /Prompt Marketer kosong/);
  assert.throws(() => saveMarketer(store, { ...base, prompt: 'x'.repeat(6001) }), /terlalu panjang/);
  assert.throws(() => saveMarketer(store, { ...base, platforms: [] }), /sekurang-kurangnya satu/);
  assert.throws(() => saveMarketer(store, { ...base, platforms: ['myspace'] }), /platform tidak sah/);
  assert.throws(() => saveMarketer(store, { ...base, seminggu: 22 }), /Post seminggu/);
  assert.throws(() => saveMarketer(store, { ...base, seminggu: 1.5 }), /Post seminggu/);
  assert.throws(() => saveMarketer(store, { ...base, hashtag: 'x'.repeat(801) }), /Bank hashtag/);
  assert.throws(() => saveMarketer(store, { ...base, cta: 5 }), /mesti teks/);
  assert.throws(() => saveMarketer(store, null), /tidak sah/);
});

test('data rosak dalam DB tidak dipakai', () => {
  const store = fresh();
  store.setSetting('marketer', { platforms: ['x'], seminggu: 99, prompt: '' });
  const m = loadMarketer(store);
  assert.deepEqual(m.platforms, ['fb', 'ig']);
  assert.equal(m.seminggu, 3);
  assert.equal(m.prompt, MARKETER_DEFAULTS.prompt);
});

test('blok Marketer: platform aktif dan ruangan yang diisi sahaja', () => {
  const kosong = marketerBlock(base);
  assert.match(kosong, /Platform aktif: Facebook, Instagram/);
  assert.doesNotMatch(kosong, /TikTok/);
  assert.doesNotMatch(kosong, /Bank hashtag/);
  const b = marketerBlock({ ...base, prompt: 'PROMPT-HAQ', platforms: ['tiktok', 'wa_status'], hashtag: '#cctvkl', cta: 'WhatsApp kami', tema: 'Jumaat promo', elak: 'nama pesaing' });
  assert.match(b, /^PROMPT-HAQ/);
  assert.match(b, /Platform aktif: TikTok, WhatsApp Status/);
  assert.match(b, /HOOK/);
  assert.match(b, /Bank hashtag.*#cctvkl/);
  assert.match(b, /Bank CTA.*WhatsApp kami/);
  assert.match(b, /Tema mingguan: Jumaat promo/);
  assert.match(b, /ELAKKAN: nama pesaing/);
});

test('prompt Marketer ada tetapan dan format pakej; agent lain tidak', () => {
  const store = fresh();
  saveMarketer(store, { ...base, hashtag: '#HAQTAG' });
  const s = loadSettings(store);
  const p = workerPrompt({ agent: 'marketer', task: 'post promo' }, 'post promo', null, s);
  assert.match(p, /#HAQTAG/);
  assert.match(p, /=== PAKEJ: <nama platform> ===/);
  const w = workerPrompt({ agent: 'writer', task: 'caption', format: 'caption_fb' }, 'caption', null, s);
  assert.doesNotMatch(w, /#HAQTAG|PAKEJ/);
  assert.match(redoPrompt({ agent: 'marketer', task: 'post' }, 'post', null, 'pendekkan', s), /=== PAKEJ/);
  assert.match(ceoPrompt('post promo', s), /marketer PALING AKHIR/);
});

const SAMPLE = `=== PAKEJ: Facebook ===
MASA: Isnin 8.30 malam
VISUAL: /root/.openclaw/workspace-editor/poster/promo.png
CAPTION:
Rumah selamat, hati tenang.
Pakej 4 kamera Tiandy.

HASHTAG:
#cctv #tiandy
=== PAKEJ: WhatsApp Status ===
MASA: Isnin 9 malam
VISUAL: tiada
CAPTION:
Pakej CCTV 4 kamera. Balas status ni!
HASHTAG:
tiada
NOTA: Semak harga sebelum post.`;

test('pecah hasil Haq kepada pakej setiap platform', () => {
  const r = parsePackages(SAMPLE);
  assert.equal(r.sections.length, 2);
  const [fb, wa] = r.sections;
  assert.equal(fb.label, 'Facebook · Isnin 8.30 malam');
  assert.equal(fb.platform, 'fb');
  assert.equal(fb.visual, '/root/.openclaw/workspace-editor/poster/promo.png');
  assert.equal(fb.text, 'Rumah selamat, hati tenang.\nPakej 4 kamera Tiandy.\n\n#cctv #tiandy');
  assert.equal(wa.platform, 'wa_status');
  assert.equal(wa.visual, null);
  assert.equal(wa.text, 'Pakej CCTV 4 kamera. Balas status ni!');
  assert.equal(r.nota, 'Semak harga sebelum post.');
});

test('hasil tanpa pakej: tiada pecahan, PWA tunjuk teks penuh', () => {
  assert.equal(parsePackages('Ini cadangan biasa sahaja.'), null);
  assert.equal(parsePackages(null), null);
  assert.equal(parsePackages('=== PAKEJ: Facebook ===\nMASA: esok\nCAPTION:\n\nHASHTAG:\n#a'), null);
});

test('pakej tanpa HASHTAG: caption sampai hujung', () => {
  const r = parsePackages('=== PAKEJ: TikTok ===\nCAPTION:\nHook kuat\nbaris dua');
  assert.equal(r.sections[0].text, 'Hook kuat\nbaris dua');
  assert.equal(r.sections[0].label, 'TikTok');
});
