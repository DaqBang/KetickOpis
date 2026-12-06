// Semakan automatik visual Editor untuk CEO: baca saiz piksel dari kepala fail (tanpa pustaka luar)
// dan banding dengan saiz yang diminta. Semakan ini tidak membaca isi gambar, jadi teks, logo dan
// nombor telefon disemak melalui baris SEMAKAN yang Editor tulis dan senarai semak dalam prompt CEO.
import { openSync, readSync, closeSync } from 'node:fs';
import { resolveAllowed, extractFiles } from './files.js';
import { VISUALS } from './visuals.js';
import { postSize, calendarPosts } from './brief.js';

function head(path, n = 64 * 1024) {
  const fd = openSync(path, 'r');
  try { const b = Buffer.alloc(n); const r = readSync(fd, b, 0, n, 0); return b.subarray(0, r); } finally { closeSync(fd); }
}

// Pulangkan [lebar, tinggi] untuk PNG, JPEG, GIF dan WebP, atau null kalau tidak dikenali.
export function imageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
  if (buf.length >= 10 && buf.toString('latin1', 0, 3) === 'GIF') return [buf.readUInt16LE(6), buf.readUInt16LE(8)];
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const t = buf.toString('latin1', 12, 16);
    if (t === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
    if (t === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
    if (t === 'VP8L') { const v = buf.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
    return null;
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return null;
}

export function fileSize(path, opts) {
  const f = resolveAllowed(path, opts);
  if (!f || f.kind !== 'image') return null;
  try { return imageSize(head(f.real)); } catch { return null; }
}

// Saiz yang dijangka bagi satu fail gambar: ikut jenis visual langkah, atau ikut platform post kalendar
// (bahagian "=== POST n ===" dalam balasan Editor yang memuat fail itu).
function expected(step, file, posts) {
  const v = VISUALS[step.format];
  if (v?.kind === 'image') return [v.w, v.h];
  if (!posts?.length) return null;
  let cur = null;
  for (const line of String(step.output).split(/\r?\n/)) {
    const h = line.match(/POST[ \t]*(\d+)/i);
    if (h) cur = Number(h[1]);
    else if (cur && line.includes(file.path)) return posts[cur - 1] ? postSize(posts[cur - 1].platform) : null;
  }
  return null;
}

// Nota semakan untuk setiap langkah editor yang ada fail gambar. `results` ialah langkah yang sudah siap (agent, format, output).
export function checkVisuals(results, settings, opts) {
  const notes = [];
  results.forEach((r, i) => {
    if (r.agent !== 'editor' || r.output === undefined) return;
    if (VISUALS[r.format]?.kind === 'video') return;
    const prev = results.slice(0, i).findLast(x => x.agent === 'writer' && x.output !== undefined);
    const posts = prev?.format === 'kalendar' ? calendarPosts(prev.output) : null;
    const files = extractFiles(r.output, opts);
    const label = `Langkah ${i + 1}`;
    if (!files.length) { notes.push(`- ${label}: tiada fail ditemui dalam balasan Editor. Minta Editor simpan fail dan tulis laluan penuh.`); return; }
    for (const f of files.filter(x => x.kind === 'image')) {
      const got = fileSize(f.path, opts);
      if (!got) continue;
      const want = expected(r, f, posts);
      if (want && (got[0] !== want[0] || got[1] !== want[1])) notes.push(`- ${label}: ${f.name} bersaiz ${got[0]} x ${got[1]} tetapi patut ${want[0]} x ${want[1]}. Minta Editor ubah saiz.`);
      else if (!want && Math.min(...got) < 400) notes.push(`- ${label}: ${f.name} bersaiz ${got[0]} x ${got[1]}, terlalu kecil untuk dimuat naik.`);
    }
    const logo = settings?.editor?.logo;
    if (logo && !resolveAllowed(logo, opts)) notes.push(`- ${label}: fail logo "${logo}" dalam Tetapan Editor tidak ditemui, jadi logo mungkin tiada pada visual. Beritahu pemilik.`);
  });
  return notes.length ? `Semakan automatik visual Editor:\n${notes.join('\n')}\n\n` : '';
}

export const VISUAL_CHECKLIST = `Kalau ada hasil Editor, semak juga: saiz sepadan dengan jenis visual, teks besar dan terbaca di telefon, logo dan teks tetap ada, nombor telefon atau cara hubungi sama tepat dengan tugasan, dan teks pada visual sama dengan tulisan Writer. Baris "SEMAKAN:" dalam balasan Editor ialah pengakuan Editor sendiri, bukan bukti: kalau ia mengaku ada yang tidak lengkap atau tiada baris itu, minta pembetulan.\n\n`;
