import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { loadSettings } from '../settings.js';
import { saveMarketer, MARKETER_DEFAULTS, loadMarketer } from '../marketer.js';
import { today, addDays } from '../library.js';
import { workerPrompt } from '../agents.js';
import { createWhatsApp, saveWaSettings } from '../whatsapp.js';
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
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: { error: () => {} }, tickMs: 0, clock });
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

test('WhatsApp: peringatan harian sekali sehari, hanya kalau ada draf', async () => {
  let now = new Date(`${today()}T00:00:00+08:00`);
  const { store, wa, sock } = await setupWa(() => now);
  saveMarketer(store, { ...loadMarketer(store), ingat: '08:30' });
  now = new Date(`${today()}T08:00:00+08:00`);
  assert.equal(await wa.remindTick(), false); // belum sampai jam
  now = new Date(`${today()}T08:31:00+08:00`);
  assert.equal(await wa.remindTick(), false); // tiada draf hari ini
  assert.equal(store.getSetting('haq_ingat'), today());
  store.setSetting('haq_ingat', null);
  const a = draf(store, 'Post pagi');
  assert.equal(await wa.remindTick(), true);
  assert.match(texts(sock).at(-1), new RegExp(`Post hari ini \\(1\\)[\\s\\S]*#${a}`));
  assert.equal(await wa.remindTick(), false); // sudah dihantar hari ini
});
