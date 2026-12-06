import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings, saveSettings, DEFAULTS } from '../settings.js';

test('tetapan default bila belum disimpan', () => {
  const store = makeStore(openDb(':memory:'));
  const s = loadSettings(store);
  assert.equal(s.ceoPrompt, DEFAULTS.ceoPrompt);
  assert.equal(s.company.nama, 'DB Smarthome & Security');
});

test('simpan tetapan, kemudian baca semula', () => {
  const store = makeStore(openDb(':memory:'));
  const s = saveSettings(store, { company: { nama: '  Syarikat A ', produk: 'Pakej 4 kamera RM1,299' }, ceoPrompt: 'Kau CEO garang.' });
  assert.equal(s.company.nama, 'Syarikat A');
  assert.equal(s.company.kawasan, '');
  assert.equal(loadSettings(store).ceoPrompt, 'Kau CEO garang.');
});

test('tetapan tidak sah ditolak', () => {
  const store = makeStore(openDb(':memory:'));
  assert.throws(() => saveSettings(store, { company: {}, ceoPrompt: '   ' }), /Prompt CEO kosong/);
  assert.throws(() => saveSettings(store, { company: { nama: 'x'.repeat(201) }, ceoPrompt: 'ok' }), /Nama syarikat/);
  assert.throws(() => saveSettings(store, { company: { nama: 5 }, ceoPrompt: 'ok' }), /mesti teks/);
  assert.throws(() => saveSettings(store, { company: {}, ceoPrompt: 'x'.repeat(6001) }), /terlalu panjang/);
});

test('prompt CEO dan profil syarikat sampai kepada CEO dan agent', async () => {
  const store = makeStore(openDb(':memory:'));
  saveSettings(store, { company: { nama: 'DB Smarthome', produk: 'Pakej 4 kamera RM1,299' }, ceoPrompt: 'PROMPT-KHAS-SAYA' });
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    return { text: agent === 'ceo' ? '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis caption"}]}' : 'siap' };
  };
  const office = createOffice({ store, runAgent });
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  office.submit('Buat caption');
  await done;
  assert.match(calls[0].msg, /^PROMPT-KHAS-SAYA/);
  assert.match(calls[0].msg, /Produk, pakej dan harga: Pakej 4 kamera RM1,299/);
  // Format JSON tetap ada walaupun prompt diedit.
  assert.match(calls[0].msg, /Balas HANYA dengan JSON/);
  assert.match(calls[1].msg, /Nama syarikat: DB Smarthome/);
  // Ruangan kosong tidak ditulis.
  assert.doesNotMatch(calls[0].msg, /Kawasan servis/);
});
