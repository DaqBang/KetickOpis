// Aliran harian Marketer (Haq): serah draf Kalendar kepada Haq, pelan mingguan, log post dan peringatan WhatsApp.
// Fungsi di sini tulen (tiada I/O) supaya mudah diuji; server, PWA dan WhatsApp guna fungsi yang sama.
import { PLATFORMS } from './marketer.js';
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

export function reminderText(items, marketerName = 'Marketer') {
  return `🔔 *Post hari ini (${items.length})*\n\n` + items.map(it => `*#${it.id}*${it.platform ? ' · ' + it.platform : ''}${it.media?.length ? ' · 🖼' : ''}\n${clip(it.text, 300)}`).join('\n\n')
    + `\n\nBalas *haq hari* supaya ${marketerName} sediakan pakej post. Selepas post, balas *dah post ${items.map(i => i.id).join(' ')}*.`;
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
