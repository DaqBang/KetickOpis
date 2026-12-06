import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { detectFormat, validFormat, formatBlock } from '../formats.js';

test('teka jenis tulisan dari kata kunci', () => {
  assert.equal(detectFormat('Tulis skrip TikTok 30 saat'), 'skrip_video');
  assert.equal(detectFormat('Tulis caption TikTok'), 'caption_tiktok');
  assert.equal(detectFormat('Caption untuk IG'), 'caption_ig');
  assert.equal(detectFormat('Post Facebook, CTA WhatsApp'), 'caption_fb');
  assert.equal(detectFormat('Tulis mesej broadcast promosi'), 'broadcast_wa');
  assert.equal(detectFormat('Iklan Meta untuk pakej 4 kamera'), 'iklan');
  assert.equal(detectFormat('Tulis artikel blog tentang CCTV'), 'artikel');
  assert.equal(detectFormat('Tulis ayat promosi'), 'umum');
  // Tugasan dulu, kemudian arahan asal.
  assert.equal(detectFormat('Tulis ayat', 'Buat post Instagram'), 'caption_ig');
});

test('jenis tidak sah diabaikan', () => {
  assert.equal(validFormat(' Caption_IG '), 'caption_ig');
  assert.equal(validFormat('puisi'), null);
});

test('jenis bukan media sosial suruh abaikan hashtag tetap', () => {
  assert.match(formatBlock('broadcast_wa'), /STOP/);
  assert.match(formatBlock('broadcast_wa'), /Abaikan hashtag tetap/);
  assert.doesNotMatch(formatBlock('caption_ig'), /Abaikan hashtag tetap/);
  assert.match(formatBlock('entah'), /Jenis tulisan: Umum/);
});

async function run(ceoPlan, instruction = 'Buat kempen') {
  const store = makeStore(openDb(':memory:'));
  const calls = [];
  let n = 0;
  const runAgent = async (agent, msg) => {
    calls.push({ agent, msg });
    if (agent === 'ceo') return { text: n++ === 0 ? ceoPlan : '{"summary":"Siap","redo":[]}' };
    return { text: 'hasil ' + agent };
  };
  const office = createOffice({ store, runAgent });
  const done = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && ['done', 'error', 'awaiting'].includes(e.status)) res(); }));
  const t = office.submit(instruction);
  await done;
  return { calls, task: store.task(t.id) };
}

test('CEO pilih jenis: setiap langkah Writer dapat format sendiri dan disimpan', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","format":"caption_ig","task":"Caption"},{"agent":"writer","format":"broadcast_wa","task":"Mesej"},{"agent":"editor","format":"iklan","task":"Poster"}]}';
  const { calls, task } = await run(plan);
  assert.match(calls[0].msg, /caption_ig \(Caption Instagram\)/);
  const w = calls.filter(c => c.agent === 'writer');
  assert.match(w[0].msg, /Jenis tulisan: Caption Instagram/);
  assert.match(w[1].msg, /Jenis tulisan: Broadcast WhatsApp/);
  assert.doesNotMatch(calls.find(c => c.agent === 'editor').msg, /Jenis tulisan/);
  assert.deepEqual(task.steps.map(s => [s.agent, s.format]), [['writer', 'caption_ig'], ['writer', 'broadcast_wa'], ['editor', null]]);
});

test('CEO tiada format atau format salah: server teka dari tugasan', async () => {
  const plan = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis skrip video 30 saat"},{"agent":"writer","format":"puisi","task":"Caption TikTok"}]}';
  const { task } = await run(plan);
  assert.deepEqual(task.steps.map(s => s.format), ['skrip_video', 'caption_tiktok']);
});

test('CEO tidak balas JSON: pelan sandaran pun dapat jenis tulisan', async () => {
  const { task } = await run('maaf saya tak faham', 'Tulis caption Facebook untuk promosi');
  assert.equal(task.steps[0].agent, 'writer');
  assert.equal(task.steps[0].format, 'caption_fb');
});
