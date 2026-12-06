import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { loadNames, saveName, cleanName, DEFAULT_NAMES } from '../names.js';

const fresh = () => makeStore(openDb(':memory:'));

test('nama asal bila belum diedit', () => {
  assert.deepEqual(loadNames(fresh()), DEFAULT_NAMES);
});

test('simpan, kekal untuk agent lain, dan kosong kembali ke nama asal', () => {
  const store = fresh();
  let n = saveName(store, 'writer', '  Kak   Siti ');
  assert.equal(n.writer, 'Kak Siti');
  assert.equal(n.ceo, 'CEO');
  n = saveName(store, 'ceo', 'Boss Ketick');
  assert.equal(loadNames(store).writer, 'Kak Siti');
  assert.equal(loadNames(store).ceo, 'Boss Ketick');
  n = saveName(store, 'writer', '   ');
  assert.equal(n.writer, 'Writer');
  assert.deepEqual(store.getSetting('names'), { ceo: 'Boss Ketick' });
});

test('nama dibersihkan dan dihadkan', () => {
  assert.equal(cleanName('<b>Ali</b>\n*bold*_x_'), 'bAli/bboldx');
  assert.equal(cleanName('a'.repeat(40)).length, 20);
  assert.equal(cleanName(null), '');
});

test('id agent tidak sah ditolak', () => {
  assert.throws(() => saveName(fresh(), 'hacker', 'x'), e => e.code === 404);
  assert.throws(() => saveName(fresh(), '__proto__', 'x'), e => e.code === 404);
});
