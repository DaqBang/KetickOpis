import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings } from '../settings.js';
import { MARKETER_DEFAULTS } from '../marketer.js';
import { workerPrompt } from '../agents.js';
import { metricValues, fetchInsights, insightLine, score, reportInstruction, reportDue, createReporter } from '../insights.js';
import { adInstruction, expandShortcut } from '../haq.js';

const fresh = () => makeStore(openDb(':memory:'));

test('nilai metrik: values[] dan total_value', () => {
  assert.deepEqual(metricValues({ data: [{ name: 'views', values: [{ value: 3 }, { value: 9 }] }, { name: 'likes', total_value: { value: 4 } }, { name: 'x', values: [] }] }), { views: 9, likes: 4 });
  assert.deepEqual(metricValues(null), {});
});

// Meta palsu: jawab ikut laluan; metrik yang ditolak beri ralat.
function fakeMeta(map) {
  const calls = [];
  const get = async (path, o = {}) => {
    calls.push([path, o.params?.metric || o.params?.fields]);
    const k = `${path}?${o.params?.metric || o.params?.fields}`;
    if (!(k in map)) throw new Error('Meta: metrik tidak sah (kod 100)');
    return map[k];
  };
  return { fb: get, th: get, calls };
}

test('Insights Facebook: medan interaksi dan metrik media view; metrik ditolak diabaikan', async () => {
  const meta = fakeMeta({
    'P1?shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)': { shares: { count: 2 }, comments: { summary: { total_count: 5 } }, reactions: { summary: { total_count: 30 } } },
    'P1/insights?post_media_view': { data: [{ name: 'post_media_view', values: [{ value: 900 }] }] },
  });
  assert.deepEqual(await fetchInsights(meta, { platform: 'fb', remote_id: 'P1' }), { views: 900, reach: null, likes: 30, comments: 5, shares: 2, saves: null });
});

test('Insights Instagram dan Threads', async () => {
  const ig = fakeMeta({
    'M1/insights?views': { data: [{ name: 'views', values: [{ value: 500 }] }] },
    'M1/insights?reach': { data: [{ name: 'reach', values: [{ value: 320 }] }] },
    'M1/insights?saved': { data: [{ name: 'saved', values: [{ value: 7 }] }] },
    'M1?like_count,comments_count': { like_count: 40, comments_count: 3 },
  });
  assert.deepEqual(await fetchInsights(ig, { platform: 'ig', remote_id: 'M1' }), { views: 500, reach: 320, likes: 40, comments: 3, shares: null, saves: 7 });
  const th = fakeMeta({
    'T1/insights?views': { data: [{ name: 'views', total_value: { value: 80 } }] },
    'T1/insights?replies': { data: [{ name: 'replies', total_value: { value: 2 } }] },
    'T1/insights?reposts': { data: [{ name: 'reposts', total_value: { value: 1 } }] },
  });
  assert.deepEqual(await fetchInsights(th, { platform: 'threads', remote_id: 'T1' }), { views: 80, reach: null, likes: null, comments: 2, shares: 1, saves: null });
  await assert.rejects(fetchInsights(th, { platform: 'fb' }), /tiada ID/);
});

test('baris Insights, skor dan arahan laporan disusun dari terbaik', () => {
  assert.equal(insightLine({ views: 10, likes: 2, reach: null }), '👁 10 · ❤ 2');
  assert.ok(score({ comments: 2 }) > score({ likes: 5 }));
  const s = reportInstruction([
    { id: 1, platform: 'fb', caption: 'Lemah\nx', posted_at: '2026-12-01T12:00:00.000Z', insights: { likes: 1 } },
    { id: 2, platform: 'ig', caption: 'Kuat', posted_at: '2026-12-02T12:00:00.000Z', insights: { likes: 9, comments: 4 } },
  ], { from: '2026-11-30', to: '2026-12-07' });
  assert.match(s, /^\[MOD: LAPORAN\]/);
  assert.ok(s.indexOf('post #2') < s.indexOf('post #1'));
  assert.match(s, /post #2 · Instagram · 2026-12-02 20:00 · ❤ 9 · 💬 4\n  "Kuat"/);
  assert.match(reportInstruction([]), /tiada post dalam tempoh ini/);
});

test('laporan mingguan: Isnin selepas 9 pagi, sekali', () => {
  assert.equal(reportDue(null, { date: '2026-12-07', hm: '09:05' }), true); // Isnin
  assert.equal(reportDue('2026-12-07', { date: '2026-12-07', hm: '10:00' }), false);
  assert.equal(reportDue(null, { date: '2026-12-07', hm: '08:59' }), false);
  assert.equal(reportDue(null, { date: '2026-12-08', hm: '09:05' }), false); // Selasa
});

test('mod Marketer: laporan dan iklan ganti pakej post', () => {
  const s = loadSettings(fresh());
  const lap = workerPrompt({ agent: 'marketer', task: 'laporan' }, reportInstruction([]), null, s);
  assert.match(lap, /Ini LAPORAN[\s\S]*CADANGAN:/);
  assert.doesNotMatch(lap, /=== PAKEJ/);
  const ik = workerPrompt({ agent: 'marketer', task: 'iklan' }, adInstruction('pakej 4 kamera', 'RM20 sehari, Kajang'), null, s);
  assert.match(ik, /DRAF IKLAN[\s\S]*SASARAN:[\s\S]*BUTANG:/);
  assert.doesNotMatch(ik, /=== PAKEJ/);
  assert.match(expandShortcut('iklan pakej 4 kamera', { ...MARKETER_DEFAULTS, iklan: 'RM20 sehari' }), /^\[MOD: IKLAN\][\s\S]*pakej 4 kamera[\s\S]*Bajet dan kawasan pemilik: RM20 sehari/);
  assert.match(expandShortcut('iklan'), /produk utama syarikat/);
  assert.match(workerPrompt({ agent: 'marketer', task: 'pakej' }, 'post biasa', null, s), /=== PAKEJ/);
});

test('reporter: kemas kini Insights, buat tugasan laporan, mingguan sekali', async () => {
  const store = fresh();
  const office = createOffice({ store, runAgent: async () => ({ text: '{"reply":"ok","steps":[]}' }) });
  let now = new Date('2026-12-07T09:30:00+08:00'); // Isnin
  const id = store.posts.add(null, 'fb', 'Promo CCTV', [], '2026-12-05T12:00:00.000Z');
  store.posts.set(id, 'dipost', { remoteId: 'P1', postedAt: '2026-12-05T12:00:00.000Z' });
  const meta = fakeMeta({ 'P1?shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)': { shares: { count: 1 }, comments: { summary: { total_count: 2 } }, reactions: { summary: { total_count: 12 } } } });
  const rep = createReporter({ store, office, meta, clock: () => now, log: { error: () => {} } });
  const t = await rep.tick();
  assert.match(store.task(t.id).instruction, /post #\d+ · Facebook · 2026-12-05 20:00 · ❤ 12 · 💬 2 · 🔁 1/);
  assert.equal(store.posts.get(id).insights.likes, 12);
  assert.equal(await rep.tick(), null); // sudah dihantar hari ini
  now = new Date('2026-12-21T09:30:00+08:00'); // Isnin, tiada post 7 hari
  assert.equal(await rep.tick(), null);
  assert.ok(await rep.report({ force: true }));
});
