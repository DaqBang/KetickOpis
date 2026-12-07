import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings, saveSettings } from '../settings.js';
import { saveMarketer, MARKETER_DEFAULTS, loadMarketer } from '../marketer.js';
import { today, addDays } from '../library.js';
import { workerPrompt } from '../agents.js';
import { createWhatsApp, saveWaSettings } from '../whatsapp.js';
import { createPoster } from '../poster.js';
import {
  handoverInstruction, weekInstruction, recentBlock, parseDahPost, validTime, nowKL, reminderDue, reminderText, handover, MAX_HANDOVER,
} from '../haq.js';

const fresh = () => makeStore(openDb(':memory:'));
const draf = (store, text, tarikh = today(), platform = 'Facebook') => store.lib.add({ format: 'kalendar', text, tarikh, platform });

test('serah draf: arahan rujuk pustaka, paling banyak 3, tiada draf ditolak', () => {
  const s = handoverInstruction([{ id: 4, tarikh: '2026-12-08', platform: 'Instagram' }, { id: 5 }]);
  assert.match(s, /pustaka #4, post pada 2026-12-08, platform Instagram/);
  assert.match(s, /- pustaka #5\n/);
  assert.match(s, /satu langkah marketer sahaja/);
  const many = handoverInstruction([1, 2, 3, 4, 5].map(id => ({ id })));
  assert.equal((many.match(/pustaka #/g) || []).length, MAX_HANDOVER);
  assert.throws(() => handoverInstruction([]), /Tiada draf/);
});

test('pelan mingguan ikut Tetapan Marketer dan elak topik terkini', () => {
  const m = { ...MARKETER_DEFAULTS, seminggu: 4, platforms: ['fb', 'tiktok'], tema: 'Jumaat promo', waktu: '8.30 malam' };
  const s = weekInstruction(m, [{ text: '\nPromo raya 4 kamera\nbaris dua' }], '2026-12-08');
  assert.match(s, /dari 2026-12-08 hingga 2026-12-14/);
  assert.match(s, /4 post/);
  assert.match(s, /Platform: Facebook, TikTok/);
  assert.match(s, /tema mingguan: Jumaat promo/);
  assert.match(s, /Jangan buat langkah marketer/);
  assert.match(s, /- Promo raya 4 kamera$/m);
  assert.doesNotMatch(weekInstruction({ ...m, seminggu: 0 }, []), /post\.|jangan ulang/);
});

test('arahan dah post: satu atau beberapa nombor', () => {
  assert.deepEqual(parseDahPost('dah post 15'), [15]);
  assert.deepEqual(parseDahPost('Dahpost #15, 16 15'), [15, 16]);
  assert.deepEqual(parseDahPost('dah post'), []);
  assert.equal(parseDahPost('dah post semalam'), null);
  assert.equal(parseDahPost('tulis caption'), null);
});

test('masa peringatan: format, zon Malaysia, sekali sehari selepas jam', () => {
  assert.ok(validTime('08:30') && validTime('') && !validTime('8:30') && !validTime('24:00'));
  assert.deepEqual(nowKL(new Date('2026-12-07T00:45:00Z')), { date: '2026-12-07', hm: '08:45' });
  assert.deepEqual(nowKL(new Date('2026-12-07T17:00:00Z')), { date: '2026-12-08', hm: '01:00' });
  const now = { date: '2026-12-07', hm: '08:45' };
  assert.equal(reminderDue('08:30', null, now), true);
  assert.equal(reminderDue('08:30', '2026-12-07', now), false);
  assert.equal(reminderDue('09:00', null, now), false);
  assert.equal(reminderDue('', null, now), false);
  assert.match(reminderText([{ id: 3, text: 'Hai', platform: 'Facebook', media: ['/a.png'] }], 'Haq'), /#3\* · Facebook · 🖼[\s\S]*Haq sediakan[\s\S]*dah post 3/);
});

test('Tetapan Marketer: jam peringatan disimpan dan disahkan', () => {
  const store = fresh();
  assert.equal(saveMarketer(store, { ...MARKETER_DEFAULTS, ingat: '07:45' }).ingat, '07:45');
  assert.equal(saveMarketer(store, { ...MARKETER_DEFAULTS, ingat: '' }).ingat, '');
  assert.throws(() => saveMarketer(store, { ...MARKETER_DEFAULTS, ingat: '7.45' }), /HH:MM/);
});

test('log post: posted_at bila dipost, buang bila kembali draf, senarai terkini', () => {
  const store = fresh();
  const a = draf(store, 'Post A'), b = draf(store, 'Post B');
  assert.equal(store.lib.get(a).posted_at, null);
  const it = store.lib.update(a, { status: 'dipost' });
  assert.match(it.posted_at, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  store.lib.update(b, { status: 'dipost' });
  assert.deepEqual(store.lib.recentPosted(5).map(x => x.id).sort(), [a, b]);
  store.lib.update(b, { status: 'draf' });
  assert.equal(store.lib.get(b).posted_at, null);
  assert.deepEqual(store.lib.recentPosted(5).map(x => x.id), [a]);
});

test('prompt Marketer: post terkini, dan arahan saiz untuk draf yang ada visual', () => {
  const s = loadSettings(fresh());
  const p = workerPrompt({ agent: 'marketer', task: 'pakej', recent: [{ text: 'Promo 4 kamera', posted_at: '2026-12-01 10:00:00' }] }, 'x', null, s);
  assert.match(p, /2026-12-01: Promo 4 kamera/);
  assert.match(recentBlock([]), /^$/);
});

test('serah draf kepada Haq: tugasan dibuat dan dicatat pada draf', () => {
  const store = fresh();
  const office = createOffice({ store, runAgent: async () => ({ text: '{"reply":"ok","steps":[]}' }) });
  const a = draf(store, 'Draf A');
  const ed = store.lib.add({ format: 'visual', text: 'poster', agent: 'editor' });
  const r = handover({ store, office }, [a]);
  assert.match(store.task(r.task.id).instruction, /pustaka #\d+/);
  assert.equal(store.lib.get(a).haq_task, r.task.id);
  assert.throws(() => handover({ store, office }, [ed]), /Hanya draf tulisan/);
  assert.throws(() => handover({ store, office }, [999]), e => e.code === 404);
});

// ---------- WhatsApp ----------
function fakeLib() {
  const sockets = [];
  return {
    sockets,
    lib: {
      DisconnectReason: { loggedOut: 401 }, browser: ['x', 'y', 'z'],
      useMultiFileAuthState: async () => ({ state: { creds: { registered: true } }, saveCreds: () => {} }),
      makeWASocket: () => {
        const s = { ev: new EventEmitter(), sent: [], user: { id: '60111111111:5@s.whatsapp.net' },
          sendMessage: async (jid, c) => { s.sent.push({ jid, c }); return { key: { id: 'BOT' + s.sent.length } }; }, end: () => {} };
        sockets.push(s);
        return s;
      },
    },
  };
}
async function setupWa(clock) {
  const store = fresh();
  const ceo = ['{"reply":"ok","steps":[{"agent":"marketer","task":"pakej"}]}', '{"summary":"Siap","redo":[]}'];
  const office = createOffice({ store, runAgent: async a => ({ text: a === 'ceo' ? ceo.shift() || '{"summary":"ok","redo":[]}' : 'ok' }) });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const poster = createPoster({ store, meta: {}, emit: office.log });
  const wa = createWhatsApp({ office, store, poster, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: { error: () => {} }, tickMs: 0, clock });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  return { store, office, wa, sock: sockets[0] };
}
const OWNER = '60123456789@s.whatsapp.net';
const say = (sock, text) => sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: OWNER, fromMe: false }, message: { conversation: text } }] });
const wait = ms => new Promise(r => setTimeout(r, ms));
const texts = sock => sock.sent.map(x => x.c.text || '');

test('WhatsApp: dah post, haq hari dan haq minggu', async () => {
  const { store, sock } = await setupWa();
  const a = draf(store, 'Draf hari ini');
  draf(store, 'Draf esok', addDays(today(), 1));
  say(sock, `dah post ${a} 999`);
  await wait(20);
  assert.ok(texts(sock).some(t => t.includes(`#${a} ditanda dipost`) && t.includes('Tiada dalam pustaka: #999')));
  assert.equal(store.lib.get(a).status, 'dipost');

  say(sock, 'haq hari');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tiada draf baharu untuk hari ini/.test(t)));

  const b = draf(store, 'Draf kedua hari ini');
  say(sock, 'haq hari');
  await wait(30);
  assert.ok(texts(sock).some(t => t.includes(`pakej untuk #${b}`)));
  assert.ok(store.lib.get(b).haq_task);

  say(sock, 'haq minggu');
  await wait(30);
  assert.ok(texts(sock).some(t => /Pelan 7 hari mulai/.test(t)));
  const last = [1, 2, 3, 4].map(id => store.task(id)).filter(Boolean).at(-1);
  assert.match(last.instruction, /Rancang kalendar kandungan/);
});

test('WhatsApp: peringatan harian sekali sehari, hanya kalau ada draf atau acara', async () => {
  const D = '2027-07-05'; // tiada acara besar dalam 14 hari
  let now = new Date(`${D}T00:00:00+08:00`);
  const { store, wa, sock } = await setupWa(() => now);
  saveMarketer(store, { ...loadMarketer(store), ingat: '08:30' });
  now = new Date(`${D}T08:00:00+08:00`);
  assert.equal(await wa.remindTick(), false); // belum sampai jam
  now = new Date(`${D}T08:31:00+08:00`);
  assert.equal(await wa.remindTick(), false); // tiada draf, tiada acara
  assert.equal(store.getSetting('haq_ingat'), D);
  store.setSetting('haq_ingat', null);
  const a = draf(store, 'Post pagi', D);
  assert.equal(await wa.remindTick(), true);
  assert.match(texts(sock).at(-1), new RegExp(`Post hari ini \\(1\\)[\\s\\S]*#${a}`));
  assert.doesNotMatch(texts(sock).at(-1), /📅/);
  assert.equal(await wa.remindTick(), false); // sudah dihantar hari ini
  // Acara besar dalam 14 hari: peringatan dihantar walaupun tiada draf.
  now = new Date('2027-08-25T09:00:00+08:00');
  assert.equal(await wa.remindTick(), true);
  assert.match(texts(sock).at(-1), /Hari Merdeka dalam 6 hari[\s\S]*haq kempen merdeka/);
});

// ---------- Fasa C ----------
import { upcomingEvents, parseKempen, findEvent, eventKey, campaignInstruction, eventsBlock, eventNudge, abBlock, parseMenang, markWinner, expandShortcut, abPairs } from '../haq.js';
import { parsePackages, DEFAULT_KEMPEN, packageBlock } from '../marketer.js';

test('kempen: tarikh tetap, gaji, senarai pemilik, susunan dan julat', () => {
  const ev = upcomingEvents('2026-12-20 Promo hujung tahun\nbukan baris', '2026-12-07', 30);
  assert.deepEqual(ev.map(e => e.nama), ['Jualan 12.12', 'Promo hujung tahun', 'Krismas', 'Gaji hujung bulan', 'Tahun Baru']);
  assert.ok(ev.find(e => e.nama === 'Gaji hujung bulan').kecil);
  assert.deepEqual(parseKempen(DEFAULT_KEMPEN).map(e => e.tarikh), ['2027-02-06', '2027-03-10', '2027-05-17', '2027-10-28']);
  assert.equal(eventKey('Hari Raya Aidilfitri *'), 'aidilfitri');
  assert.equal(eventKey('Tahun Baru Cina'), 'cina');
  assert.equal(eventKey('Jualan 12.12'), '12.12');
  assert.equal(findEvent(upcomingEvents(DEFAULT_KEMPEN, '2027-02-20', 30), 'raya').tarikh, '2027-03-10');
  assert.equal(findEvent(ev, 'tiada'), null);
});

test('kempen: arahan 2 minggu sebelum, tiada reka diskaun; blok dan peringatan', () => {
  const m = { ...MARKETER_DEFAULTS, platforms: ['fb'] };
  const s = campaignInstruction({ tarikh: '2027-03-10', nama: 'Hari Raya Aidilfitri *' }, m, '2027-01-01');
  assert.match(s, /dari 2027-02-24 hingga 2027-03-10/);
  assert.match(s, /tarikh anggaran/);
  assert.match(s, /\[TAWARAN\]/);
  assert.match(s, /Platform: Facebook/);
  // Tarikh mula tidak sebelum esok.
  assert.match(campaignInstruction({ tarikh: '2026-12-12', nama: 'Jualan 12.12' }, m, '2026-12-08'), /dari 2026-12-08 hingga 2026-12-12/);
  assert.match(eventsBlock(upcomingEvents('', '2026-12-07', 30)), /Jualan 12\.12 2026-12-12/);
  assert.equal(eventsBlock([]), '');
  assert.match(eventNudge(upcomingEvents('', '2026-12-07', 14), '2026-12-07'), /Jualan 12\.12 dalam 5 hari[\s\S]*haq kempen 12\.12/);
  assert.equal(eventNudge([{ tarikh: '2026-12-25', nama: 'Gaji hujung bulan', kecil: true }], '2026-12-20'), '');
});

test('Tetapan Marketer: tarikh kempen disahkan, A/B disimpan', () => {
  const store = fresh();
  assert.equal(loadMarketer(store).kempen, DEFAULT_KEMPEN);
  const m = saveMarketer(store, { ...MARKETER_DEFAULTS, ab: true, kempen: '2027-01-15 Promo' });
  assert.equal(m.ab, true);
  assert.equal(m.kempen, '2027-01-15 Promo');
  assert.throws(() => saveMarketer(store, { ...MARKETER_DEFAULTS, kempen: '2027-01-15 Promo\n15 Jan Raya' }), /baris 2/);
});

const AB_OUT = `=== PAKEJ: Facebook (A) ===
MASA: Isnin
VISUAL: tiada
CAPTION:
Pembuka A
HASHTAG:
#a
=== PAKEJ: Facebook (B) ===
MASA: Isnin
VISUAL: tiada
CAPTION:
Pembuka B
HASHTAG:
#a
=== PAKEJ: Instagram (A) ===
CAPTION:
IG A
=== PAKEJ: Instagram (B) ===
CAPTION:
IG B`;

test('A/B: format pakej, pecahan, pasangan dan arahan menang', () => {
  assert.match(packageBlock(true), /=== PAKEJ: <nama platform> \(A\) ===[\s\S]*\(B\)/);
  assert.doesNotMatch(packageBlock(false), /\(A\)/);
  const parts = parsePackages(AB_OUT);
  assert.equal(parts.sections[0].label, 'Facebook A · Isnin');
  assert.equal(parts.sections[1].ab, 'B');
  assert.equal(parts.sections[0].platform, 'fb');
  assert.deepEqual(Object.keys(abPairs(parts)), ['Facebook', 'Instagram']);
  assert.deepEqual(parseMenang('menang 12 B'), { taskId: 12, platform: '', winner: 'B' });
  assert.deepEqual(parseMenang('Menang #12 fb a'), { taskId: 12, platform: 'fb', winner: 'A' });
  assert.equal(parseMenang('menang 12 C'), null);
});

test('A/B: rekod pemenang dari hasil Marketer, dan masuk prompt Marketer', async () => {
  const store = fresh();
  const ceo = ['{"reply":"ok","steps":[{"agent":"marketer","task":"pakej"}]}', '{"summary":"ok","redo":[]}'];
  const office = createOffice({ store, runAgent: async a => ({ text: a === 'ceo' ? ceo.shift() : AB_OUT }) });
  saveSettings(store, { ...loadSettings(store), approval: { agents: [] } });
  const t = office.submit('post promo');
  await new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.taskId === t.id && e.status === 'done') res(); }));
  assert.deepEqual(markWinner(store, t.id, 'B', 'fb'), ['Facebook']);
  assert.deepEqual(markWinner(store, t.id, 'A'), ['Facebook', 'Instagram']); // ganti keputusan Facebook
  const r = store.ab.recent(5);
  assert.equal(r.length, 2);
  assert.equal(r.find(x => x.platform === 'Facebook').win, 'Pembuka A\n\n#a');
  assert.throws(() => markWinner(store, t.id, 'C'), /A atau B/);
  assert.throws(() => markWinner(store, t.id, 'A', 'tiktok'), /Tiada pakej A\/B/);
  assert.throws(() => markWinner(store, 999, 'A'), e => e.code === 404);
  assert.match(abBlock(r), /MENANG "Pembuka A" \| KALAH "Pembuka B"/);
  const p = workerPrompt({ agent: 'marketer', task: 'pakej', abResults: r, events: [{ tarikh: '2026-12-12', nama: 'Jualan 12.12' }] }, 'x', null, loadSettings(store));
  assert.match(p, /Keputusan A\/B pemilik/);
  assert.match(p, /Acara akan datang.*Jualan 12\.12/);
});

test('pesaing: pintasan jadi arahan analisis tanpa sebut nama pesaing', () => {
  const s = expandShortcut('pesaing: Promo CCTV 4 kamera RM999');
  assert.match(s, /Analisis post pesaing/);
  assert.match(s, /Promo CCTV 4 kamera RM999/);
  assert.match(s, /Jangan sebut atau perli nama pesaing/);
  assert.match(expandShortcut('pesaing'), /\(dalam gambar\)/);
  assert.equal(expandShortcut('Tulis caption'), 'Tulis caption');
});

test('WhatsApp: haq kempen, menang dan pesaing', async () => {
  const { store, sock } = await setupWa();
  say(sock, 'haq kempen');
  await wait(20);
  assert.match(texts(sock).at(-1), /Acara 60 hari akan datang[\s\S]*haq kempen/);
  say(sock, 'haq kempen tiadalah');
  await wait(20);
  assert.match(texts(sock).at(-1), /Tiada acara "tiadalah"/);
  say(sock, 'haq kempen krismas');
  await wait(30);
  assert.ok(texts(sock).some(t => /Kempen Krismas .* sedang dirancang/.test(t)));
  say(sock, 'menang 999 A');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tiada tugasan #999/.test(t)));
  say(sock, 'pesaing');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tampal post pesaing/.test(t)));
  say(sock, 'pesaing Pakej 4 kamera RM899');
  await wait(30);
  const all = [1, 2, 3, 4, 5].map(id => store.task(id)).filter(Boolean);
  assert.ok(all.some(t => /Analisis post pesaing[\s\S]*RM899/.test(t.instruction)));
});

test('WhatsApp: jadual, senarai, batal dan pemberitahuan post', async () => {
  const { store, office, sock } = await setupWa();
  say(sock, 'jadual');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tiada post berjadual/.test(t)));
  say(sock, 'jadual 999');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tiada tugasan #999/.test(t)));
  say(sock, 'jadual 5 tiktok');
  await wait(20);
  assert.ok(texts(sock).some(t => /Tak faham: tiktok/.test(t)));
  const id = store.posts.add(null, 'fb', 'x', [], new Date(Date.now() + 3600e3).toISOString());
  say(sock, 'jadual');
  await wait(20);
  assert.ok(texts(sock).some(t => new RegExp(`#${id} .* Facebook`).test(t)));
  say(sock, `batal post ${id}`);
  await wait(20);
  assert.ok(texts(sock).some(t => new RegExp(`Post #${id} \\(Facebook\\) dibatalkan`).test(t)));
  office.log('post', { status: 'gagal', id, platform: 'Facebook', error: 'Meta: ralat (kod 190)' });
  await wait(20);
  assert.match(texts(sock).at(-1), /Gagal post ke Facebook[\s\S]*post semula/);
  office.log('post', { status: 'dipost', id, platform: 'Threads', taskId: 3, permalink: 'https://threads.net/p/1' });
  await wait(20);
  assert.match(texts(sock).at(-1), /Dipost ke Threads \(tugasan #3\)\.\nhttps:\/\/threads\.net\/p\/1/);
});
