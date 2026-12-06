import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { extractText, pickJsonObject } from '../openclaw.js';

function waitFor(office, pred) {
  return new Promise(res => office.bus.on('event', e => { if (pred(e)) res(e); }));
}

test('CEO rancang, agent bekerja ikut urutan, hasil diteruskan', async () => {
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: 'Ok!\n{"reply":"Baik boss","steps":[{"agent":"writer","task":"Tulis caption"},{"agent":"marketer","task":"Post"}]}' };
    return { text: `hasil ${agent}` };
  };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  const waiting = waitFor(office, e => e.type === 'task' && e.status === 'awaiting');
  const t = office.submit('Buat kempen');
  await waiting; // marketer perlu kelulusan
  const done = waitFor(office, e => e.type === 'task' && e.status === 'done');
  office.decide(t.id, true);
  await done;
  const task = store.task(t.id);
  assert.equal(task.status, 'done');
  assert.equal(task.reply, 'Baik boss');
  assert.deepEqual(task.steps.map(s => [s.agent, s.status, s.output]), [['writer', 'done', 'hasil writer'], ['marketer', 'done', 'hasil marketer']]);
  assert.deepEqual(calls.map(c => c.agent), ['ceo', 'writer', 'marketer', 'ceo']);
  assert.match(calls[3].msg, /Hasil kerja pasukan/);
  assert.match(calls[2].msg, /hasil writer/);
  assert.equal(office.agents().find(a => a.id === 'writer').done, 1);
});

test('CEO balas bukan JSON: guna kata kunci', async () => {
  const runAgent = async agent => ({ text: agent === 'ceo' ? 'saya akan suruh editor' : 'siap' });
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  const done = waitFor(office, e => e.type === 'task' && e.status === 'done');
  const t = office.submit('Edit poster promosi');
  await done;
  assert.deepEqual(store.task(t.id).steps.map(s => s.agent), ['editor']);
});

test('agent gagal: tugasan ditanda error, agent kembali idle', async () => {
  const runAgent = async agent => {
    if (agent === 'ceo') return { text: '{"reply":"ok","steps":[{"agent":"writer","task":"balas"}]}' };
    throw new Error('missing-provider-auth');
  };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  const done = waitFor(office, e => e.type === 'task' && e.status === 'error');
  const t = office.submit('balas pelanggan');
  await done;
  const task = store.task(t.id);
  assert.equal(task.status, 'error');
  assert.match(task.error, /missing-provider-auth/);
  assert.equal(office.agents().find(a => a.id === 'writer').status, 'idle');
});

test('extractText baca pelbagai bentuk output', () => {
  assert.equal(extractText('{"reply":"hai"}'), 'hai');
  assert.equal(extractText('OpenClaw 2026.10.2\n{"result":{"payloads":[{"text":"satu"},{"text":"dua"}]}}'), 'satu\n\ndua');
  assert.equal(extractText('teks biasa'), 'teks biasa');
  assert.deepEqual(pickJsonObject('x {"a":"}{","b":[1]} y'), { a: '}{', b: [1] });
});
