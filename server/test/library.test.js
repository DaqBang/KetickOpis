import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { saveSettings } from '../settings.js';
import { refsBlock, today, addDays } from '../library.js';
import { parseCalendar, detectFormat } from '../formats.js';

const CAL = '=== POST 1 ===\nTARIKH: 2026-12-08\nPLATFORM: Facebook\nCAPTION:\nTips CCTV\nHASHTAG: #cctv\nVISUAL: rumah teres\n\n**POST 2**\nTARIKH: **2026-12-09 (Selasa)**\nPLATFORM: Instagram\nCAPTION: Promosi\n=== POST 3 ===\nTARIKH: esok\nCAPTION: Tanpa tarikh';

test('pecah kalendar: tarikh, platform, visual, caption + hashtag', () => {
  const p = parseCalendar(CAL);
  assert.equal(p.length, 3);
  assert.deepEqual(p[0], { tarikh: '2026-12-08', platform: 'Facebook', visual: 'rumah teres', text: 'Tips CCTV\n\n#cctv' });
  assert.equal(p[1].tarikh, '2026-12-09');
  assert.equal(p[2].tarikh, null);
  assert.deepEqual(parseCalendar('tiada post'), []);
  assert.equal(detectFormat('Tulis 7 caption untuk minggu depan'), 'kalendar');
  assert.equal(detectFormat('Buat content plan sebulan'), 'kalendar');
});

test('tarikh Malaysia dan tambah hari', () => {
  assert.equal(today(new Date('2026-12-06T17:00:00Z')), '2026-12-07');
  assert.equal(addDays('2026-12-30', 3), '2027-01-02');
});

test('pustaka: simpan, tiada pendua, cari, tapis, bintang, kemas kini, padam', () => {
  const { lib } = makeStore(openDb(':memory:'));
  const [a] = lib.addFromWriter(1, 'caption_ig', 'CAPTION:\nPasang CCTV\nHASHTAG: #cctv');
  assert.equal(lib.get(a).text, 'Pasang CCTV\n\n#cctv');
  assert.deepEqual(lib.addFromWriter(2, 'caption_ig', 'CAPTION:\nPasang CCTV\nHASHTAG: #cctv'), []);
  const [b] = lib.addFromWriter(2, 'iklan', 'TEKS UTAMA PENDEK: x\nTAJUK: y');
  assert.match(lib.get(b).text, /TAJUK: y/); // iklan: teks penuh
  assert.equal(lib.list({ q: 'pasang' }).length, 1);
  assert.equal(lib.list({ format: 'iklan' })[0].id, b);
  lib.update(a, { starred: true });
  assert.deepEqual(lib.list({ starred: true }).map(x => x.id), [a]);
  assert.deepEqual(lib.examples('caption_ig').map(x => x.id), [a]);
  assert.deepEqual(lib.examples('iklan'), []);
  assert.throws(() => lib.update(a, { tarikh: '8/12/2026' }), /YYYY-MM-DD/);
  assert.throws(() => lib.update(a, { status: 'entah' }), /Status/);
  assert.throws(() => lib.update(999, {}), /Tiada item/);
  assert.equal(lib.update(a, { tarikh: '2026-12-10', status: 'dipost' }).status, 'dipost');
  lib.remove(b);
  assert.equal(lib.get(b), null);
});

test('kalendar: satu item bagi setiap post, berjadual ikut tarikh', () => {
  const { lib } = makeStore(openDb(':memory:'));
  const ids = lib.addFromWriter(5, 'kalendar', CAL);
  assert.equal(ids.length, 3);
  assert.deepEqual(lib.list({ kalendar: true }).map(x => x.tarikh), ['2026-12-08', '2026-12-09']);
  assert.deepEqual(lib.upcoming(7, '2026-12-08').map(x => x.platform), ['Facebook', 'Instagram']);
  assert.deepEqual(lib.upcoming(1, '2026-12-09').map(x => x.platform), ['Instagram']);
});

test('rujukan "pustaka #id" dalam arahan', () => {
  const { lib } = makeStore(openDb(':memory:'));
  const [a] = lib.addFromWriter(1, 'caption_fb', 'CAPTION: Asal\nHASHTAG: #a');
  assert.match(refsBlock(lib, `Tulis versi raya dari Pustaka #${a} dan pustaka 99`), new RegExp(`#${a} \\(Caption Facebook\\):\\n"""\\nAsal\\n\\n#a`));
  assert.equal(refsBlock(lib, 'tiada rujukan'), '');
});

test('tugasan siap: hasil Writer masuk Pustaka; contoh ⭐ dan rujukan sampai kepada agent', async () => {
  const store = makeStore(openDb(':memory:'));
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.', approval: { agents: [] } });
  const [star] = store.lib.addFromWriter(null, 'kalendar', '=== POST 1 ===\nTARIKH: 2026-01-01\nCAPTION: GAYA-BINTANG\n=== POST 2 ===\nCAPTION: lain');
  store.lib.update(star, { starred: true });
  const calls = [];
  let n = 0;
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: n++ === 0 ? '{"reply":"ok","steps":[{"agent":"writer","format":"kalendar","task":"Kalendar 2 hari"}]}' : '{"summary":"Siap","redo":[]}' };
    return { text: CAL };
  };
  const office = createOffice({ store, runAgent });
  const lib = new Promise(res => office.bus.on('event', e => { if (e.type === 'library') res(e); }));
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  office.submit(`Buat kalendar minggu depan, ikut pustaka #${star}`);
  const ev = await lib; await done;
  assert.equal(ev.ids.length, 3);
  assert.match(calls[0].msg, /Rujukan dari Pustaka[^]*GAYA-BINTANG/); // CEO nampak rujukan
  const w = calls.find(c => c.agent === 'writer').msg;
  assert.match(w, /Contoh tulisan pilihan pemilik[^]*GAYA-BINTANG/);
  assert.match(w, /Hari ini \d{4}-\d{2}-\d{2}/);
  assert.doesNotMatch(w, /VERSI/);
  assert.equal(store.lib.list({ kalendar: true }).length, 3); // 2 baru + 1 bintang
});
