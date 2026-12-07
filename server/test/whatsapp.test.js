import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { openDb, makeStore } from '../db.js';
import { createOffice } from '../office.js';
import { createWhatsApp, normalizePhone, senderPhones, saveWaSettings } from '../whatsapp.js';

// Baileys palsu: rekod mesej yang dihantar, dan benarkan ujian picu event.
function fakeLib({ registered = true } = {}) {
  const sockets = [];
  const lib = {
    DisconnectReason: { loggedOut: 401 },
    browser: ['x', 'y', 'z'],
    useMultiFileAuthState: async () => ({ state: { creds: { registered } }, saveCreds: () => {} }),
    makeWASocket: () => {
      const ev = new EventEmitter();
      const s = { ev, sent: [], user: { id: '60111111111:5@s.whatsapp.net' },
        sendMessage: async (jid, c) => { s.sent.push({ jid, c }); return { key: { id: 'BOT' + s.sent.length } }; },
        requestPairingCode: async n => { s.paired = n; return 'ABCD1234'; },
        end: () => {}, logout: async () => {} };
      sockets.push(s);
      return s;
    },
  };
  return { lib, sockets };
}

const quiet = { error: () => {} };
const tick = () => new Promise(r => setTimeout(r, 20));

async function setup({ ceo = '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis"}]}', review = '{"summary":"Siap boss","redo":[]}', worker = 'Caption siap' } = {}) {
  const ceoReplies = [ceo, review];
  const runAgent = async agent => ({ text: agent === 'ceo' ? ceoReplies.shift() : worker });
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  return { store, office, wa, sock: sockets[0], sockets };
}
const msgFrom = (jid, text, extra = {}) => ({ key: { remoteJid: jid, fromMe: false, ...extra }, message: { conversation: text } });
const waitDone = office => new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && (e.status === 'done' || e.status === 'error')) res(e); }));

test('normalizePhone dan senderPhones', () => {
  assert.equal(normalizePhone('012-345 6789'), '60123456789');
  assert.equal(normalizePhone('+60 12 345 6789'), '60123456789');
  assert.deepEqual(senderPhones({ remoteJid: '123@lid', remoteJidAlt: '60123456789@s.whatsapp.net' }), ['60123456789']);
  assert.deepEqual(senderPhones({ remoteJid: '60123456789:3@s.whatsapp.net' }), ['60123456789']);
});

test('arahan pemilik jadi tugasan, laporan CEO dihantar balik', async () => {
  const { store, office, sock } = await setup();
  assert.equal(sock.user.id.startsWith('6011'), true);
  const done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Tulis caption pakej 4 kamera')] });
  await done; await tick();
  const t = store.tasks()[0];
  assert.equal(t.instruction, 'Tulis caption pakej 4 kamera');
  assert.match(sock.sent[0].c.text, /tugasan #1/);
  assert.match(sock.sent[1].c.text, /✅ Tugasan #1 siap/);
  assert.match(sock.sent[1].c.text, /Laporan CEO\*\nSiap boss/);
  assert.match(sock.sent[1].c.text, /Caption siap/);
  assert.equal(sock.sent[1].jid, '60123456789@s.whatsapp.net');
});

test('pengirim @lid dengan nombor pemilik dalam remoteJidAlt diterima', async () => {
  const { store, office, sock } = await setup();
  const done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('999@lid', 'Buat poster', { remoteJidAlt: '60123456789@s.whatsapp.net' })] });
  await done; await tick();
  assert.equal(store.tasks().length, 1);
  assert.equal(sock.sent.at(-1).jid, '999@lid');
});

test('orang lain, kumpulan dan mesej sendiri diabaikan', async () => {
  const { store, sock } = await setup();
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [
    msgFrom('60199999999@s.whatsapp.net', 'Bagi diskaun'),
    msgFrom('1203@g.us', 'hai', { participant: '60123456789@s.whatsapp.net' }),
    { key: { remoteJid: '60123456789@s.whatsapp.net', fromMe: true }, message: { conversation: 'x' } },
  ] });
  sock.ev.emit('messages.upsert', { type: 'append', messages: [msgFrom('60123456789@s.whatsapp.net', 'lama')] });
  await tick();
  assert.equal(store.tasks().length, 0);
  assert.equal(sock.sent.length, 0);
});

test('arahan status dan bantuan tidak cipta tugasan', async () => {
  const { store, sock } = await setup();
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Status'), msgFrom('60123456789@s.whatsapp.net', 'menu')] });
  await tick();
  assert.equal(store.tasks().length, 0);
  assert.match(sock.sent[0].c.text, /Semua agent lapang/);
  assert.match(sock.sent[1].c.text, /Hantar arahan kepada CEO/);
});

test('fail dalam hasil agent dihantar sebagai gambar', async () => {
  const oc = join(mkdtempSync(join(tmpdir(), 'oc-')), '.openclaw');
  mkdirSync(join(oc, 'workspace-editor', 'poster'), { recursive: true });
  const png = join(oc, 'workspace-editor', 'poster', 'tiandy.png');
  writeFileSync(png, 'x');
  const runAgent = async agent => ({ text: agent === 'ceo' ? '{"reply":"ok","steps":[{"agent":"editor","task":"Poster"}]}' : `Siap: ${png}` });
  const store = makeStore(openDb(':memory:'));
  saveWaSettings(store, { enabled: true, owner: '60123456789' });
  const office = createOffice({ store, runAgent });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet, fileOpts: { ocHome: oc } });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  const done = waitDone(office);
  sockets[0].ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Buat poster')] });
  await done; await tick();
  const img = sockets[0].sent.find(m => m.c.image);
  assert.ok(img, 'gambar dihantar');
  assert.match(img.c.image.url, /tiandy\.png$/);
});

test('belum dipasang: tunggu kod; pair minta kod pada QR pertama', async () => {
  const store = makeStore(openDb(':memory:'));
  saveWaSettings(store, { enabled: true, owner: '60123456789' });
  const office = createOffice({ store, runAgent: async () => ({ text: '' }) });
  const { lib, sockets } = fakeLib({ registered: false });
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.start();
  assert.equal(wa.status().status, 'unpaired');
  assert.equal(sockets.length, 0);
  await wa.pair('011-1111 1111');
  sockets[0].ev.emit('connection.update', { qr: 'qr-1' });
  await tick();
  assert.equal(sockets[0].paired, '601111111111');
  assert.equal(wa.status().status, 'pairing');
  assert.equal(wa.status().code, 'ABCD-1234');
});

test('dilog keluar dari telefon: sesi dipadam', async () => {
  const store = makeStore(openDb(':memory:'));
  saveWaSettings(store, { enabled: true, owner: '60123456789' });
  const office = createOffice({ store, runAgent: async () => ({ text: '' }) });
  const { lib, sockets } = fakeLib();
  const dir = mkdtempSync(join(tmpdir(), 'wa-'));
  const wa = createWhatsApp({ office, store, authDir: dir, loadLib: async () => lib, log: quiet });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 401 } } } });
  assert.equal(wa.status().status, 'unpaired');
  assert.equal(existsSync(dir), false);
});

test('pakej belum dipasang: status missing, server tidak jatuh', async () => {
  const store = makeStore(openDb(':memory:'));
  saveWaSettings(store, { enabled: true, owner: '60123456789' });
  const office = createOffice({ store, runAgent: async () => ({ text: '' }) });
  const wa = createWhatsApp({ office, store, authDir: '/tmp/x', loadLib: async () => { throw new Error('Cannot find package'); }, log: quiet });
  await wa.start();
  assert.equal(wa.status().status, 'missing');
});

test('hidupkan tanpa nombor pemilik ditolak', () => {
  const store = makeStore(openDb(':memory:'));
  assert.throws(() => saveWaSettings(store, { enabled: true, owner: '' }), /Isi nombor/);
});

test('sambungan tutup semasa memasang: kod baharu diminta pada sambungan baharu', async () => {
  const store = makeStore(openDb(':memory:'));
  saveWaSettings(store, { enabled: true, owner: '60123456789' });
  const office = createOffice({ store, runAgent: async () => ({ text: '' }) });
  const { lib, sockets } = fakeLib({ registered: false });
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.pair('01111111111');
  sockets[0].ev.emit('connection.update', { qr: 'q' }); await tick();
  assert.equal(wa.status().code, 'ABCD-1234');
  sockets[0].ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 408 } } } });
  assert.equal(wa.status().code, null);
  await new Promise(r => setTimeout(r, 1100));
  assert.equal(sockets.length, 2);
  sockets[1].ev.emit('connection.update', { qr: 'q2' }); await tick();
  assert.equal(sockets[1].paired, '601111111111');
  assert.equal(wa.status().code, 'ABCD-1234');
  await wa.stop();
});

test('kelulusan melalui WhatsApp: mesej diminta, lulus dengan catatan, laporan dihantar', async () => {
  const ceo = ['{"reply":"ok","steps":[{"agent":"writer","task":"Tulis"},{"agent":"marketer","task":"Post FB"}]}', '{"summary":"Siap","redo":[]}'];
  const calls = [];
  const runAgent = async (agent, msg) => { calls.push({ agent, msg }); return { text: agent === 'ceo' ? ceo.shift() : 'hasil ' + agent }; };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.start();
  const sock = sockets[0];
  sock.ev.emit('connection.update', { connection: 'open' });
  const aw = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'awaiting') res(); }));
  office.submit('Kempen'); // dari PWA
  await aw; await tick();
  const ask = sock.sent.find(m => /perlukan kelulusan/.test(m.c.text));
  assert.ok(ask);
  assert.equal(ask.jid, '60123456789@s.whatsapp.net');
  assert.match(ask.c.text, /Marketer akan:\* Post FB/);
  assert.match(ask.c.text, /hasil writer/);
  const done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Lulus post pukul 8 malam')] });
  await done; await tick();
  assert.match(calls.find(c => c.agent === 'marketer').msg, /post pukul 8 malam/);
  assert.ok(sock.sent.some(m => /diluluskan/.test(m.c.text)));
  assert.ok(sock.sent.some(m => /✅ Tugasan #1 siap/.test(m.c.text)));
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'tolak')] });
  await tick();
  assert.match(sock.sent.at(-1).c.text, /Tiada tugasan yang menunggu/);
});

test('susulan: balas laporan bot atau #nombor jadi tugasan susulan dengan konteks', async () => {
  const ceo = ['{"reply":"ok","steps":[{"agent":"editor","task":"Buat poster biru"}]}', '{"summary":"Poster biru siap","redo":[]}',
               '{"reply":"ok","steps":[{"agent":"editor","task":"Tukar warna merah"}]}', '{"summary":"Poster merah siap","redo":[]}',
               '{"reply":"ok","steps":[{"agent":"editor","task":"Besarkan logo"}]}', '{"summary":"Logo besar","redo":[]}'];
  const calls = [];
  const runAgent = async (agent, msg, o) => { calls.push({ agent, msg, sk: o.sessionKey }); return { text: agent === 'ceo' ? ceo.shift() : 'POSTER-' + calls.length }; };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.start();
  const sock = sockets[0];
  sock.ev.emit('connection.update', { connection: 'open' });
  const me = '60123456789@s.whatsapp.net';
  let done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom(me, 'Buat poster')] });
  await done; await tick();
  const report = sock.sent.findIndex(m => /✅ Tugasan #1 siap/.test(m.c.text));
  assert.match(sock.sent[report].c.text, /Balas mesej ini/);
  // Balas (quote) laporan
  done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: me, fromMe: false },
    message: { extendedTextMessage: { text: 'tukar warna merah', contextInfo: { stanzaId: 'BOT' + (report + 1) } } } }] });
  await done; await tick();
  const t2 = store.task(2);
  assert.equal(t2.parent_id, 1);
  assert.equal(t2.root_id, 1);
  assert.match(sock.sent.find(m => /Susulan untuk #1/.test(m.c.text)).c.text, /tugasan #2/);
  const plan2 = calls.filter(c => c.agent === 'ceo')[2];
  assert.match(plan2.msg, /SUSULAN/);
  assert.match(plan2.msg, /Laporan: Poster biru siap/);
  const ed2 = calls.filter(c => c.agent === 'editor')[1];
  assert.match(ed2.msg, /Hasil kau sebelum ini[\s\S]*POSTER-2/);
  assert.ok(calls.every(c => c.sk === 'task-1'), 'satu sesi untuk seluruh rantaian');
  // #nombor
  done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom(me, '#2 besarkan logo')] });
  await done; await tick();
  const t3 = store.task(3);
  assert.deepEqual([t3.instruction, t3.parent_id, t3.root_id], ['besarkan logo', 2, 1]);
  const plan3 = calls.filter(c => c.agent === 'ceo')[4];
  assert.match(plan3.msg, /#1[\s\S]*#2: "tukar warna merah"/);
});

test('susulan kepada tugasan yang belum siap ditolak', async () => {
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent: () => new Promise(() => {}) });
  const t = office.submit('Kerja panjang');
  assert.throws(() => office.submit('ubah', { parentId: t.id }), /belum selesai/);
  assert.throws(() => office.submit('ubah', { parentId: 99 }), /Tiada tugasan #99/);
});

test('tugasan gagal dari PWA: pemilik dimaklumkan, balas "cuba" untuk cuba semula', async () => {
  let ok = false, ceoN = 0;
  const runAgent = async agent => {
    if (agent === 'ceo') return { text: ceoN++ === 0 ? '{"reply":"ok","steps":[{"agent":"writer","task":"Tulis"}]}' : '{"summary":"Siap","redo":[]}' };
    if (!ok) throw new Error('missing-provider-auth');
    return { text: 'caption' };
  };
  const store = makeStore(openDb(':memory:'));
  const office = createOffice({ store, runAgent, retryDelays: [0] });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet });
  await wa.start();
  const sock = sockets[0];
  sock.ev.emit('connection.update', { connection: 'open' });
  let fin = waitDone(office);
  office.submit('Caption');
  await fin; await tick();
  const errIdx = sock.sent.findIndex(m => /❌ Tugasan #1 gagal/.test(m.c.text));
  assert.ok(errIdx >= 0);
  assert.match(sock.sent[errIdx].c.text, /Nasihat:[\s\S]*cuba 1/);
  ok = true;
  fin = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'done') res(); }));
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [{ key: { remoteJid: '60123456789@s.whatsapp.net', fromMe: false },
    message: { extendedTextMessage: { text: 'cuba', contextInfo: { stanzaId: 'BOT' + (errIdx + 1) } } } }] });
  await fin; await tick();
  assert.ok(sock.sent.some(m => /dicuba semula/.test(m.c.text)));
  assert.ok(sock.sent.some(m => /✅ Tugasan #1 siap/.test(m.c.text)));
});

test('laporan siap: setiap jenis tulisan Writer dihantar, caption sebagai teks siap post', async () => {
  const { office, sock } = await setup({
    ceo: '{"reply":"ok","steps":[{"agent":"writer","format":"caption_ig","task":"Caption"},{"agent":"writer","format":"broadcast_wa","task":"Mesej"}]}',
    worker: 'CAPTION:\nPasang CCTV.\nHASHTAG: #cctv\nMESEJ:\nSalam boss.',
  });
  const done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Caption IG dan broadcast')] });
  await done; await tick();
  const txt = sock.sent[1].c.text;
  assert.match(txt, /\*Writer \(Caption Instagram\)\*\nPasang CCTV\.\n\n#cctv/);
  assert.match(txt, /\*Writer \(Broadcast WhatsApp\)\*\nSalam boss\./);
  assert.doesNotMatch(txt, /CAPTION:/);
});

test('versi Writer: bot hantar semua versi, pemilik balas pilih 2', async () => {
  const { store, office, sock } = await setup({ worker: '=== VERSI 1 ===\nCAPTION: Satu\n=== VERSI 2 ===\nCAPTION: Dua' });
  const { saveWriter, WRITER_DEFAULTS } = await import('../writer.js');
  saveWriter(store, { ...WRITER_DEFAULTS, variasi: 2 });
  const aw = new Promise(res => office.bus.on('event', e => { if (e.type === 'task' && e.status === 'awaiting') res(); }));
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'Caption FB')] });
  await aw; await tick();
  const ask = sock.sent.find(m => /versi untuk tugasan/.test(m.c.text || ''));
  assert.match(ask.c.text, /\*Versi 1\*\nSatu[^]*\*Versi 2\*\nDua[^]*pilih 2/);
  const done = waitDone(office);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'pilih 2')] });
  await done; await tick();
  assert.ok(sock.sent.some(m => /Versi 2 dipilih untuk tugasan #1/.test(m.c.text || '')));
  assert.equal(store.task(1).steps[0].chosen, 2);
  sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', 'pilih 12')] });
  await tick();
  assert.match(sock.sent.at(-1).c.text, /Tulis nombor versi/);
  assert.equal(store.tasks().length, 1);
});

test('arahan pustaka dan kalendar tidak cipta tugasan', async () => {
  const { store, sock } = await setup();
  const { today, addDays } = await import('../library.js');
  store.lib.add({ format: 'caption_fb', text: 'Promosi CCTV raya' });
  store.lib.add({ format: 'kalendar', platform: 'Facebook', tarikh: addDays(today(), 1), visual: 'kedai', text: 'Post esok' });
  const say = async t => { sock.ev.emit('messages.upsert', { type: 'notify', messages: [msgFrom('60123456789@s.whatsapp.net', t)] }); await tick(); return sock.sent.at(-1).c.text; };
  assert.match(await say('pustaka'), /📚 \*Pustaka\*[^]*#2[^]*#1[^]*pustaka #2/);
  assert.match(await say('pustaka raya'), /\*#1\* Caption Facebook\nPromosi CCTV raya/);
  assert.doesNotMatch(await say('pustaka raya'), /Post esok/);
  assert.match(await say('kalendar'), /Kalendar 7 hari[^]*Facebook \(#2\)\nPost esok\n_Visual: kedai_/);
  assert.equal(store.tasks().length, 0);
});

// ---------- Gambar dari pemilik dan "projek" ----------
import { readFileSync } from 'node:fs';
import { projekInstruction, withImages, inboxDir } from '../whatsapp.js';
import { workerPrompt } from '../agents.js';
import { loadSettings } from '../settings.js';

async function setupImg({ fail = false } = {}) {
  const store = makeStore(openDb(':memory:'));
  const ceoReplies = ['{"reply":"ok","steps":[{"agent":"writer","task":"Tulis"}]}', '{"summary":"Siap","redo":[]}'];
  const office = createOffice({ store, runAgent: async a => ({ text: a === 'ceo' ? ceoReplies.shift() : 'ok' }) });
  saveWaSettings(store, { enabled: true, owner: '0123456789' });
  const { lib, sockets } = fakeLib();
  lib.downloadMedia = async m => { if (fail) throw new Error('rangkaian'); return Buffer.from('IMG:' + m.key.id); };
  const dir = join(mkdtempSync(join(tmpdir(), 'oc-')), 'workspace-marketer', 'masuk');
  const wa = createWhatsApp({ office, store, authDir: mkdtempSync(join(tmpdir(), 'wa-')), loadLib: async () => lib, log: quiet, inbox: () => dir, albumWait: 30 });
  await wa.start();
  sockets[0].ev.emit('connection.update', { connection: 'open' });
  return { store, office, sock: sockets[0], dir };
}
const OWNER = '60123456789@s.whatsapp.net';
const imgFrom = (id, caption) => ({ key: { remoteJid: OWNER, fromMe: false, id }, message: { imageMessage: { mimetype: 'image/jpeg', fileLength: 1000, ...(caption ? { caption } : {}) } } });
const emit = (sock, m) => sock.ev.emit('messages.upsert', { type: 'notify', messages: [m] });
const wait = ms => new Promise(r => setTimeout(r, ms));
const texts = sock => sock.sent.map(x => x.c.text || '');

test('album tanpa kapsyen: bot beri tahu, kemudian "projek" jadi tugasan dengan semua gambar', async () => {
  const { store, sock, dir } = await setupImg();
  emit(sock, imgFrom('A1')); emit(sock, imgFrom('A2'));
  await wait(80);
  assert.match(texts(sock).at(-1), /2 gambar diterima/);
  emit(sock, msgFrom(OWNER, 'projek Taman Melati, 4 kamera Tiandy'));
  await wait(40);
  assert.ok(texts(sock).some(x => /tugasan #1 dengan 2 gambar/.test(x)));
  const t = store.task(1);
  assert.match(t.instruction, /projek terbaru/);
  assert.match(t.instruction, /Taman Melati, 4 kamera Tiandy/);
  assert.match(t.instruction, /Gambar dari pemilik \(2\):/);
  const paths = t.instruction.split('\n').filter(l => l.startsWith(dir));
  assert.equal(paths.length, 2);
  assert.equal(readFileSync(paths[0], 'utf8'), 'IMG:A1');
  // Gambar sudah dipakai: arahan seterusnya tiada gambar.
  emit(sock, msgFrom(OWNER, 'projek lagi'));
  await wait(20);
  assert.ok(texts(sock).some(x => /Hantar gambar kerja pasang dulu/.test(x)));
});

test('gambar dengan kapsyen jadi arahan; album yang sampai selepasnya ikut sekali', async () => {
  const { store, sock } = await setupImg();
  emit(sock, imgFrom('B1', 'Tulis caption untuk gambar ini'));
  emit(sock, imgFrom('B2'));
  await wait(80);
  const t = store.task(1);
  assert.match(t.instruction, /^Tulis caption untuk gambar ini/);
  assert.match(t.instruction, /Gambar dari pemilik \(2\):/);
  assert.equal(texts(sock).filter(x => /gambar diterima/.test(x)).length, 0);
});

test('gagal muat turun gambar: pemilik dimaklumkan, tiada tugasan', async () => {
  const { store, sock } = await setupImg({ fail: true });
  emit(sock, imgFrom('C1', 'projek x'));
  await wait(40);
  assert.match(texts(sock).at(-1), /Tak dapat simpan gambar: rangkaian/);
  assert.ok(!store.task(1));
});

test('gambar dari bukan pemilik diabaikan', async () => {
  const { sock } = await setupImg();
  emit(sock, { key: { remoteJid: '60199999999@s.whatsapp.net', fromMe: false, id: 'X' }, message: { imageMessage: { mimetype: 'image/png' } } });
  await wait(60);
  assert.equal(sock.sent.length, 0);
});

test('projekInstruction, withImages, inboxDir dan arahan saiz Marketer untuk gambar pemilik', () => {
  assert.match(projekInstruction(''), /tiada butiran/);
  assert.match(projekInstruction('Kajang'), /Jangan reka lokasi/);
  assert.equal(withImages('a', []), 'a');
  assert.equal(withImages('a', ['/x/1.jpg']), 'a\n\nGambar dari pemilik (1):\n/x/1.jpg');
  const oc = mkdtempSync(join(tmpdir(), 'oc-'));
  assert.equal(inboxDir(oc), join(oc, 'workspace', 'masuk'));
  mkdirSync(join(oc, 'workspace-marketer'));
  assert.equal(inboxDir(oc), join(oc, 'workspace-marketer', 'masuk'));
  // Alat saiz dipasang: Marketer dapat arahan saiz bila arahan ada gambar pemilik.
  mkdirSync(join(oc, 'workspace-marketer', 'tools'));
  writeFileSync(join(oc, 'workspace-marketer', 'tools', 'hanan-video.mjs'), '');
  const prev = process.env.OPENCLAW_HOME;
  process.env.OPENCLAW_HOME = oc;
  try {
    const s = loadSettings(makeStore(openDb(':memory:')));
    assert.match(workerPrompt({ agent: 'marketer', task: 'pakej' }, withImages('projek', ['/x/1.jpg']), null, s), /platform <laluan gambar>/);
    assert.doesNotMatch(workerPrompt({ agent: 'marketer', task: 'pakej' }, 'post promo', null, s), /platform <laluan gambar>/);
  } finally {
    if (prev === undefined) delete process.env.OPENCLAW_HOME; else process.env.OPENCLAW_HOME = prev;
  }
});
