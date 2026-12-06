import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { saveSettings, loadSettings } from '../settings.js';

const PLAN = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis caption"},{"agent":"editor","task":"Buat poster"}]}';

function setup(ceoReplies, { worker } = {}) {
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') {
      const r = ceoReplies.shift();
      if (r instanceof Error) { ceoReplies.unshift(r); throw r; } // ralat kekal untuk setiap cubaan
      return { text: r };
    }
    return { text: worker ? worker(agent, calls.length) : `hasil ${agent} #${calls.length}` };
  };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent, retryDelays: [0] });
  const finished = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && (e.status === 'done' || e.status === 'error')) res(e); }));
  return { calls, store, office, finished };
}

test('CEO semak: semua elok, laporan disimpan', async () => {
  const { calls, store, office, finished } = setup([PLAN, '{"summary":"Semua siap, boss.","redo":[]}']);
  const t = office.submit('Kempen');
  const ev = await finished;
  assert.equal(ev.summary, 'Semua siap, boss.');
  assert.equal(store.task(t.id).summary, 'Semua siap, boss.');
  assert.deepEqual(calls.map(c => c.agent), ['ceo', 'writer', 'editor', 'ceo']);
});

test('CEO minta pembetulan: agent buat semula dengan komen, kemudian semakan akhir', async () => {
  const { calls, store, office, finished } = setup([
    PLAN,
    '{"summary":"x","redo":[{"step":1,"feedback":"Harga salah, guna RM1,299"}]}',
    '{"summary":"Siap selepas pembetulan."}',
  ]);
  const t = office.submit('Kempen');
  await finished;
  assert.deepEqual(calls.map(c => c.agent), ['ceo', 'writer', 'editor', 'ceo', 'writer', 'ceo']);
  assert.match(calls[4].msg, /Harga salah, guna RM1,299/);
  // Semakan akhir tidak benarkan pembetulan lagi, dan nampak hasil baharu.
  assert.match(calls[5].msg, /semakan terakhir/);
  assert.match(calls[5].msg, /hasil writer #5/);
  const task = store.task(t.id);
  assert.equal(task.status, 'done');
  assert.equal(task.summary, 'Siap selepas pembetulan.');
  assert.deepEqual(task.steps.map(s => [s.seq, s.agent]), [[1, 'writer'], [2, 'editor'], [3, 'writer']]);
  assert.match(task.steps[2].task, /^Pembetulan: Harga salah/);
});

test('semakan CEO gagal: tugasan tetap siap', async () => {
  const { store, office, finished } = setup([PLAN, new Error('timeout')]);
  const t = office.submit('Kempen');
  const ev = await finished;
  assert.equal(ev.status, 'done');
  assert.equal(store.task(t.id).summary, null);
  assert.equal(office.agents().find(a => a.id === 'ceo').status, 'idle');
});

test('semakan dimatikan dalam tetapan: tiada panggilan CEO kedua', async () => {
  const { calls, store, office, finished } = setup([PLAN]);
  saveSettings(store, { ...loadSettings(store), review: { enabled: false } });
  office.submit('Kempen');
  await finished;
  assert.deepEqual(calls.map(c => c.agent), ['ceo', 'writer', 'editor']);
});

test('nombor langkah luar julat dan pendua diabaikan', async () => {
  const { calls, office, finished } = setup([
    PLAN,
    '{"summary":"x","redo":[{"step":9,"feedback":"a"},{"step":2,"feedback":"b"},{"step":2,"feedback":"c"},{"step":1,"feedback":""}]}',
    '{"summary":"ok"}',
  ]);
  office.submit('Kempen');
  await finished;
  assert.deepEqual(calls.map(c => c.agent), ['ceo', 'writer', 'editor', 'ceo', 'editor', 'ceo']);
});

test('tetapan semakan disahkan', () => {
  const store = makeStore(openDb(':memory:'));
  const base = loadSettings(store);
  assert.throws(() => saveSettings(store, { ...base, review: { maxRounds: 5 } }), /0 hingga 2/);
  assert.throws(() => saveSettings(store, { ...base, review: { prompt: '  ' } }), /Prompt semakan kosong/);
  const s = saveSettings(store, { ...base, review: { enabled: false, maxRounds: 0 } });
  assert.deepEqual([s.review.enabled, s.review.maxRounds], [false, 0]);
  // Klien lama yang tidak hantar `review`: nilai kekal.
  assert.equal(saveSettings(store, { company: base.company, ceoPrompt: 'x' }).review.enabled, false);
});
