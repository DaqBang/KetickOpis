// Aliran harian Marketer (Haq): serah draf Kalendar kepada Haq, pelan mingguan, log post dan peringatan WhatsApp.
// Fungsi di sini tulen (tiada I/O) supaya mudah diuji; server, PWA dan WhatsApp guna fungsi yang sama.
import { PLATFORMS, parsePackages } from './marketer.js';
import { today, addDays } from './library.js';

export const MAX_HANDOVER = 3; // refsBlock melampirkan paling banyak 3 item pustaka
export const RECENT_POSTS = 8;

const clip = (t, n) => (t.length > n ? t.slice(0, n) + '…' : t);
const activeNames = m => (m?.platforms || []).map(k => PLATFORMS[k]?.name).filter(Boolean).join(', ');

// Arahan untuk Haq sediakan pakej post dari draf pustaka. Teks dan visual draf dilampirkan oleh refsBlock ("pustaka #id").
export function handoverInstruction(items) {
  const list = items.slice(0, MAX_HANDOVER);
  if (!list.length) throw new Error('Tiada draf untuk diserah');
  const lines = list.map(it => `- pustaka #${it.id}${it.tarikh ? `, post pada ${it.tarikh}` : ''}${it.platform ? `, platform ${it.platform}` : ''}`);
  return `Serah kepada Marketer: sediakan pakej post untuk draf Kalendar berikut.
${lines.join('\n')}
Guna teks draf sebagai caption asas dan visual yang terpasang pada draf (kalau ada). Rancang satu langkah marketer sahaja: draf sudah ditulis, jadi Writer dan Editor tidak perlu kecuali draf tiada teks yang boleh dipost.`;
}

// "haq minggu": Writer rancang kalendar 7 hari mulai esok ikut Tetapan Marketer, elak topik post terkini.
export function weekInstruction(m, recent = [], from = addDays(today(), 1)) {
  const until = addDays(from, 6);
  let s = `Rancang kalendar kandungan media sosial dari ${from} hingga ${until}. Writer: hasilkan jenis tulisan kalendar`;
  s += m?.seminggu ? ` dengan ${m.seminggu} post.` : '.';
  if (activeNames(m)) s += ` Platform: ${activeNames(m)}.`;
  if (m?.tema) s += ` Ikut tema mingguan: ${m.tema}.`;
  if (m?.waktu) s += ` Waktu post: ${m.waktu}.`;
  s += ' Jangan buat langkah marketer: draf masuk ke Kalendar dahulu dan pemilik serah kepada Marketer kemudian.';
  if (recent.length) s += `\nTopik yang baru dipost (jangan ulang):\n${recent.map(r => '- ' + clip(firstLine(r.text), 100)).join('\n')}`;
  return s;
}

const firstLine = t => String(t || '').split('\n').find(l => l.trim())?.trim() || '';

// Untuk prompt Marketer: post terkini supaya sudut dan hashtag tidak berulang.
export function recentBlock(recent = []) {
  if (!recent.length) return '';
  return `\n\nPost yang baru dipost oleh pemilik (jangan ulang ayat pembuka, sudut atau CTA yang sama):\n${recent.map(r => `- ${r.posted_at ? r.posted_at.slice(0, 10) + ': ' : ''}${clip(firstLine(r.text), 120)}`).join('\n')}`;
}

// "dah post 15", "dahpost #15", "dah post 15 16": nombor item pustaka.
export function parseDahPost(text) {
  const m = String(text).match(/^dah\s*post\b([\s#\d,]*)$/i);
  if (!m) return null;
  return [...new Set([...m[1].matchAll(/\d+/g)].map(x => Number(x[0])))];
}

// Jam peringatan: "HH:MM" (24 jam) atau kosong.
export const validTime = v => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));

// Masa sekarang di Malaysia: { date: 'YYYY-MM-DD', hm: 'HH:MM' }.
export function nowKL(d = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
}

// Peringatan harian: sekali sehari, selepas jam yang ditetapkan, dan hanya kalau ada draf hari ini.
export function reminderDue(ingat, lastSent, now = nowKL()) {
  return Boolean(ingat) && lastSent !== now.date && now.hm >= ingat;
}

export function reminderText(items, marketerName = 'Marketer', nudge = '') {
  return `🔔 *Post hari ini (${items.length})*\n\n` + items.map(it => `*#${it.id}*${it.platform ? ' · ' + it.platform : ''}${it.media?.length ? ' · 🖼' : ''}\n${clip(it.text, 300)}`).join('\n\n')
    + `\n\nBalas *haq hari* supaya ${marketerName} sediakan pakej post. Selepas post, balas *dah post ${items.map(i => i.id).join(' ')}*.` + nudge;
}

// Serah draf pustaka kepada Haq: buat tugasan baharu dan catat tugasan itu pada setiap draf.
export function handover({ store, office }, ids) {
  const items = [...new Set(ids.map(Number))].map(id => store.lib.get(id)).filter(Boolean).slice(0, MAX_HANDOVER);
  if (!items.length) throw Object.assign(new Error('Tiada draf itu dalam pustaka'), { code: 404 });
  if (items.some(it => it.agent !== 'writer')) throw new Error('Hanya draf tulisan boleh diserah kepada Marketer');
  const task = office.submit(handoverInstruction(items));
  store.lib.setHaqTask(items.map(i => i.id), task.id);
  return { task, items };
}

// ---------- Fasa C: kempen bermusim ----------
// Tarikh tetap setiap tahun dijana sendiri. Perayaan ikut kalendar bulan (Raya, CNY, Deepavali) berubah setiap tahun,
// jadi pemilik simpan dalam Tetapan Marketer > Tarikh kempen (satu baris: "YYYY-MM-DD Nama").
export const FIXED_EVENTS = [
  ['01-01', 'Tahun Baru'], ['08-31', 'Hari Merdeka'], ['09-16', 'Hari Malaysia'],
  ['11-11', 'Jualan 11.11'], ['12-12', 'Jualan 12.12'], ['12-25', 'Krismas'],
];
export const CAMPAIGN_DAYS = 14; // kempen bermula 2 minggu sebelum tarikh
export const LOOKAHEAD = 45;

export function parseKempen(text = '') {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.trim().match(/^(\d{4}-\d{2}-\d{2})\s+(.+)$/);
    if (m && !Number.isNaN(Date.parse(m[1] + 'T00:00:00Z'))) out.push({ tarikh: m[1], nama: m[2].trim().slice(0, 60) });
  }
  return out;
}

export function kempenErrors(text = '') {
  return String(text).split(/\r?\n/).map((l, i) => [i + 1, l.trim()]).filter(([, l]) => l && !parseKempen(l).length).map(([n]) => n);
}

// Acara dalam `days` hari dari `from`: tarikh tetap tahun ini dan depan, gaji hujung bulan (25 hb), dan senarai pemilik.
export function upcomingEvents(kempen = '', from = today(), days = LOOKAHEAD) {
  const until = addDays(from, days);
  const y = Number(from.slice(0, 4));
  const all = [];
  for (const yr of [y, y + 1]) {
    for (const [md, nama] of FIXED_EVENTS) all.push({ tarikh: `${yr}-${md}`, nama });
    for (let mo = 1; mo <= 12; mo++) all.push({ tarikh: `${yr}-${String(mo).padStart(2, '0')}-25`, nama: 'Gaji hujung bulan', kecil: true });
  }
  all.push(...parseKempen(kempen));
  const seen = new Set();
  return all.filter(e => e.tarikh >= from && e.tarikh <= until)
    .filter(e => { const k = e.tarikh + e.nama.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.tarikh.localeCompare(b.tarikh));
}

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Kata kunci pendek untuk "haq kempen <kata>": perkataan pertama yang bukan perkataan umum.
const COMMON = new Set(['hari', 'raya', 'tahun', 'baru', 'jualan', 'sambutan', '*']);
export function eventKey(nama) {
  const words = String(nama).toLowerCase().split(/\s+/).filter(Boolean);
  return words.find(w => !COMMON.has(w)) || words[0] || '';
}

export function findEvent(events, query) {
  const q = String(query || '').toLowerCase().trim();
  if (!q) return null;
  return events.find(e => e.nama.toLowerCase().includes(q)) || null;
}

// "haq kempen raya": Writer rancang siri post 2 minggu sebelum tarikh acara, masuk ke Kalendar.
export function campaignInstruction(ev, m, from = addDays(today(), 1)) {
  const start = [addDays(ev.tarikh, -CAMPAIGN_DAYS), from].sort().at(-1);
  const n = Math.max(3, Math.min(8, Math.ceil(daysBetween(start, ev.tarikh) / 2) + 1));
  let s = `Rancang kempen "${ev.nama}" (${ev.tarikh}${/\*$/.test(ev.nama) ? ', tarikh anggaran' : ''}). Writer: hasilkan jenis tulisan kalendar dari ${start} hingga ${ev.tarikh}, kira-kira ${n} post: pembuka minat, tawaran, kiraan detik, dan ucapan pada hari itu.`;
  if (activeNames(m)) s += ` Platform: ${activeNames(m)}.`;
  s += ' Jangan reka diskaun atau harga: kalau tiada tawaran dalam arahan atau profil syarikat, tulis [TAWARAN] sebagai ruang untuk pemilik isi.';
  s += ' Jangan buat langkah marketer: draf masuk ke Kalendar dahulu.';
  return s;
}

// Blok untuk prompt Writer kalendar dan Marketer: acara yang boleh dijadikan sudut post.
export function eventsBlock(events = []) {
  const big = events.filter(e => !e.kecil);
  if (!events.length) return '';
  return `\n\nAcara akan datang (guna sebagai sudut post kalau sesuai, jangan paksa): ${(big.length ? big : events).slice(0, 5).map(e => `${e.nama} ${e.tarikh}`).join('; ')}.`;
}

// Peringatan: acara besar dalam 14 hari.
export function eventNudge(events = [], from = today()) {
  const e = events.find(x => !x.kecil && daysBetween(from, x.tarikh) <= CAMPAIGN_DAYS && daysBetween(from, x.tarikh) >= 0);
  if (!e) return '';
  const d = daysBetween(from, e.tarikh);
  return `\n\n📅 ${e.nama} ${d === 0 ? 'hari ini' : `dalam ${d} hari`}. Balas *haq kempen ${eventKey(e.nama)}* untuk rancang kempen.`;
}

// ---------- Fasa C: A/B ----------
export const AB_KEEP = 5;

export function migrateAb(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS ab_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    platform TEXT NOT NULL,
    win TEXT NOT NULL,
    lose TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(task_id, platform)
  )`);
}

export function makeAb(db) {
  const ins = db.prepare('INSERT INTO ab_results (task_id, platform, win, lose) VALUES (?,?,?,?) ON CONFLICT(task_id, platform) DO UPDATE SET win=excluded.win, lose=excluded.lose, created_at=datetime(\'now\')');
  const recent = db.prepare('SELECT * FROM ab_results ORDER BY created_at DESC, id DESC LIMIT ?');
  const byTask = db.prepare('SELECT * FROM ab_results WHERE task_id=?');
  return {
    record: (taskId, platform, win, lose) => ins.run(taskId, platform, win, lose),
    recent: (n = AB_KEEP) => recent.all(n),
    forTask: id => byTask.all(id),
  };
}

// Pakej A/B dari hasil Marketer: { platformName: { A, B } }.
export function abPairs(parts) {
  const out = {};
  for (const sec of parts?.sections || []) {
    if (!sec.ab) continue;
    (out[sec.platformName] ||= {})[sec.ab] = sec.text;
  }
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v.A && v.B));
}

// Rekod pemenang. `platform` kosong: semua platform dalam tugasan itu.
export function recordWinner(store, taskId, parts, winner, platform = '') {
  const w = String(winner).toUpperCase();
  if (w !== 'A' && w !== 'B') throw new Error('Pemenang mesti A atau B');
  const pairs = abPairs(parts);
  const names = Object.keys(pairs).filter(n => !platform || n.toLowerCase().startsWith(String(platform).toLowerCase()) || PLATFORMS[platform]?.name === n);
  if (!names.length) throw new Error(Object.keys(pairs).length ? `Tiada pakej A/B untuk platform "${platform}"` : `Tugasan #${taskId} tiada pakej A/B`);
  for (const n of names) store.ab.record(taskId, n, pairs[n][w], pairs[n][w === 'A' ? 'B' : 'A']);
  return names;
}

export function abBlock(results = []) {
  if (!results.length) return '';
  return `\n\nKeputusan A/B pemilik (versi MENANG lebih menjadi; ikut gaya itu, elak gaya KALAH):\n${results.map(r => `- ${r.platform}: MENANG "${clip(firstLine(r.win), 120)}" | KALAH "${clip(firstLine(r.lose), 120)}"`).join('\n')}`;
}

// "menang 12 A", "menang 12 fb B".
export function parseMenang(text) {
  const m = String(text).trim().match(/^menang\s+#?(\d+)\s+(?:(\S+)\s+)?([ab])$/i);
  return m ? { taskId: Number(m[1]), platform: m[2] || '', winner: m[3].toUpperCase() } : null;
}

// ---------- Fasa C: pemantau pesaing ----------
export function competitorInstruction(text = '') {
  const t = String(text).trim();
  return `Analisis post pesaing yang pemilik tampal${t ? '' : ' (dalam gambar)'}.${t ? `\nPost pesaing:\n"""\n${t.slice(0, 4000)}\n"""` : ''}
Rancang satu langkah marketer sahaja. Marketer: dalam NOTA, ringkaskan tawaran, harga, sudut dan kelemahan post itu dalam 3 hingga 5 baris.
Kemudian sediakan pakej post balasan kita yang menonjolkan kelebihan syarikat dari profil syarikat. Jangan sebut atau perli nama pesaing, jangan salin ayat mereka, dan jangan reka harga atau tawaran.`;
}

// ---------- Draf iklan ----------
export function adInstruction(text = '', bajet = '') {
  return `[MOD: IKLAN]
Sediakan draf iklan Meta (Facebook dan Instagram) untuk: ${String(text).trim() || 'produk utama syarikat'}.${bajet ? `\nBajet dan kawasan pemilik: ${bajet}.` : ''}
Rancang dua langkah: writer dengan jenis tulisan iklan, kemudian marketer.`;
}

export function adBlock() {
  return `\n\nIni DRAF IKLAN, bukan pakej post. Jangan tulis PAKEJ. Pemilik pasang iklan sendiri di Meta Ads Manager. Tulis dalam bentuk ini:
OBJEKTIF: <contoh: Mesej (WhatsApp), Trafik, atau Kesedaran>
SASARAN: <lokasi (bandar atau radius), umur, jantina kalau perlu, minat>
BAJET: <bajet harian dalam RM dan tempoh dalam hari; ikut bajet pemilik kalau ada>
PENEMPATAN: <Advantage+ atau pilihan tertentu>
TEKS UTAMA: <teks iklan, guna teks Writer sebagai asas>
TAJUK: <maks 40 aksara>
PENERANGAN: <maks 30 aksara>
BUTANG: <contoh: Hantar Mesej WhatsApp, Ketahui Lebih Lanjut>
VISUAL: <laluan fail visual kalau ada, atau cadangan visual>
NOTA: <perkara untuk pemilik semak sebelum terbit>
Jangan janji jualan atau keputusan. Jangan reka harga, diskaun atau testimoni.`;
}

// Pintasan arahan (PWA dan WhatsApp): "pesaing <teks>" jadi arahan analisis pesaing; "iklan <butiran>" jadi draf iklan.
export function expandShortcut(text, m = null) {
  const s = String(text || '');
  const pc = s.match(/^pesaing\b[:\s]*([\s\S]*)$/i);
  if (pc) return competitorInstruction(pc[1]);
  const ik = s.match(/^iklan\b[:\s]*([\s\S]*)$/i);
  if (ik) return adInstruction(ik[1], m?.iklan || '');
  return text;
}

// Tanda pemenang A/B pada hasil Marketer terakhir dalam tugasan.
export function markWinner(store, taskId, winner, platform = '') {
  const t = store.task(Number(taskId));
  if (!t) throw Object.assign(new Error(`Tiada tugasan #${taskId}`), { code: 404 });
  const s = [...t.steps].reverse().find(x => x.agent === 'marketer' && x.status === 'done' && x.output);
  if (!s) throw new Error(`Tugasan #${t.id} tiada hasil Marketer`);
  return recordWinner(store, t.id, parsePackages(s.output), winner, platform);
}
