import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings, saveSettings } from '../settings.js';
import { loadWriter, saveWriter, checkWriting, wordList, WRITER_DEFAULTS } from '../writer.js';

const base = { ...WRITER_DEFAULTS };

test('tetapan Writer default bila belum disimpan', () => {
  const store = makeStore(openDb(':memory:'));
  assert.deepEqual(loadWriter(store), WRITER_DEFAULTS);
  assert.equal(loadSettings(store).writer.bahasa, 'santai');
});

test('simpan tetapan Writer, kemudian baca semula', () => {
  const store = makeStore(openDb(':memory:'));
  const w = saveWriter(store, { ...base, bahasa: 'rojak', emoji: 'tiada', cta: '  WhatsApp 012-3456789 ', larangan: 'murah gila\nterbaik di dunia' });
  assert.equal(w.bahasa, 'rojak');
  assert.equal(w.cta, 'WhatsApp 012-3456789');
  assert.equal(loadWriter(store).emoji, 'tiada');
});

test('simpan Tetapan CEO tidak padam Tetapan Writer', () => {
  const store = makeStore(openDb(':memory:'));
  saveWriter(store, { ...base, cta: 'CTA-SAYA' });
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.' });
  assert.equal(loadSettings(store).writer.cta, 'CTA-SAYA');
});

test('tetapan Writer tidak sah ditolak', () => {
  const store = makeStore(openDb(':memory:'));
  assert.throws(() => saveWriter(store, { ...base, prompt: '  ' }), /Prompt Writer kosong/);
  assert.throws(() => saveWriter(store, { ...base, bahasa: 'jawa' }), /bahasa tidak sah/);
  assert.throws(() => saveWriter(store, { ...base, emoji: 'x' }), /emoji tidak sah/);
  assert.throws(() => saveWriter(store, { ...base, cta: 'x'.repeat(301) }), /CTA/);
  assert.throws(() => saveWriter(store, { ...base, nada: 5 }), /mesti teks/);
});

test('senarai perkataan: baris atau koma, tanpa ulang', () => {
  assert.deepEqual(wordList('Tiandy, CCTV\n Tiandy \n\npasang percuma'), ['Tiandy', 'CCTV', 'pasang percuma']);
});

test('semak hasil: larangan ikut perkataan penuh, tidak kira huruf besar', () => {
  const w = { ...base, larangan: 'murah\nterbaik di dunia', wajib: 'Tiandy, waranti' };
  const r = checkWriting('CCTV TIANDY paling MURAH! Kamera Terbaik di dunia.', w);
  assert.deepEqual(r.banned, ['murah', 'terbaik di dunia']);
  assert.deepEqual(r.missing, ['waranti']);
  // "murahan" bukan "murah"
  assert.deepEqual(checkWriting('Bukan barang murahan', w).banned, []);
});

test('Tetapan Writer sampai kepada Writer sahaja, dan CEO dapat semakan automatik', async () => {
  const store = makeStore(openDb(':memory:'));
  saveWriter(store, { ...base, prompt: 'PROMPT-WRITER-SAYA', bahasa: 'bi', cta: 'Call us now', larangan: 'murah' });
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: calls.length === 1 ? '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis caption"},{"agent":"editor","task":"Poster"}]}' : '{"summary":"Siap","redo":[]}' };
    return { text: agent === 'writer' ? 'CCTV paling murah!' : 'poster siap' };
  };
  const office = createOffice({ store, runAgent });
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  office.submit('Buat caption dan poster');
  await done;
  const w = calls.find(c => c.agent === 'writer'), ed = calls.find(c => c.agent === 'editor');
  assert.match(w.msg, /^PROMPT-WRITER-SAYA/);
  assert.match(w.msg, /Bahasa: English/);
  assert.match(w.msg, /Call us now/);
  assert.match(w.msg, /JANGAN guna perkataan ini langsung: murah/);
  assert.doesNotMatch(ed.msg, /PROMPT-WRITER-SAYA/);
  const review = calls.at(-1);
  assert.equal(review.agent, 'ceo');
  assert.match(review.msg, /Langkah 1: ada perkataan LARANGAN: murah/);
});
