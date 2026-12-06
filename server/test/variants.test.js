import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { saveSettings } from '../settings.js';
import { saveWriter, loadWriter, splitVariants, WRITER_DEFAULTS } from '../writer.js';

const V2 = '=== VERSI 1 ===\nCAPTION:\nSatu\nHASHTAG: #a\n\n**VERSI 2**\nCAPTION:\nDua\nHASHTAG: #b';

test('pecah versi: penanda berbeza, kurang dari 2 versi bukan versi', () => {
  assert.deepEqual(splitVariants(V2), ['CAPTION:\nSatu\nHASHTAG: #a', 'CAPTION:\nDua\nHASHTAG: #b']);
  assert.deepEqual(splitVariants('## Versi 1:\nA\n## Versi 2:\nB\n## Versi 3:\nC\n## Versi 4:\nD'), ['A', 'B', 'C']);
  assert.deepEqual(splitVariants('=== VERSI 1 ===\nA'), []);
  assert.deepEqual(splitVariants('Versi 2 lebih baik dari versi 1'), []);
});

test('tetapan bilangan versi: default 1, had 3, klien lama tidak hantar', () => {
  const store = makeStore(openDb(':memory:'));
  assert.equal(loadWriter(store).variasi, 1);
  saveWriter(store, { ...WRITER_DEFAULTS, variasi: 3 });
  saveWriter(store, { ...WRITER_DEFAULTS, variasi: undefined });
  assert.equal(loadWriter(store).variasi, 3);
  assert.throws(() => saveWriter(store, { ...WRITER_DEFAULTS, variasi: 4 }), /1 hingga 3/);
});

function setup({ variasi = 2, writer = V2, plan = '{"reply":"ok","steps":[{"agent":"writer","format":"caption_fb","task":"Caption"},{"agent":"marketer","task":"Post"}]}', approval = [] } = {}) {
  const store = makeStore(openDb(':memory:'));
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.', approval: { agents: approval } });
  saveWriter(store, { ...WRITER_DEFAULTS, variasi });
  const calls = [];
  let n = 0;
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: n++ === 0 ? plan : '{"summary":"Siap","redo":[]}' };
    return { text: agent === 'writer' ? writer : 'dipost' };
  };
  const office = createOffice({ store, runAgent });
  const wait = status => new Promise(res => { const f = e => { if (e.type === 'task' && e.status === status) { office.bus.off('event', f); res(e); } }; office.bus.on('event', f); });
  return { store, office, calls, wait };
}

test('2 versi: tugasan berhenti, pemilik pilih, Marketer terima versi dipilih', async () => {
  const { store, office, calls, wait } = setup();
  const aw = wait('awaiting');
  const t = office.submit('Caption FB dan post');
  const e = await aw;
  assert.equal(e.choose, true);
  assert.equal(e.variants.length, 2);
  assert.match(calls.find(c => c.agent === 'writer').msg, /Tulis 2 VERSI[^]*=== VERSI 2 ===/);
  assert.equal(calls.some(c => c.agent === 'marketer'), false);
  assert.equal(store.task(t.id).status, 'awaiting');
  assert.throws(() => office.decide(t.id, true), /pilih versi Writer dulu/);
  assert.throws(() => office.choose(t.id, 3), /versi 1 hingga 2/);
  const done = wait('done');
  office.choose(t.id, 2);
  await done;
  assert.match(calls.find(c => c.agent === 'marketer').msg, /Teks siap guna dari Writer[^]*Dua\n\n#b/);
  assert.doesNotMatch(calls.find(c => c.agent === 'marketer').msg, /Satu/);
  const w = store.task(t.id).steps.find(s => s.agent === 'writer');
  assert.equal(w.chosen, 2);
  assert.equal(w.output, 'CAPTION:\nDua\nHASHTAG: #b');
  assert.equal(JSON.parse(w.variants).length, 2);
  assert.throws(() => office.choose(t.id, 1), /tidak menunggu pilihan/);
});

test('1 versi (default): tiada henti walaupun Writer tulis penanda versi', async () => {
  const { office, calls, wait } = setup({ variasi: 1 });
  const done = wait('done');
  office.submit('Caption');
  await done;
  assert.doesNotMatch(calls.find(c => c.agent === 'writer').msg, /VERSI/);
  assert.ok(calls.some(c => c.agent === 'marketer'));
});

test('Writer tak ikut format versi: terus sambung tanpa henti', async () => {
  const { office, wait } = setup({ writer: 'CAPTION:\nSatu sahaja' });
  const done = wait('done');
  office.submit('Caption');
  await done;
});

test('pilih versi, kemudian kelulusan Marketer masih diminta', async () => {
  const { store, office, calls, wait } = setup({ approval: ['marketer'] });
  let aw = wait('awaiting');
  const t = office.submit('Caption dan post');
  await aw;
  aw = wait('awaiting');
  office.choose(t.id, 1);
  const e = await aw;
  assert.equal(e.agent, 'marketer');
  assert.equal(e.choose, undefined);
  assert.match(e.preview.output, /Satu/);
  const done = wait('done');
  office.decide(t.id, true);
  await done;
  assert.ok(calls.some(c => c.agent === 'marketer'));
  assert.equal(store.task(t.id).status, 'done');
});

test('pembetulan CEO pada Writer minta satu versi sahaja', async () => {
  const store = makeStore(openDb(':memory:'));
  saveSettings(store, { company: {}, ceoPrompt: 'Kau CEO.', approval: { agents: [] } });
  saveWriter(store, { ...WRITER_DEFAULTS, variasi: 2 });
  const ceo = ['{"reply":"ok","steps":[{"agent":"writer","format":"caption_fb","task":"Caption"}]}', '{"summary":"A","redo":[{"step":1,"feedback":"Pendekkan"}]}', '{"summary":"B"}'];
  const calls = [];
  const office = createOffice({ store, runAgent: async (agent, msg) => { calls.push({ agent, msg }); return { text: agent === 'ceo' ? ceo.shift() : V2 }; } });
  const aw = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'awaiting') res(); }));
  const t = office.submit('Caption');
  await aw;
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  office.choose(t.id, 1);
  await done;
  const w = calls.filter(c => c.agent === 'writer');
  assert.equal(w.length, 2);
  assert.doesNotMatch(w[1].msg, /Tulis 2 VERSI/);
  assert.match(w[1].msg, /Pendekkan/);
});
