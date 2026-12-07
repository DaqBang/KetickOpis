// Alat video Editor (server/tools/hanan-video.mjs): disalin ke workspace Editor semasa server dihidupkan,
// dan arahan penggunaannya ditambah pada tugasan Editor yang melibatkan video.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { VISUALS } from './visuals.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), 'tools', 'hanan-video.mjs');
// Dibaca setiap kali dipanggil supaya ujian boleh tukar OPENCLAW_HOME.
const ocHome = () => process.env.OPENCLAW_HOME || join(homedir(), '.openclaw');
export const toolPath = (oc = ocHome(), ws = 'workspace-editor') => join(oc, ws, 'tools', 'hanan-video.mjs');

// Salin alat kalau workspace Editor wujud. Versi terkini sentiasa dipasang selepas `office.sh update` dan restart.
// `ws`: workspace agent. Marketer juga dapat alat ini untuk ubah saiz visual ikut platform.
export function installTools({ oc = ocHome(), src = SRC, ws = 'workspace-editor' } = {}) {
  if (!existsSync(join(oc, ws))) return { ok: false, reason: `${ws} belum wujud` };
  try {
    const dest = toolPath(oc, ws);
    mkdirSync(dirname(dest), { recursive: true });
    const same = existsSync(dest) && readFileSync(dest).equals(readFileSync(src));
    if (!same) copyFileSync(src, dest);
    return { ok: true, path: dest, updated: !same };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

// Tugasan perlu alat video kalau jenis visualnya video, atau tugasan sebut video, gif, muzik atau sarikata.
const VIDEO_WORDS = /video|slideshow|slaid|gif|muzik|lagu|sarikata|subtitle|mp4|reel|tiktok|potong|mampat|gabung/i;
export const wantsTools = step => VISUALS[step?.format]?.kind === 'video' || VIDEO_WORDS.test(String(step?.task || ''));

export function toolsBlock(oc = ocHome()) {
  const p = toolPath(oc);
  if (!existsSync(p)) return '';
  const n = `node ${p}`;
  return `\n\nAlat video siap guna. Guna alat ini dahulu untuk kerja video: ia pilih encoder yang ada pada peranti ini dan tidak menimpa fail sedia ada.
- ${n} info <fail>
- ${n} trim <fail> <mula> <tamat|+tempoh>   (masa dalam saat atau mm:ss)
- ${n} compress <fail> [--mb 16] [--max 720]   (WhatsApp: --mb 16)
- ${n} concat <fail1> <fail2> ... [--size 1080x1920]
- ${n} audio <video> <muzik> [--vol 0.25]
- ${n} subs <video> <fail.srt>
- ${n} convert <fail> <mp4|gif|mp3|m4a|wav|jpg|png>
- ${n} slideshow <gambar1> <gambar2> ... [--sec 3] [--fade 0.6] [--size 1080x1920] [--music fail]
Tambah --out <laluan> kalau mahu nama fail tertentu. Baris "HASIL: <laluan>" pada hujung output ialah fail siap: tulis laluan itu dalam balasan.
Kalau alat beri RALAT, baca mesejnya dan betulkan input. Guna ffmpeg terus hanya kalau alat tidak menyokong kerja itu.`;
}

// Marketer: ubah saiz visual pilihan kepada saiz setiap platform aktif, sebelum tulis pakej.
// `keys`: platform aktif Tetapan Marketer (fb, ig, tiktok, wa_status).
export function marketerToolsBlock(keys = [], oc = ocHome()) {
  const p = toolPath(oc, 'workspace-marketer');
  if (!existsSync(p) || !keys.length) return '';
  return `\n\nSaiz visual ikut platform: kalau ada fail GAMBAR (png, jpg, webp) dari Editor atau dari pemilik, jalankan arahan ini untuk setiap gambar yang kau guna (gambar pilihan Editor: sekali sahaja; gambar pemilik: paling banyak 4):
node ${p} platform <laluan gambar> ${keys.join(' ')}
Setiap platform dapat fail sendiri (baris "PLATFORM <nama>" diikuti "HASIL: <laluan>"). Dalam setiap pakej, tulis laluan fail platform itu pada baris VISUAL (beberapa gambar: pisahkan dengan koma).
Gambar asal kekal di tengah tanpa dipotong, dengan latar kabur. Kalau alat beri RALAT, guna gambar asal pada VISUAL dan tulis sebabnya dalam NOTA.
Video tidak diubah saiz: guna fail video asal.`;
}
