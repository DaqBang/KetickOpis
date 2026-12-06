import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { classify } from '../recovery.js';
import { saveSettings, loadSettings } from '../settings.js';

const PLAN = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis"},{"agent":"editor","task":"Poster"}]}';

function setup(behaviour) {
  const calls = [];
  const runAgent = async (agent, msg) => { calls.push(agent); return behaviour(agent, calls.length, msg); };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent, retryDelays: [0] });
  const events = [];
  office.bus.on('event', e => events.push(e));
  const next = status => new Promise(res => { const f = e => { if (e.type === 'task' && e.status === status) { office.bus.off('event', f); res(e); } }; office.bus.on('event', f); });
  return { calls, store, office, events, next };
}

test('classify: jenis ralat dan nasihat', () => {
  assert.deepEqual([classify(new Error('missing-provider-auth')).kind, classify(new Error('x')).retry], ['auth', true]);
  assert.equal(classify(new Error('missing-provider-auth'), 'editor').retry, false);
  assert.match(classify(new Error('missing-provider-auth'), 'editor').hint, /--agent editor paste-token/);
  assert.equal(classify(new Error('connect ECONNREFUSED 127.0.0.1:18789')).kind, 'gateway');
  assert.equal(classify(new Error('429 Too Many Requests')).slow, true);
  assert.equal(classify(new Error('Agent writer tidak menjawab (timeout 660 saat)')).kind, 'timeout');
});

test('ralat sementara: cuba semula automatik, tugasan siap', async () => {
  let failed = 0;
  const { calls, store, office, events, next } = setup(agent => {
    if (agent === 'ceo') return { text: calls.length === 1 ? PLAN : '{"summary":"ok","redo":[]}' };
    if (agent === 'editor' && failed++ < 2) throw new Error('connect ECONNREFUSED 127.0.0.1:18789');
    return { text: 'hasil ' + agent };
  });
  const done = next('done');
  const t = office.submit('Kempen');
  await done;
  assert.deepEqual(calls, ['ceo', 'writer', 'editor', 'editor', 'editor', 'ceo']);
  const r = events.filter(e => e.type === 'retry');
  assert.deepEqual(r.map(e => [e.agent, e.attempt, e.kind]), [['editor', 1, 'gateway'], ['editor', 2, 'gateway']]);
  assert.equal(store.task(t.id).status, 'done');
});

test('ralat auth: tiada cubaan semula, nasihat dalam ralat; Cuba semula sambung dari langkah gagal', async () => {
  let authOk = false;
  const { calls, store, office, next } = setup(agent => {
    if (agent === 'ceo') return { text: calls.filter(a => a === 'ceo').length === 1 ? PLAN : '{"summary":"Siap selepas cuba semula","redo":[]}' };
    if (agent === 'editor' && !authOk) throw new Error('missing-provider-auth');
    return { text: 'hasil ' + agent };
  });
  const err = next('error');
  const t = office.submit('Kempen');
  const ev = await err;
  assert.equal(ev.kind, 'auth');
  assert.match(store.task(t.id).error, /Nasihat: .*openclaw models auth --agent editor/);
  assert.deepEqual(calls, ['ceo', 'writer', 'editor']);
  authOk = true;
  const done = next('done');
  office.retry(t.id);
  const d = await done;
  assert.equal(d.summary, 'Siap selepas cuba semula');
  // CEO tidak merancang semula dan Writer tidak diulang.
  assert.deepEqual(calls.slice(3), ['editor', 'ceo']);
  assert.deepEqual(store.task(t.id).steps.map(s => [s.agent, s.status]), [['writer', 'done'], ['editor', 'error'], ['editor', 'done']]);
  assert.throws(() => office.retry(t.id), /tidak gagal/);
});

test('perancangan CEO gagal: Cuba semula rancang dari awal', async () => {
  let n = 0;
  const { calls, office, next } = setup(agent => {
    if (agent === 'ceo') { if (n++ === 0) throw new Error('missing-provider-auth'); return { text: n === 2 ? PLAN : '{"summary":"ok","redo":[]}' }; }
    return { text: 'x' };
  });
  const err = next('error');
  const t = office.submit('Kempen');
  await err;
  const done = next('done');
  office.retry(t.id);
  await done;
  assert.deepEqual(calls, ['ceo', 'ceo', 'writer', 'editor', 'ceo']);
});

test('tetapan cubaan semula: 0 bermaksud terus gagal', async () => {
  const { calls, store, office, next } = setup(agent => {
    if (agent === 'ceo') return { text: PLAN };
    throw new Error('timeout');
  });
  saveSettings(store, { ...loadSettings(store), recovery: { retries: 0 } });
  const err = next('error');
  office.submit('Kempen');
  await err;
  assert.deepEqual(calls, ['ceo', 'writer']);
  assert.throws(() => saveSettings(store, { ...loadSettings(store), recovery: { retries: 9 } }), /0 hingga 3/);
});
