import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { saveSettings, loadSettings } from '../settings.js';

const PLAN = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis caption"},{"agent":"marketer","task":"Post ke Facebook"}]}';

function setup(ceo = [PLAN, '{"summary":"Siap","redo":[]}'], store = makeStore(openDb(':memory:'))) {
  const calls = [];
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    return { text: agent === 'ceo' ? ceo.shift() : `hasil ${agent}` };
  };
  const office = createOffice({ store, runAgent });
  const next = status => new Promise(res => { const f = e => { if (e.type === 'task' && e.status === status) { office.bus.off('event', f); res(e); } }; office.bus.on('event', f); });
  return { calls, store, office, next };
}

test('marketer tunggu kelulusan; tugasan lain dalam barisan tidak tersekat', async () => {
  const ceo = [PLAN, '{"reply":"ok","steps":[{"agent":"writer","task":"Skrip"}]}', '{"summary":"A","redo":[]}', '{"summary":"B","redo":[]}'];
  const { calls, store, office, next } = setup(ceo);
  const aw = next('awaiting');
  const t1 = office.submit('Kempen');
  const ev = await aw;
  assert.equal(ev.agent, 'marketer');
  assert.equal(ev.preview.agent, 'writer');
  assert.equal(store.task(t1.id).status, 'awaiting');
  const d2 = next('done');
  const t2 = office.submit('Skrip video');
  await d2;
  assert.equal(store.task(t2.id).status, 'done');
  assert.ok(!calls.some(c => c.agent === 'marketer'));
  assert.deepEqual(office.awaiting().map(t => t.id), [t1.id]);
});

test('lulus dengan catatan: marketer jalan dengan hasil writer dan catatan pemilik', async () => {
  const { calls, store, office, next } = setup();
  const aw = next('awaiting');
  const t = office.submit('Kempen');
  await aw;
  const done = next('done');
  office.decide(t.id, true, 'Post pukul 8 malam');
  await done;
  const m = calls.find(c => c.agent === 'marketer');
  assert.match(m.msg, /hasil writer/);
  assert.match(m.msg, /Catatan pemilik semasa lulus: Post pukul 8 malam/);
  assert.deepEqual(store.task(t.id).steps.map(s => [s.agent, s.status]), [['writer', 'done'], ['marketer', 'done']]);
  assert.throws(() => office.decide(t.id, true), /tidak menunggu kelulusan/);
});

test('tolak: marketer tidak jalan, CEO dimaklumkan dalam semakan', async () => {
  const { calls, store, office, next } = setup();
  const aw = next('awaiting');
  const t = office.submit('Kempen');
  await aw;
  const done = next('done');
  office.decide(t.id, false, 'Harga belum muktamad');
  await done;
  assert.ok(!calls.some(c => c.agent === 'marketer'));
  assert.match(calls.at(-1).msg, /DITOLAK oleh pemilik[\s\S]*Harga belum muktamad/);
  const steps = store.task(t.id).steps;
  assert.deepEqual(steps.map(s => [s.agent, s.status]), [['writer', 'done'], ['marketer', 'rejected']]);
  assert.match(steps[1].error, /Ditolak oleh pemilik: Harga belum muktamad/);
});

test('server hidup semula: tugasan menunggu masih boleh diluluskan', async () => {
  const db = openDb(':memory:');
  const store = makeStore(db);
  const a = setup(undefined, store);
  const aw = a.next('awaiting');
  const t = a.office.submit('Kempen');
  await aw;
  // Pejabat baharu (macam selepas restart) dengan pangkalan data yang sama.
  const b = setup(['{"summary":"Siap selepas restart","redo":[]}'], store);
  const done = b.next('done');
  b.office.decide(t.id, true);
  const ev = await done;
  assert.equal(ev.summary, 'Siap selepas restart');
  assert.deepEqual(b.calls.map(c => c.agent), ['marketer', 'ceo']);
});

test('CEO minta marketer dibuat semula: diabaikan tanpa kelulusan baharu', async () => {
  const { calls, office, next } = setup([PLAN, '{"summary":"x","redo":[{"step":2,"feedback":"tukar"}]}']);
  const aw = next('awaiting');
  const t = office.submit('Kempen');
  await aw;
  const done = next('done');
  office.decide(t.id, true);
  await done;
  assert.equal(calls.filter(c => c.agent === 'marketer').length, 1);
});

test('tetapan kelulusan: kosongkan senarai, marketer terus jalan', async () => {
  const { calls, store, office, next } = setup();
  saveSettings(store, { ...loadSettings(store), approval: { agents: [] } });
  const done = next('done');
  office.submit('Kempen');
  await done;
  assert.ok(calls.some(c => c.agent === 'marketer'));
  assert.throws(() => saveSettings(store, { ...loadSettings(store), approval: { agents: ['ceo'] } }), /tidak sah/);
});

test('detail CEO dan agent: statistik dan senarai terkini', async () => {
  const { store, office, next } = setup();
  const aw = next('awaiting');
  const t = office.submit('Kempen');
  await aw;
  let d = office.detail('ceo');
  assert.equal(d.agent.name, 'CEO');
  assert.equal(d.stats.total, 1);
  assert.equal(d.stats.awaiting, 1);
  assert.equal(d.stats.today, 1);
  assert.deepEqual(d.recent[0].agents, ['writer']);
  const done = next('done');
  office.decide(t.id, false, 'tak perlu');
  await done;
  d = office.detail('ceo');
  assert.deepEqual([d.stats.done, d.stats.reviewed, d.stats.rejected], [1, 1, 1]);
  assert.equal(d.recent[0].summary, 'Siap');
  const w = office.detail('writer');
  assert.deepEqual([w.stats.done, w.stats.total], [1, 1]);
  assert.equal(w.recent[0].instruction, 'Kempen');
  assert.equal(office.detail('bos'), null);
});
