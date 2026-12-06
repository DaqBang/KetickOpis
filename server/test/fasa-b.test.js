// Fasa B: Writer ke Hanan, visual dipasang pada draf Pustaka, dan semakan visual.
// OPENCLAW_HOME mesti ditetapkan sebelum files.js dimuat, jadi modul dimuat dengan import dinamik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const OC = join(mkdtempSync(join(tmpdir(), 'fb-')), '.openclaw');
const POSTER = join(OC, 'workspace-editor', 'poster');
mkdirSync(POSTER, { recursive: true });
process.env.OPENCLAW_HOME = OC;
const file = (n, buf = 'x') => { const p = join(POSTER, n); writeFileSync(p, buf); return p; };

const { openDb, makeStore } = await import('../db.js');
const { createOffice } = await import('../office.js');
const { saveEditor, EDITOR_DEFAULTS } = await import('../editor.js');
const { workerPrompt, ceoPrompt } = await import('../agents.js');
const { loadSettings } = await import('../settings.js');
const { visualBrief, postSize, MAX_POSTS } = await import('../brief.js');

const fresh = () => makeStore(openDb(':memory:'));
const settings = () => loadSettings(fresh());

const CAL = n => Array.from({ length: n }, (_, i) => `=== POST ${i + 1} ===
TARIKH: 2026-12-${String(8 + i).padStart(2, '0')}
PLATFORM: ${['Facebook', 'Instagram', 'TikTok'][i % 3]}
CAPTION: Caption ke-${i + 1} WhatsApp 012-3456789
HASHTAG: #cctv
VISUAL: idea ${i + 1}`).join('\n');

// ---------- B-7: Writer ke Hanan ----------

test('saiz visual ikut platform post', () => {
  assert.deepEqual(postSize('Facebook'), [1200, 630]);
  assert.deepEqual(postSize('Instagram'), [1080, 1080]);
  assert.deepEqual(postSize('TikTok'), [1080, 1920]);
  assert.deepEqual(postSize('Telegram'), [1080, 1080]);
  assert.deepEqual(postSize(null), [1080, 1080]);
});

test('brief kalendar: satu visual setiap post dengan saiz dan idea, dan had bilangan', () => {
  const b = visualBrief({ agent: 'writer', format: 'kalendar', output: CAL(3) });
  assert.match(b, /Writer rancang 3 post/);
  assert.match(b, /POST 1 \(2026-12-08, Facebook\): saiz 1200 x 630\. Idea visual: idea 1/);
  assert.match(b, /POST 3 \(2026-12-10, TikTok\): saiz 1080 x 1920/);
  assert.match(b, /=== POST n ===/);
  const many = visualBrief({ agent: 'writer', format: 'kalendar', output: CAL(20) });
  assert.match(many, new RegExp(`Writer rancang ${MAX_POSTS} post`));
  assert.doesNotMatch(many, /POST 15/);
});

test('brief ikut jenis tulisan, dan kosong bila bukan Writer atau tiada post', () => {
  assert.match(visualBrief({ agent: 'writer', format: 'skrip_video', output: 'x' }), /BABAK[^]*TEKS SKRIN/);
  assert.match(visualBrief({ agent: 'writer', format: 'iklan', output: 'x' }), /TAJUK[^]*BUTANG/);
  const cap = visualBrief({ agent: 'writer', format: 'caption_ig', output: 'x' });
  assert.match(cap, /daripada Caption Instagram/);
  assert.match(cap, /paling banyak 8 patah perkataan/);
  assert.match(cap, /sama tepat dengan teks Writer/);
  assert.match(visualBrief({ agent: 'writer', format: 'umum', output: 'x' }), /Brief teks visual:/);
  assert.equal(visualBrief({ agent: 'editor', format: 'poster', output: 'x' }), '');
  assert.equal(visualBrief(null), '');
  assert.equal(visualBrief({ agent: 'writer', format: 'kalendar', output: 'tiada post' }), '');
});

test('prompt Editor dapat brief, dan prompt agent lain tidak', () => {
  const prev = { agent: 'writer', format: 'caption_fb', output: 'CAPTION: Promo CCTV' };
  assert.match(workerPrompt({ agent: 'editor', task: 'Poster', format: 'fb_post' }, 'x', prev, settings()), /Brief teks visual \(daripada Caption Facebook\)/);
  assert.doesNotMatch(workerPrompt({ agent: 'marketer', task: 'Post' }, 'x', prev, settings()), /Brief teks visual/);
  assert.doesNotMatch(workerPrompt({ agent: 'editor', task: 'Poster' }, 'x', null, settings()), /Brief teks visual/);
});

test('Marketer dapat teks siap Writer walaupun Editor di tengah', () => {
  const writer = { agent: 'writer', format: 'caption_fb', output: 'CAPTION: Promo CCTV 4 kamera\nHASHTAG: #cctv' };
  const editor = { agent: 'editor', output: `Siap ${POSTER}/x.png` };
  const viaEditor = workerPrompt({ agent: 'marketer', task: 'Post', writer }, 'x', editor, settings());
  assert.match(viaEditor, /Teks siap guna dari Writer[^]*Promo CCTV 4 kamera/);
  assert.match(viaEditor, /x\.png/);
  // Terus selepas Writer: tidak berubah, dan tidak digandakan.
  const direct = workerPrompt({ agent: 'marketer', task: 'Post' }, 'x', writer, settings());
  assert.equal(direct.match(/Teks siap guna dari Writer/g).length, 1);
  // Tiada Writer sebelum ini: tiada blok.
  assert.doesNotMatch(workerPrompt({ agent: 'marketer', task: 'Post' }, 'x', editor, settings()), /Teks siap guna dari Writer/);
});

test('CEO diberitahu cara minta visual untuk tulisan dan kalendar', () => {
  assert.match(ceoPrompt('Buat kalendar', settings()), /satu langkah editor sahaja \(satu visual bagi setiap post\)/);
});

async function run(plan, instruction, { variasi = 1, outputs = {} } = {}) {
  const store = fresh();
  saveEditor(store, { ...EDITOR_DEFAULTS, variasi });
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: calls.filter(c => c.agent === 'ceo').length === 1 ? plan : '{"summary":"Siap","redo":[]}' };
    return { text: outputs[agent] || 'hasil ' + agent };
  };
  const office = createOffice({ store, runAgent });
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && (e.status === 'done' || e.status === 'awaiting' || e.status === 'error')) res(e); }));
  const task = office.submit(instruction);
  const last = await done;
  return { store, office, calls, last, id: task.id };
}

test('alir kalendar ke Editor: brief dihantar, versi tidak diminta walaupun bilangan versi 2', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","task":"Kalendar 3 hari","format":"kalendar"},{"agent":"editor","task":"Buat visual untuk setiap post"}]}';
  const r = await run(plan, 'Kalendar kandungan dengan visual', { variasi: 2, outputs: { writer: CAL(3), editor: `=== POST 1 ===\n${file('p1.png')}` } });
  assert.equal(r.last.status, 'done');
  const ed = r.calls.find(c => c.agent === 'editor').msg;
  assert.match(ed, /Brief kalendar kandungan: Writer rancang 3 post/);
  assert.doesNotMatch(ed, /VERSI visual/);
  assert.equal(r.store.task(r.id).steps[1].variants, null);
});

test('alir Writer, Editor, Marketer: Marketer dapat teks Writer dan fail Editor', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","task":"Caption","format":"caption_fb"},{"agent":"editor","task":"Poster","format":"fb_post"},{"agent":"marketer","task":"Jadualkan post"}]}';
  const r = await run(plan, 'Kempen', { outputs: { writer: 'CAPTION: Promo hebat 4 kamera\nHASHTAG: #cctv', editor: `Siap ${file('fb.png')}` } });
  assert.equal(r.last.status, 'awaiting'); // Marketer menunggu kelulusan
  const prompt = r.calls.filter(c => c.agent === 'marketer').at(0);
  assert.ok(!prompt, 'Marketer belum jalan sebelum lulus');
  r.office.decide(r.id, true);
  await new Promise(res => r.office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  const mk = r.calls.find(c => c.agent === 'marketer').msg;
  assert.match(mk, /Teks siap guna dari Writer[^]*Promo hebat 4 kamera/);
  assert.match(mk, /fb\.png/);
});

// ---------- B-8: visual dipasang pada draf Pustaka ----------

test('kalendar: visual dipasang pada draf ikut penanda POST, urutan tak perlu sama', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","task":"Kalendar 3 hari","format":"kalendar"},{"agent":"editor","task":"Buat visual untuk setiap post"}]}';
  const ed = `=== POST 2 ===\n${file('k2.png')}\n=== POST 1 ===\n${file('k1.png')}\n=== POST 3 ===\nTiada fail`;
  const r = await run(plan, 'Kalendar dengan visual', { outputs: { writer: CAL(3), editor: ed } });
  assert.equal(r.last.status, 'done');
  const items = r.store.lib.list({ agent: 'writer' }).sort((a, b) => a.tarikh.localeCompare(b.tarikh));
  assert.equal(items.length, 3);
  assert.deepEqual(items[0].media.map(p => p.split('/').pop()), ['k1.png']);
  assert.deepEqual(items[1].media.map(p => p.split('/').pop()), ['k2.png']);
  assert.deepEqual(items[2].media, []);
  // Hasil Editor sendiri masih disimpan sebagai item visual.
  assert.equal(r.store.lib.list({ agent: 'editor' }).length, 1);
});

test('kalendar tanpa penanda: dipasang ikut urutan bila bilangan fail sama dengan bilangan post', () => {
  const store = fresh();
  const ids = store.lib.addFromWriter(1, 'kalendar', CAL(2));
  const n = store.lib.pairMedia(ids, `${file('o1.png')}\n${file('o2.png')}`);
  assert.equal(n, 2);
  assert.match(store.lib.get(ids[0]).media[0], /o1\.png$/);
  assert.match(store.lib.get(ids[1]).media[0], /o2\.png$/);
});

test('bilangan fail tidak sepadan dan tiada penanda: tiada apa dipasang (elak salah padan)', () => {
  const store = fresh();
  const ids = store.lib.addFromWriter(1, 'kalendar', CAL(3));
  assert.equal(store.lib.pairMedia(ids, `${file('s1.png')}\n${file('s2.png')}`), 0);
  assert.deepEqual(store.lib.get(ids[0]).media, []);
});

test('caption tunggal menerima semua fail Editor, dan fail luar ruang kerja diabaikan', () => {
  const store = fresh();
  const ids = store.lib.addFromWriter(1, 'caption_fb', 'CAPTION: Promo\nHASHTAG: #a');
  const n = store.lib.pairMedia(ids, `${file('c1.png')} ${file('c2.png')} /etc/passwd`);
  assert.equal(n, 1);
  const m = store.lib.get(ids[0]).media;
  assert.equal(m.length, 2);
  assert.ok(m.every(p => p.startsWith(OC)));
});

test('pairMedia tanpa fail atau tanpa item pulang 0', () => {
  const store = fresh();
  const ids = store.lib.addFromWriter(1, 'caption_fb', 'CAPTION: x');
  assert.equal(store.lib.pairMedia(ids, 'Siap, tiada fail'), 0);
  assert.equal(store.lib.pairMedia([], file('z.png')), 0);
  assert.equal(store.lib.pairMedia([9999], file('z.png')), 0);
});

test('Marketer tidak membuat salah padan: Editor tanpa Writer sebelumnya tidak memasang media', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"editor","task":"Poster","format":"poster"}]}';
  const r = await run(plan, 'Poster', { outputs: { editor: `Siap ${file('solo.png')}` } });
  assert.equal(r.last.status, 'done');
  assert.equal(r.store.lib.list({ agent: 'writer' }).length, 0);
  assert.equal(r.store.lib.list({ agent: 'editor' }).length, 1);
});

// ---------- B-9: semakan visual oleh CEO ----------

const { imageSize, checkVisuals } = await import('../visualcheck.js');
const { reviewPrompt } = await import('../agents.js');

// PNG minimum dengan kepala sah: cukup untuk bacaan saiz.
const png = (w, h) => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20);
  return b;
};
const jpeg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0, 0xff, 0xc0, 0x00, 0x0b, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0]);

test('imageSize baca PNG, JPEG dan GIF, dan null untuk yang tak dikenali', () => {
  assert.deepEqual(imageSize(png(1080, 1350)), [1080, 1350]);
  assert.deepEqual(imageSize(jpeg(1200, 630)), [1200, 630]);
  const gif = Buffer.alloc(10); gif.write('GIF89a', 0, 'latin1'); gif.writeUInt16LE(320, 6); gif.writeUInt16LE(200, 8);
  assert.deepEqual(imageSize(gif), [320, 200]);
  assert.equal(imageSize(Buffer.from('bukan gambar')), null);
});

test('saiz salah dikesan, saiz betul senyap', () => {
  const bad = file('sal.png', png(1000, 1000)), good = file('btl.png', png(1080, 1080));
  const notes = checkVisuals([{ agent: 'editor', format: 'ig_post', output: `a ${bad}` }], {});
  assert.match(notes, /Langkah 1: sal\.png bersaiz 1000 x 1000 tetapi patut 1080 x 1080/);
  assert.equal(checkVisuals([{ agent: 'editor', format: 'ig_post', output: `a ${good}` }], {}), '');
});

test('gambar terlalu kecil tanpa jenis dikesan; tiada fail dilapor; video dilangkau', () => {
  assert.match(checkVisuals([{ agent: 'editor', output: file('kcl.png', png(200, 150)) }], {}), /terlalu kecil/);
  assert.match(checkVisuals([{ agent: 'editor', output: 'siap, tiada laluan' }], {}), /tiada fail ditemui/);
  assert.equal(checkVisuals([{ agent: 'editor', format: 'video_reel', output: 'x' }], {}), '');
});

test('kalendar: saiz dibanding ikut platform post (TikTok 1080x1920, Facebook 1200x630)', () => {
  const tt = file('kt.png', png(1080, 1080)), fb = file('kf.png', png(1200, 630));
  const out = `=== POST 1 ===\n${fb}\n=== POST 3 ===\n${tt}`;
  const notes = checkVisuals([{ agent: 'writer', format: 'kalendar', output: CAL(3) }, { agent: 'editor', output: out }], {});
  assert.match(notes, /kt\.png bersaiz 1080 x 1080 tetapi patut 1080 x 1920/);
  assert.doesNotMatch(notes, /kf\.png/);
});

test('logo tiada dilapor', () => {
  const notes = checkVisuals([{ agent: 'editor', format: 'ig_post', output: file('lg.png', png(1080, 1080)) }], { editor: { logo: '/tmp/tiada-logo.png' } });
  assert.match(notes, /fail logo[^]*tidak ditemui/);
});

test('prompt semakan CEO ada nota automatik dan senarai semak bila ada Editor, dan tiada bila tiada', () => {
  const s = settings();
  const bad = file('rv.png', png(900, 900));
  const withEd = reviewPrompt('Poster', [{ agent: 'editor', task: 'Poster', format: 'ig_post', output: bad }], s);
  assert.match(withEd, /Semakan automatik visual Editor/);
  assert.match(withEd, /bersaiz 900 x 900/);
  assert.match(withEd, /SEMAKAN:/);
  const noEd = reviewPrompt('Tulis', [{ agent: 'writer', task: 'x', output: 'CAPTION: a' }], s);
  assert.doesNotMatch(noEd, /visual Editor|SEMAKAN:/);
});

test('Editor diminta tulis baris SEMAKAN untuk gambar tetapi bukan video', () => {
  const s = settings();
  assert.match(workerPrompt({ agent: 'editor', task: 'p', format: 'ig_post' }, 'a', null, s), /baris "SEMAKAN:"/);
  assert.doesNotMatch(workerPrompt({ agent: 'editor', task: 'v', format: 'video_reel' }, 'a', null, s), /baris "SEMAKAN:"/);
});
