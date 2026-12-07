// Channel WhatsApp untuk CEO. Server login ke WhatsApp sebagai peranti terpaut (macam WhatsApp Web)
// menggunakan pustaka Baileys. Hanya mesej daripada nombor pemilik jadi arahan kepada CEO.
// Bila tugasan siap, Laporan CEO, hasil akhir dan fail dihantar balik kepada pemilik.
import { rmSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { randomBytes } from 'node:crypto';
import { extractFiles, resolveAllowed } from './files.js';
import { structure, stepKey, keyName } from './formats.js';
import { kindName } from './library.js';
import { loadNames } from './names.js';
import { loadMarketer, PLATFORMS } from './marketer.js';
import { handover, weekInstruction, parseDahPost, reminderDue, reminderText, nowKL, RECENT_POSTS, upcomingEvents, findEvent, eventKey, campaignInstruction, eventNudge, parseMenang, markWinner, expandShortcut } from './haq.js';
import { addDays, today } from './library.js';
import { parseJadual } from './poster.js';

export const DEFAULT_WA = { enabled: false, owner: '' };
const MAX_FILES = 6;
const MAX_FILE_BYTES = 60 * 1024 * 1024;

// Nombor telefon kepada digit sahaja. Nombor Malaysia yang bermula 0 ditukar kepada 60.
export function normalizePhone(s) {
  let d = String(s || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '6' + d;
  return d;
}
const digitsOf = jid => String(jid || '').split('@')[0].split(':')[0];

// WhatsApp baharu kadang-kadang beri ID "@lid" untuk pengirim; nombor sebenar ada dalam medan "Alt"/"Pn".
export function senderPhones(key = {}) {
  return [key.remoteJid, key.remoteJidAlt, key.senderPn, key.participant, key.participantAlt, key.participantPn]
    .filter(j => j && /@s\.whatsapp\.net$/.test(j))
    .map(digitsOf);
}

export function messageText(m = {}) {
  return (m.conversation || m.extendedTextMessage?.text || m.imageMessage?.caption || m.videoMessage?.caption || '').trim();
}

export function loadWaSettings(store) {
  const s = store.getSetting('whatsapp') || {};
  return { enabled: s.enabled === true, owner: typeof s.owner === 'string' ? s.owner : '' };
}
export function saveWaSettings(store, input = {}) {
  const owner = normalizePhone(input.owner);
  if (input.enabled && !/^\d{8,15}$/.test(owner)) throw new Error('Isi nombor WhatsApp kau dulu, contoh 0123456789');
  store.setSetting('whatsapp', { enabled: input.enabled === true, owner });
  return loadWaSettings(store);
}


// ---------- Gambar dari pemilik ----------
// Gambar yang pemilik hantar disimpan dalam workspace OpenClaw (folder "masuk"), supaya agent boleh baca
// dan PWA boleh pratonton. Gambar tanpa arahan menunggu arahan seterusnya (album WhatsApp sampai satu demi satu).
export const MAX_IMAGES = 10;
export const IMAGE_MAX_BYTES = 15 * 1024 * 1024;
export const PENDING_MS = 30 * 60 * 1000;
export const ALBUM_WAIT_MS = 4000;
const IMG_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };

export function inboxDir(oc = process.env.OPENCLAW_HOME || join(homedir(), '.openclaw')) {
  const ws = existsSync(join(oc, 'workspace-marketer')) ? 'workspace-marketer' : 'workspace';
  return join(oc, ws, 'masuk');
}

// "projek <butiran>": post projek siap dari gambar kerja pasang.
export function projekInstruction(detail = '') {
  const d = detail.trim();
  return `Buat post "projek terbaru" untuk media sosial dari gambar kerja pasang yang pemilik hantar.
Butiran dari pemilik: ${d || '(tiada butiran: terangkan secara umum)'}
Writer: tulis caption projek siap: kawasan, apa yang dipasang, manfaat untuk pelanggan, dan CTA. Jangan reka lokasi, pakej, harga atau nama pelanggan yang tiada dalam butiran. Jangan sebut alamat penuh atau nama pelanggan.
Marketer: sediakan pakej post guna gambar pemilik (boleh lebih dari satu gambar setiap post). Kalau gambar menunjukkan wajah orang, nombor rumah atau plat kereta, beritahu pemilik dalam NOTA supaya disemak sebelum post.`;
}

export function withImages(text, paths) {
  return paths.length ? `${text}\n\nGambar dari pemilik (${paths.length}):\n${paths.join('\n')}` : text;
}

const clip = (t, n) => (t.length > n ? t.slice(0, n) + '\n[...]' : t);
const HELP = 'Hantar arahan kepada CEO dalam satu mesej, contoh:\n"Tulis caption Facebook pakej CCTV 4 kamera"\n\nArahan lain:\n*status*: lihat siapa sedang bekerja\n*lulus 12*: luluskan tugasan #12 (boleh tambah catatan)\n*tolak 12 sebab*: tolak langkah yang menunggu\n*cuba 12*: cuba semula tugasan yang gagal\n*pilih 2*: pilih versi Writer atau Editor (atau *pilih 12 2*)\n*pustaka*: 5 tulisan terbaru (*pustaka kata* untuk cari, *pustaka visual* untuk poster dan video)\n*kalendar*: post 7 hari akan datang\n*haq hari*: pakej post untuk draf hari ini\n*haq minggu*: rancang kalendar 7 hari mulai esok\n*dah post 15*: tanda draf #15 sudah dipost\n*haq kempen*: acara 60 hari akan datang (*haq kempen raya* untuk rancang kempen)\n*menang 12 A*: versi A/B yang menang dalam tugasan #12\n*jadual 12*: lulus pakej #12, post sendiri ke Facebook/Instagram/Threads ikut JADUAL (*jadual 12 fb 2026-12-08 20:30* untuk ubah)\n*jadual*: senarai post berjadual (*batal post 5*, *post semula 5*)\n*haq laporan*: laporan prestasi 7 hari (sendiri setiap Isnin 9 pagi)\n*iklan butiran*: draf iklan Meta, contoh *iklan pakej 4 kamera Kajang*\n*pesaing teks*: analisis post pesaing (tampal teks atau hantar gambar)\n*projek butiran*: hantar gambar kerja pasang dulu, kemudian contoh *projek Taman Melati, 4 kamera Tiandy* untuk post projek siap\n\nUntuk ubah hasil tugasan, *balas (reply) laporan bot*, atau mula dengan nombornya: *#12 tukar warna merah*';
const DECIDE_RE = /^(lulus|tolak)\b\s*#?(\d+)?\s*([\s\S]*)$/i;

export function createWhatsApp({ office, store, poster = null, reporter = null, authDir, loadLib = defaultLoadLib, log = console, fileOpts, inbox = inboxDir, albumWait = ALBUM_WAIT_MS, clock = () => new Date(), tickMs = 60000 }) {
  let sock = null, lib = null, stopping = false, retry = 0, retryT = null, pairNumber = null;
  const st = { status: 'off', code: null, me: null, error: null };
  const replyTo = new Map(); // taskId -> jid pemilik yang beri arahan
  const msgTask = new Map(); // id mesej bot -> taskId, supaya balasan (quote) jadi susulan tugasan itu
  function remember(sent, taskId) {
    const mid = sent?.key?.id;
    if (!mid) return;
    msgTask.set(mid, taskId);
    if (msgTask.size > 500) msgTask.delete(msgTask.keys().next().value);
  }

  function set(patch) {
    Object.assign(st, patch);
    office.bus.emit('event', { id: 0, type: 'whatsapp', at: new Date().toISOString(), ...status() });
  }
  function status() { return { ...st, ...loadWaSettings(store) }; }

  async function start({ pair } = {}) {
    const cfg = loadWaSettings(store);
    if (!cfg.enabled) return set({ status: 'off', code: null });
    if (pair) pairNumber = normalizePhone(pair);
    if (!lib) {
      try { lib = await loadLib(); }
      catch { return set({ status: 'missing', error: 'Pakej WhatsApp belum dipasang. Jalankan: bash office.sh update' }); }
    }
    await close();
    stopping = false;
    mkdirSync(authDir, { recursive: true });
    const { state, saveCreds } = await lib.useMultiFileAuthState(authDir);
    if (!state.creds.registered && !pairNumber) return set({ status: 'unpaired', code: null, me: null, error: null });
    set({ status: 'connecting', error: null });
    // Versi WhatsApp Web terkini: versi lama dalam pakej boleh menyebabkan "Couldn't link device".
    const version = lib.fetchVersion ? await lib.fetchVersion() : undefined;
    const s = lib.makeWASocket({ auth: state, logger: lib.logger, browser: lib.browser, version, markOnlineOnConnect: false, syncFullHistory: false });
    sock = s;
    s.ev.on('creds.update', saveCreds);
    s.ev.on('connection.update', async u => {
      if (s !== sock) return;
      if (u.qr && !state.creds.registered && pairNumber && !st.code) {
        try {
          const code = await s.requestPairingCode(pairNumber);
          set({ status: 'pairing', code: String(code).replace(/(.{4})(?=.)/, '$1-') });
        } catch (e) { set({ status: 'error', error: 'Tak dapat minta kod: ' + e.message }); }
      }
      if (u.connection === 'open') {
        retry = 0; pairNumber = null;
        set({ status: 'connected', code: null, error: null, me: digitsOf(s.user?.id) || null });
      }
      if (u.connection === 'close') {
        const code = u.lastDisconnect?.error?.output?.statusCode;
        sock = null;
        if (stopping) return;
        if (code === lib.DisconnectReason?.loggedOut) {
          rmSync(authDir, { recursive: true, force: true });
          pairNumber = null;
          return set({ status: 'unpaired', code: null, me: null, error: 'WhatsApp telah dilog keluar. Sambung semula dengan kod baharu.' });
        }
        // Kod pasangan terikat kepada sambungan ini. Sambungan baharu perlukan kod baharu,
        // jadi kod lama dibuang dan kod baharu diminta sebaik QR pertama sambungan baharu.
        const wasPairing = st.status === 'pairing';
        const wait = wasPairing ? 1000 : Math.min(60000, 2000 * 2 ** retry++);
        set({ status: 'connecting', code: null, error: wasPairing ? 'Kod lama tamat. Kod baharu sedang diminta…' : `Terputus (${code ?? 'rangkaian'}), cuba semula…` });
        retryT = setTimeout(() => start().catch(e => set({ status: 'error', error: e.message })), wait);
      }
    });
    s.ev.on('messages.upsert', ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const m of messages || []) onMessage(m).catch(e => log.error('[whatsapp]', e.message));
    });
  }

  // Gambar menunggu arahan: { paths, at, timer, deferred: { jid, text, linked } }.
  const pending = { paths: [], at: 0, timer: null, deferred: null };
  const freshImages = () => (pending.paths.length && Date.now() - pending.at < PENDING_MS ? pending.paths : []);
  function takeImages() { const p = [...freshImages()]; pending.paths = []; return p; }

  async function saveImage(m) {
    const img = m.message.imageMessage;
    const ext = IMG_EXT[img.mimetype] || '.jpg';
    if (Number(img.fileLength) > IMAGE_MAX_BYTES) throw new Error('Gambar terlalu besar (had 15 MB)');
    if (!lib?.downloadMedia) throw new Error('Versi WhatsApp server tidak boleh muat turun gambar');
    const buf = await lib.downloadMedia(m, sock);
    if (!buf?.length) throw new Error('Gambar kosong');
    if (buf.length > IMAGE_MAX_BYTES) throw new Error('Gambar terlalu besar (had 15 MB)');
    const dir = inbox();
    mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
    const path = join(dir, `wa-${stamp}-${randomBytes(3).toString('hex')}${ext}`);
    writeFileSync(path, buf, { flag: 'wx' });
    return path;
  }

  // Album: tunggu sekejap selepas gambar terakhir, kemudian jalankan arahan (atau beri tahu gambar diterima).
  function arm(jid) {
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => {
      pending.timer = null;
      const d = pending.deferred;
      pending.deferred = null;
      const run = d ? handleText(d.jid, d.text, d.linked)
        : send(jid, { text: `📷 ${pending.paths.length} gambar diterima. Hantar arahan dalam 30 minit, contoh *projek Taman Melati, 4 kamera Tiandy*. Gambar dilampirkan pada arahan itu.` });
      Promise.resolve(run).catch(e => log.error('[whatsapp]', e.message));
    }, albumWait);
    pending.timer.unref?.();
  }

  async function onMessage(m) {
    if (!m?.key || m.key.fromMe) return;
    const jid = m.key.remoteJid;
    if (!jid || jid.endsWith('@g.us') || jid.endsWith('@broadcast') || jid.endsWith('@newsletter')) return;
    const owner = loadWaSettings(store).owner;
    if (!owner || !senderPhones(m.key).includes(owner)) return; // bukan pemilik: abaikan senyap
    const text = messageText(m.message);
    // Balas (quote) mesej bot, atau mula dengan "#12", untuk sambung tugasan itu.
    const ci = m.message?.extendedTextMessage?.contextInfo || m.message?.imageMessage?.contextInfo;
    const linked = ci?.stanzaId ? msgTask.get(ci.stanzaId) ?? null : null;
    if (m.message?.imageMessage) {
      let path;
      try { path = await saveImage(m); } catch (e) { return send(jid, { text: 'Tak dapat simpan gambar: ' + e.message }); }
      if (!freshImages().length) pending.paths = [];
      if (pending.paths.length >= MAX_IMAGES) return send(jid, { text: `Paling banyak ${MAX_IMAGES} gambar untuk satu arahan. Gambar ini tidak dipakai.` });
      pending.paths.push(path); pending.at = Date.now();
      if (text) pending.deferred = { jid, text, linked };
      return arm(jid);
    }
    if (!text) return send(jid, { text: 'Hantar arahan dalam bentuk teks ya, boss.' });
    // Arahan teks semasa album masih sampai: tunggu gambar habis dulu.
    if (pending.timer && !pending.deferred) { pending.deferred = { jid, text, linked }; return arm(jid); }
    return handleText(jid, text, linked);
  }

  async function handleText(jid, text, linked) {
    const hash = text.match(/^#(\d+)\s+([\s\S]+)$/);
    if (hash) { linked = Number(hash[1]); text = hash[2].trim(); }
    const low = text.toLowerCase();
    if (low === 'help' || low === 'bantuan' || low === 'menu') return send(jid, { text: HELP });
    const d = text.match(DECIDE_RE);
    if (d) {
      const approve = !/^tolak$/i.test(d[1]);
      let id = d[2] ? Number(d[2]) : linked;
      if (!id) {
        const w = office.awaiting();
        if (w.length !== 1) return send(jid, { text: w.length ? `Ada ${w.length} tugasan menunggu: ${w.map(t => '#' + t.id).join(', ')}. Sebut nombornya, contoh *lulus ${w[0].id}*.` : 'Tiada tugasan yang menunggu kelulusan.' });
        id = w[0].id;
      }
      try {
        office.decide(id, approve, d[3]);
        replyTo.set(id, replyTo.get(id) || jid);
        return send(jid, { text: approve ? `👍 Tugasan #${id} diluluskan. Pasukan sambung kerja.` : `✋ Langkah dalam tugasan #${id} ditolak. CEO akan sambung tanpa langkah itu.` });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    // "pilih 2" (satu tugasan menunggu, atau balas mesej versi) atau "pilih 12 2".
    const pk = text.match(/^pilih\s+(?:#?(\d+)\s+)?(\d)\s*$/i);
    if (pk) {
      let id = pk[1] ? Number(pk[1]) : linked;
      if (!id) {
        const w = office.awaiting().filter(t => t.steps.some(s => s.variants && s.chosen == null));
        if (w.length !== 1) return send(jid, { text: w.length ? `Ada ${w.length} tugasan menunggu pilihan: ${w.map(t => '#' + t.id).join(', ')}. Sebut nombornya, contoh *pilih ${w[0].id} 1*.` : 'Tiada tugasan yang menunggu pilihan versi.' });
        id = w[0].id;
      }
      try {
        office.choose(id, Number(pk[2]));
        replyTo.set(id, replyTo.get(id) || jid);
        return send(jid, { text: `👍 Versi ${pk[2]} dipilih untuk tugasan #${id}. Pasukan sambung kerja.` });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    const pu = text.match(/^pustaka(?:\s+([\s\S]+))?$/i);
    if (pu) {
      const visual = /^visual$/i.test(pu[1]?.trim() || '');
      const items = store.lib.list({ q: visual ? '' : pu[1]?.trim() || '', agent: visual ? 'editor' : '', limit: 5 });
      if (!items.length) return send(jid, { text: visual ? 'Belum ada visual dalam pustaka. Poster dan video Editor disimpan bila tugasan siap.' : pu[1] ? `Tiada tulisan dalam pustaka dengan "${clip(pu[1], 40)}".` : 'Pustaka masih kosong. Tulisan Writer dan visual Editor disimpan bila tugasan siap.' });
      const head = it => `*#${it.id}* ${kindName(it)}${it.agent === 'editor' ? ' 🎨' : ''}${it.starred ? ' ⭐' : ''}`;
      const body = it => it.agent === 'editor'
        ? (extractFiles(it.text, fileOpts).map(f => f.name).join(', ') || clip(it.text, 150))
        : clip(it.text, 300) + (it.media.length ? `\n📎 ${it.media.length} visual` : '');
      await send(jid, { text: `📚 *Pustaka*${pu[1] ? ` "${clip(pu[1], 40)}"` : ''}\n\n` + items.map(it => `${head(it)}\n${body(it)}`).join('\n\n')
        + '\n\n_Guna semula: hantar arahan dengan *pustaka #id*, contoh "Tulis versi raya dari pustaka #' + items[0].id + '"._' });
      // Pustaka visual: hantar juga fail pertama setiap item supaya boleh dilihat terus.
      if (visual) for (const it of items) await sendFiles(jid, extractFiles(it.text, fileOpts).slice(0, 1), null, `#${it.id}`);
      return;
    }
    if (/^kalendar$/i.test(text)) {
      const items = store.lib.upcoming(7);
      if (!items.length) return send(jid, { text: 'Tiada post draf untuk 7 hari akan datang. Cuba: "Buat kalendar kandungan minggu depan".' });
      const media = it => extractFiles(it.media.join('\n'), fileOpts);
      await send(jid, { text: '🗓️ *Kalendar 7 hari*\n\n' + items.map(it => `*${it.tarikh}*${it.platform ? ' · ' + it.platform : ''} (#${it.id})\n${clip(it.text, 400)}${it.visual ? '\n_Visual: ' + clip(it.visual, 150) + '_' : ''}${media(it).length ? '\n📎 ' + media(it).map(f => f.name).join(', ') : ''}`).join('\n\n') });
      // Visual yang sudah dipasang pada draf: hantar fail pertama setiap draf (paling banyak 4 draf).
      for (const it of items.filter(x => media(x).length).slice(0, 4)) await sendFiles(jid, media(it).slice(0, 1), null, `#${it.id}`);
      return;
    }
    // Aliran harian Marketer (haq.js).
    const dp = parseDahPost(text);
    if (dp) {
      if (!dp.length) return send(jid, { text: 'Sebut nombor draf, contoh *dah post 15*.' });
      const ok = [], bad = [];
      for (const id of dp) { try { store.lib.update(id, { status: 'dipost' }); ok.push('#' + id); } catch { bad.push('#' + id); } }
      return send(jid, { text: (ok.length ? `✅ ${ok.join(', ')} ditanda dipost.` : '') + (bad.length ? `${ok.length ? '\n' : ''}Tiada dalam pustaka: ${bad.join(', ')}` : '') });
    }
    if (/^haq\s+hari$/i.test(text)) {
      const items = store.lib.upcoming(1).filter(it => it.agent === 'writer' && !it.haq_task);
      if (!items.length) return send(jid, { text: 'Tiada draf baharu untuk hari ini dalam Kalendar. Cuba *haq minggu* untuk rancang minggu depan.' });
      const r = handover({ store, office }, items.map(i => i.id));
      replyTo.set(r.task.id, jid);
      return remember(await send(jid, { text: `📦 ${loadNames(store).marketer || 'Marketer'} sediakan pakej untuk ${r.items.map(i => '#' + i.id).join(', ')} (tugasan #${r.task.id}).${items.length > r.items.length ? ` Baki ${items.length - r.items.length} draf: hantar *haq hari* sekali lagi selepas ini.` : ''}` }), r.task.id);
    }
    const kp = text.match(/^haq\s+kempen(?:\s+([\s\S]+))?$/i);
    if (kp) {
      const m = loadMarketer(store);
      const events = upcomingEvents(m.kempen, undefined, 60).filter(e => !e.kecil);
      if (!kp[1]) return send(jid, { text: events.length ? '📅 *Acara 60 hari akan datang*\n' + events.map(e => `• ${e.tarikh} ${e.nama}`).join('\n') + '\n\nBalas *haq kempen <nama>*, contoh *haq kempen ' + eventKey(events[0].nama) + '*.\n_Tarikh bertanda * bergantung pada anak bulan. Ubah senarai di Tetapan Marketer._' : 'Tiada acara dalam 60 hari. Tambah tarikh di Tetapan Marketer > Tarikh kempen.' });
      const ev = findEvent(upcomingEvents(m.kempen, undefined, 120), kp[1]);
      if (!ev) return send(jid, { text: `Tiada acara "${clip(kp[1], 40)}" dalam 120 hari. Balas *haq kempen* untuk senarai.` });
      const t = office.submit(campaignInstruction(ev, m));
      replyTo.set(t.id, jid);
      return remember(await send(jid, { text: `📅 Kempen ${ev.nama} (${ev.tarikh}) sedang dirancang (tugasan #${t.id}). Draf masuk ke Kalendar.` }), t.id);
    }
    // Jadual post (poster.js): kelulusan pemilik untuk auto-post.
    if (poster && /^jadual$/i.test(text)) {
      const up = store.posts.upcoming(15);
      return send(jid, { text: up.length ? '📮 *Post berjadual*\n' + up.map(p => `• #${p.id} ${p.at} ${PLATFORMS[p.platform]?.name || p.platform}${p.task_id ? ` (tugasan #${p.task_id})` : ''}`).join('\n') + '\n\nBalas *batal post <id>* untuk batal.' : 'Tiada post berjadual. Lulus pakej dengan *jadual <nombor tugasan>*.' });
    }
    const jd = poster && parseJadual(text);
    if (jd) {
      if (jd.bad.length) return send(jid, { text: `Tak faham: ${jd.bad.join(', ')}. Contoh: *jadual 12*, *jadual 12 B*, *jadual 12 fb ig*, *jadual 12 2026-12-08 20:30*.` });
      try {
        const r = poster.schedule(jd.taskId, jd);
        const lines = r.scheduled.map(p => `📅 ${p.platform}: ${p.at} (post #${p.id})`).concat(r.skipped.map(s => `⏭️ ${s.platform}: ${s.reason}`));
        return send(jid, { text: (r.scheduled.length ? `✅ Pakej tugasan #${r.taskId}${r.version ? ` versi ${r.version}` : ''} dijadual.\n` : `Tiada post dijadual untuk tugasan #${r.taskId}.\n`) + lines.join('\n') + (r.scheduled.length ? '\n\nBatal dengan *batal post <id>*.' : '') });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    const bp = poster && text.match(/^(batal|cuba)\s+post\s+#?(\d+)$|^post\s+semula\s+#?(\d+)$/i);
    if (bp) {
      try {
        const cancel = bp[1]?.toLowerCase() === 'batal';
        const p = cancel ? poster.cancel(Number(bp[2])) : poster.retry(Number(bp[2] || bp[3]));
        return send(jid, { text: cancel ? `🗑️ Post #${p.id} (${PLATFORMS[p.platform]?.name || p.platform}) dibatalkan.` : `🔁 Post #${p.id} (${PLATFORMS[p.platform]?.name || p.platform}) dicuba semula dalam seminit.` });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    if (/^haq\s+laporan$/i.test(text)) {
      if (!reporter) return send(jid, { text: 'Laporan belum tersedia.' });
      await send(jid, { text: '📊 Mengambil data Insights…' });
      try {
        const t = await reporter.report({ force: true });
        replyTo.set(t.id, jid);
        return remember(await send(jid, { text: `📊 Laporan 7 hari sedang ditulis (tugasan #${t.id}).` }), t.id);
      } catch (e) { return send(jid, { text: 'Tak dapat buat laporan: ' + e.message }); }
    }
    const mn = parseMenang(text);
    if (mn) {
      try {
        const names = markWinner(store, mn.taskId, mn.winner, mn.platform);
        return send(jid, { text: `🏆 Versi ${mn.winner} menang untuk ${names.join(', ')} (tugasan #${mn.taskId}). ${loadNames(store).marketer || 'Marketer'} ikut gaya ini selepas ini.` });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    if (/^haq\s+minggu$/i.test(text)) {
      const t = office.submit(weekInstruction(loadMarketer(store), store.lib.recentPosted(RECENT_POSTS)));
      replyTo.set(t.id, jid);
      return remember(await send(jid, { text: `🗓️ Pelan 7 hari mulai ${addDays(today(), 1)} sedang dirancang (tugasan #${t.id}). Draf masuk ke Kalendar.` }), t.id);
    }
    if (/^pilih\b/i.test(text)) return send(jid, { text: 'Tulis nombor versi, contoh *pilih 2*, atau *pilih 12 2* untuk tugasan #12.' });
    const c = text.match(/^cuba(?:\s+semula)?\s*#?(\d+)?\s*$/i);
    if (c) {
      const id = c[1] ? Number(c[1]) : linked;
      if (!id) return send(jid, { text: 'Sebut nombor tugasan, contoh *cuba 12*, atau balas mesej ralat bot dengan *cuba*.' });
      try {
        office.retry(id);
        replyTo.set(id, replyTo.get(id) || jid);
        return send(jid, { text: `🔁 Tugasan #${id} dicuba semula dari langkah yang gagal.` });
      } catch (e) { return send(jid, { text: e.message }); }
    }
    if (low === 'status') {
      const busy = office.agents().filter(a => a.status === 'working');
      return send(jid, { text: busy.length ? busy.map(a => `• ${loadNames(store)[a.id] || a.name}: ${a.detail || 'bekerja'}`).join('\n') + `\n\nDalam barisan: ${office.queued()}` : 'Semua agent lapang. Tiada tugasan berjalan.' });
    }
    if (/^pesaing\b[:\s]*$/i.test(text) && !freshImages().length) return send(jid, { text: 'Tampal post pesaing selepas *pesaing*, atau hantar screenshot dengan kapsyen *pesaing*.' });
    text = expandShortcut(text, loadMarketer(store));
    const pj = text.match(/^projek\b\s*([\s\S]*)$/i);
    if (pj) {
      if (!freshImages().length) return send(jid, { text: 'Hantar gambar kerja pasang dulu (boleh beberapa), kemudian *projek butiran*, contoh *projek Taman Melati, 4 kamera Tiandy*.' });
      text = projekInstruction(pj[1]);
    }
    try {
      const imgs = freshImages();
      const t = office.submit(withImages(text, imgs), { parentId: linked });
      takeImages();
      replyTo.set(t.id, jid);
      remember(await send(jid, { text: linked
        ? `Susulan untuk #${linked} diterima, tugasan #${t.id}. CEO sambung dari hasil terdahulu.`
        : `Arahan diterima, tugasan #${t.id}${imgs.length ? ` dengan ${imgs.length} gambar` : ''}. CEO sedang merancang. Saya hantar laporan bila siap.` }), t.id);
    } catch (e) {
      await send(jid, { text: 'Tak dapat terima arahan: ' + e.message });
    }
  }

  // Peringatan harian (Tetapan Marketer > Jam peringatan): senarai draf hari ini kepada pemilik, sekali sehari.
  let tickT = null;
  async function remindTick() {
    if (!sock || st.status !== 'connected') return false;
    const m = loadMarketer(store), owner = loadWaSettings(store).owner;
    const now = nowKL(clock());
    if (!owner || !reminderDue(m.ingat, store.getSetting('haq_ingat'), now)) return false;
    store.setSetting('haq_ingat', now.date); // tanda dulu supaya tidak berulang walaupun gagal hantar
    const items = store.lib.upcoming(1, now.date).filter(it => it.agent === 'writer');
    const nudge = eventNudge(upcomingEvents(m.kempen, now.date, 14), now.date);
    if (!items.length && !nudge) return false;
    await send(owner + '@s.whatsapp.net', { text: items.length ? reminderText(items, loadNames(store).marketer, nudge) : nudge.trim() });
    return true;
  }

  async function send(jid, content) {
    if (!sock || st.status !== 'connected') throw new Error('WhatsApp tidak bersambung');
    return sock.sendMessage(jid, content);
  }

  // Laporan bila tugasan dari WhatsApp siap atau gagal.
  async function report(taskId) {
    const jid = replyTo.get(taskId);
    if (!jid) return;
    replyTo.delete(taskId);
    const t = store.task(taskId);
    if (!t) return;
    if (t.status === 'error') return remember(await send(jid, { text: `❌ Tugasan #${t.id} gagal.\n${clip(t.error || '', 800)}\n\nBalas *cuba ${t.id}* untuk cuba semula dari langkah yang gagal.` }), t.id);
    const done = t.steps.filter(s => s.status === 'done');
    // Hasil akhir bagi setiap agent: langkah terakhir agent itu (termasuk pembetulan).
    const latest = new Map();
    for (const s of done) latest.set(stepKey(s), s);
    let msg = `✅ Tugasan #${t.id} siap: ${clip(t.instruction.replace(/^\[MOD: \w+\]\n/, ''), 120)}`;
    if (t.summary) msg += `\n\n*Laporan CEO*\n${t.summary}`;
    else if (t.reply) msg += `\n\n*CEO:* ${t.reply}`;
    for (const [k, s] of latest) {
      // Writer: hantar teks siap post sahaja (mudah forward). Iklan dan hasil tanpa label: teks penuh.
      // Teks siap post dipakai hanya bila ia mengandungi semua bahagian (skrip video: caption sahaja, jadi hantar penuh).
      const st = s.agent === 'writer' ? structure(s.output, s.format) : null;
      const ready = st?.ready && st.sections.every(x => st.ready.includes(x.text)) ? st.ready : null;
      msg += `\n\n*${keyName(k, loadNames(store))}*\n${clip(ready || s.output || '', 2500)}`;
    }
    msg += `\n\n_Balas mesej ini untuk minta perubahan pada tugasan #${t.id}._`;
    remember(await send(jid, { text: clip(msg, 12000) }), t.id);
    const files = [];
    for (const s of latest.values()) files.push(...extractFiles(s.output, fileOpts));
    await sendFiles(jid, files, t.id);
  }

  // Hantar fail (gambar, video, audio, dokumen) yang dibenarkan dan tidak terlalu besar. Tiada pendua.
  async function sendFiles(jid, found, taskId, label = '') {
    const files = [], seen = new Set();
    for (const f of found) {
      const r = resolveAllowed(f.path, fileOpts);
      if (r && !seen.has(r.real) && r.size <= MAX_FILE_BYTES) { seen.add(r.real); files.push(r); }
    }
    for (const f of files.slice(0, MAX_FILES)) {
      const src = { url: f.real };
      const cap = label ? `${label} ${f.name}` : f.name;
      const content = f.kind === 'image' && f.type !== 'image/gif' ? { image: src, caption: cap }
        : f.kind === 'video' ? { video: src, caption: cap, mimetype: f.type }
        : f.kind === 'audio' ? { audio: src, mimetype: f.type }
        : { document: src, mimetype: f.type.split(';')[0], fileName: f.name };
      try { const m = await send(jid, content); if (taskId != null) remember(m, taskId); } catch (e) { log.error('[whatsapp] gagal hantar fail', f.name, e.message); }
    }
  }

  // Minta kelulusan melalui WhatsApp untuk semua tugasan (termasuk yang dihantar dari PWA).
  async function askApproval(e) {
    const owner = loadWaSettings(store).owner;
    if (!owner || st.status !== 'connected') return;
    const jid = replyTo.get(e.taskId) || `${owner}@s.whatsapp.net`;
    const t = store.task(e.taskId);
    if (e.choose) {
      const who = loadNames(store)[e.agent] || e.agent || 'Writer';
      let m = `${e.agent === 'editor' ? '🎨' : '✍️'} ${who} siapkan ${e.variants.length} versi untuk tugasan #${e.taskId}.\n${clip(t?.instruction || '', 150)}`;
      e.variants.forEach((v, i) => {
        const st = e.agent === 'editor' ? null : structure(v, e.format);
        const ready = st?.ready && st.sections.every(x => st.ready.includes(x.text)) ? st.ready : v;
        m += `\n\n*Versi ${i + 1}*\n${clip(ready, 1500)}`;
      });
      m += `\n\nBalas *pilih 1*${e.variants.length > 2 ? ', *pilih 2* atau *pilih 3*' : ' atau *pilih 2*'}.`;
      const sent = await send(jid, { text: clip(m, 12000) });
      remember(sent, e.taskId);
      // Visual: hantar fail setiap versi supaya boleh dilihat sebelum memilih.
      if (e.agent === 'editor') for (const [i, v] of e.variants.entries()) await sendFiles(jid, extractFiles(v, fileOpts).slice(0, 1), e.taskId, `Versi ${i + 1}:`);
      return;
    }
    let msg = `⏸️ Tugasan #${e.taskId} perlukan kelulusan kau.\n${clip(t?.instruction || '', 150)}\n\n*${loadNames(store)[e.agent] || e.agent} akan:* ${clip(e.task || '', 600)}`;
    if (e.preview) msg += `\n\n*Hasil ${loadNames(store)[e.preview.agent] || e.preview.agent}:*\n${clip(e.preview.output, 2500)}`;
    msg += `\n\nBalas *lulus ${e.taskId}* atau *tolak ${e.taskId} sebab*.\nBoleh tambah catatan, contoh: *lulus ${e.taskId} post pukul 8 malam*`;
    remember(await send(jid, { text: msg }), e.taskId);
  }

  office.bus.on('event', e => {
    // Laporan mingguan automatik: hantar hasilnya kepada pemilik.
    if (e.type === 'task' && e.status === 'queued' && /^\[MOD: LAPORAN\]/.test(e.instruction || '') && !replyTo.has(e.taskId)) {
      const owner = loadWaSettings(store).owner;
      if (owner) replyTo.set(e.taskId, `${owner}@s.whatsapp.net`);
    }
    // Keputusan auto-post: maklumkan pemilik.
    if (e.type === 'post' && ['dipost', 'gagal', 'terlepas', 'amaran'].includes(e.status)) {
      const owner = loadWaSettings(store).owner;
      if (owner && st.status === 'connected') {
        const msg = e.status === 'dipost' ? `✅ Dipost ke ${e.platform}${e.taskId ? ` (tugasan #${e.taskId})` : ''}.${e.permalink ? '\n' + e.permalink : ''}`
          : e.status === 'amaran' ? `⚠️ ${e.error}`
          : `${e.status === 'gagal' ? '❌ Gagal post' : '⏰ Terlepas'} ke ${e.platform} (post #${e.id}).\n${clip(e.error || `Dijadual ${e.at}, tablet tidak aktif.`, 500)}\n\nBalas *post semula ${e.id}* untuk cuba sekarang.`;
        send(`${owner}@s.whatsapp.net`, { text: msg }).catch(err => log.error('[whatsapp] gagal maklum post', err.message));
      }
    }
    if (e.type === 'task' && e.status === 'awaiting') askApproval(e).catch(err => log.error('[whatsapp] gagal minta kelulusan', err.message));
    // Tugasan dari PWA yang gagal: maklumkan pemilik juga, supaya dia boleh cuba semula dari luar.
    if (e.type === 'task' && e.status === 'error' && !replyTo.has(e.taskId)) {
      const owner = loadWaSettings(store).owner;
      if (owner && st.status === 'connected') { replyTo.set(e.taskId, `${owner}@s.whatsapp.net`); }
    }
    if (e.type === 'task' && (e.status === 'done' || e.status === 'error') && replyTo.has(e.taskId)) {
      report(e.taskId).catch(err => log.error('[whatsapp] gagal hantar laporan', err.message));
    }
  });

  if (tickMs > 0) {
    tickT = setInterval(() => remindTick().catch(err => log.error('[whatsapp] gagal hantar peringatan', err.message)), tickMs);
    tickT.unref?.();
  }

  async function close() {
    clearTimeout(retryT);
    if (!sock) return;
    stopping = true;
    const s = sock; sock = null;
    try { s.end?.(undefined); } catch {}
  }

  return {
    status,
    remindTick,
    start: () => start().catch(e => set({ status: 'error', error: e.message })),
    pair: async number => {
      const n = normalizePhone(number);
      if (!/^\d{8,15}$/.test(n)) throw new Error('Nombor bot tidak sah');
      st.code = null;
      await start({ pair: n });
      return status();
    },
    stop: async () => { await close(); set({ status: 'off', code: null }); },
    logout: async () => {
      try { await sock?.logout?.(); } catch {}
      await close();
      rmSync(authDir, { recursive: true, force: true });
      pairNumber = null;
      set({ status: loadWaSettings(store).enabled ? 'unpaired' : 'off', code: null, me: null, error: null });
    },
    _onMessage: onMessage, _report: report, _replyTo: replyTo, _set: set,
  };
}

// Baileys dimuat hanya bila channel dihidupkan, supaya server tetap jalan walaupun pakej belum dipasang.
async function defaultLoadLib() {
  const b = await import('@whiskeysockets/baileys');
  let logger;
  // Hanya ralat dicetak ke log server (bash office.sh logs), supaya masalah sambungan boleh disemak.
  try { logger = (await import('pino')).default({ level: process.env.WA_LOG || 'error' }); } catch {}
  return {
    makeWASocket: b.default?.default || b.default || b.makeWASocket,
    useMultiFileAuthState: b.useMultiFileAuthState,
    DisconnectReason: b.DisconnectReason,
    // Kod pasangan hanya diterima bila nama pelayar sah (Chrome). Nama tersuai ditolak oleh WhatsApp.
    browser: b.Browsers?.macOS ? b.Browsers.macOS('Chrome') : ['Mac OS', 'Chrome', '14.4.1'],
    fetchVersion: async () => {
      try {
        const r = await Promise.race([b.fetchLatestBaileysVersion(), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 8000))]);
        return r?.version;
      } catch { return undefined; }
    },
    logger,
    // Muat turun gambar yang pemilik hantar. reuploadRequest minta WhatsApp hantar semula media lama.
    downloadMedia: (m, sock) => b.downloadMediaMessage(m, 'buffer', {}, { logger, reuploadRequest: sock?.updateMediaMessage }),
  };
}
