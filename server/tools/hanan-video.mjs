#!/usr/bin/env node
// Alat video Hanan (Editor): bungkus ffmpeg supaya kerja biasa jadi satu arahan dan tidak bergantung pada
// pilihan encoder atau penapis yang berbeza antara peranti. Fail ini berdiri sendiri (tiada import dari server),
// dan server menyalinnya ke workspace Editor semasa dihidupkan (server/editortools.js).
//
//   node hanan-video.mjs info <fail>
//   node hanan-video.mjs trim <fail> <mula> <tamat|+tempoh> [--out f]
//   node hanan-video.mjs compress <fail> [--mb 16] [--max 720] [--out f]
//   node hanan-video.mjs concat <fail1> <fail2> ... [--size 1080x1920] [--out f]
//   node hanan-video.mjs audio <video> <muzik> [--vol 0.25] [--out f]
//   node hanan-video.mjs subs <video> <fail.srt> [--out f]
//   node hanan-video.mjs convert <fail> <mp4|gif|mp3|m4a|wav|jpg|png> [--at 1] [--out f]
//   node hanan-video.mjs platform <gambar> <fb|ig|ig_potret|wa_status|tiktok|WxH> ... [--fit blur|pad|cover] [--bg white] [--out-dir d]
//   node hanan-video.mjs slideshow <gambar1> <gambar2> ... [--sec 3] [--fade 0.6] [--size 1080x1920] [--fps 30] [--music f] [--vol 0.5] [--out f]
//
// Fail hasil sentiasa baharu (tidak menimpa fail sedia ada). Baris akhir output: "HASIL: <laluan penuh>".

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FFPROBE = process.env.FFPROBE || 'ffprobe';
export const AUDIO = ['-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-ac', '2'];
const IMAGES = ['.png', '.jpg', '.jpeg', '.webp'];

// ---------- Fungsi tulen (diuji tanpa ffmpeg) ----------

export function toSec(t) {
  const s = String(t ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (!m) throw new Error(`Masa tidak sah: "${t}". Guna saat (12.5), mm:ss atau hh:mm:ss.`);
  return Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

export function parseSize(v) {
  const m = String(v ?? '').match(/^(\d{2,4})x(\d{2,4})$/i);
  if (!m) throw new Error(`Saiz tidak sah: "${v}". Guna bentuk 1080x1920.`);
  const w = Number(m[1]), h = Number(m[2]);
  if (w < 64 || h < 64 || w > 4096 || h > 4096) throw new Error('Saiz mesti antara 64 dan 4096 piksel.');
  return { w: w - (w % 2), h: h - (h % 2) };
}

export function parseArgs(argv) {
  const pos = [], flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} perlukan nilai`);
      flags[a.slice(2)] = v; i++;
    } else pos.push(a);
  }
  return { pos, flags };
}

export function num(v, name, { min = -Infinity, max = Infinity, def } = {}) {
  if (v === undefined) return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`--${name} mesti nombor antara ${min} dan ${max}`);
  return n;
}

export function pickEncoder(available, forced) {
  if (forced) {
    if (!available.has(forced)) throw new Error(`Encoder ${forced} tiada dalam ffmpeg ini`);
    return forced;
  }
  for (const n of ['libx264', 'libopenh264', 'h264_mediacodec', 'mpeg4']) if (available.has(n)) return n;
  throw new Error('Tiada encoder video H.264 atau MPEG-4 dalam ffmpeg ini');
}

export function vcodec(name, { crf = 23, kbps } = {}) {
  if (name === 'libx264') {
    const rate = kbps ? ['-b:v', `${kbps}k`, '-maxrate', `${Math.round(kbps * 1.3)}k`, '-bufsize', `${kbps * 2}k`] : ['-crf', String(crf)];
    return ['-c:v', 'libx264', '-preset', 'veryfast', ...rate, '-pix_fmt', 'yuv420p'];
  }
  if (['libopenh264', 'h264_mediacodec', 'mpeg4'].includes(name)) return ['-c:v', name, '-b:v', `${kbps || 3500}k`, '-pix_fmt', 'yuv420p'];
  throw new Error(`Encoder ${name} tidak disokong alat ini`);
}

const FAST = ['-movflags', '+faststart'];
// Muat gambar atau video dalam W x H tanpa meregang, ruang kosong diisi hitam.
const fitPad = (w, h, fps) => `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p`;

export function trimArgs({ inp, out, start, end, enc }) {
  const a = toSec(start);
  const b = String(end).startsWith('+') ? a + toSec(String(end).slice(1)) : toSec(end);
  if (b <= a) throw new Error('Masa tamat mesti selepas masa mula');
  return ['-y', '-i', inp, '-ss', String(a), '-to', String(b), ...vcodec(enc), ...AUDIO, ...FAST, out];
}

export function compressArgs({ inp, out, mb, max = 720, duration, enc }) {
  let codec;
  if (mb) {
    if (!duration) throw new Error('Tempoh video tidak diketahui, tak boleh sasar saiz fail');
    const kbps = Math.max(200, Math.floor((mb * 8 * 1024 * 0.93) / duration - 128));
    codec = vcodec(enc, { kbps });
  } else codec = vcodec(enc, { crf: 28 });
  // Hadkan sisi pendek kepada `max` piksel (tidak membesarkan), dan pastikan saiz genap.
  const vf = `scale='if(lt(iw,ih),min(${max},iw),-2)':'if(lt(iw,ih),-2,min(${max},ih))',scale=trunc(iw/2)*2:trunc(ih/2)*2`;
  return ['-y', '-i', inp, '-vf', vf, ...codec, '-c:a', 'aac', '-b:a', '96k', '-ac', '2', ...FAST, out];
}

export function audioArgs({ video, music, out, vol = 0.25, duration, hasAudio }) {
  const fadeAt = Math.max(0, duration - 2).toFixed(2);
  const bg = `[1:a]volume=${vol},afade=t=out:st=${fadeAt}:d=${Math.min(2, duration).toFixed(2)}`;
  // amix kecilkan setiap input separuh, jadi volume=2 mengembalikan paras suara asal.
  const graph = hasAudio ? `${bg}[m];[0:a][m]amix=inputs=2:duration=first:dropout_transition=0,volume=2[a]` : `${bg}[a]`;
  return ['-y', '-i', video, '-stream_loop', '-1', '-i', music, '-filter_complex', graph,
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', ...AUDIO, '-t', duration.toFixed(2), ...FAST, out];
}

// Subtitle dibakar dengan penapis `subtitles`. Fail dijalankan dari folder sementara (cwd) supaya laluan tak perlu di-escape.
export function subsArgs({ video, out, enc, portrait }) {
  const style = `FontSize=14,Outline=1.5,Alignment=2,MarginV=${portrait ? 75 : 20}`;
  return ['-y', '-i', video, '-vf', `subtitles=subs.srt:force_style='${style}'`, ...vcodec(enc), '-c:a', 'copy', ...FAST, out];
}

export function convertArgs({ inp, out, at = 1, duration }) {
  const ext = extname(out).toLowerCase();
  if (ext === '.gif') return ['-y', '-i', inp, '-filter_complex', '[0:v]fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', '-loop', '0', out];
  if (ext === '.mp3') return ['-y', '-i', inp, '-vn', '-c:a', 'libmp3lame', '-q:a', '2', out];
  if (ext === '.m4a') return ['-y', '-i', inp, '-vn', '-c:a', 'aac', '-b:a', '160k', out];
  if (ext === '.wav') return ['-y', '-i', inp, '-vn', out];
  if (ext === '.jpg' || ext === '.png') return ['-y', '-ss', String(duration && at >= duration ? 0 : at), '-i', inp, '-frames:v', '1', ...(ext === '.jpg' ? ['-q:v', '2'] : []), out];
  return null; // mp4/mov: dikendalikan oleh pemanggil (perlu encoder)
}

export function slideshowArgs({ images, out, w, h, sec = 3, fade = 0.6, fps = 30, music, vol = 0.5, enc, xfade = true }) {
  const n = images.length;
  const useFade = xfade && n > 1 && fade > 0;
  const f = useFade ? fade : 0;
  const clip = sec + f;
  const total = n * sec + f;
  const args = ['-y'];
  for (const img of images) args.push('-loop', '1', '-framerate', String(fps), '-t', clip.toFixed(3), '-i', img);
  if (music) args.push('-stream_loop', '-1', '-i', music);
  const parts = images.map((_, i) =>
    `[${i}:v]split[bg${i}][fg${i}];[bg${i}]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20:2[b${i}];` +
    `[fg${i}]scale=${w}:${h}:force_original_aspect_ratio=decrease[f${i}];[b${i}][f${i}]overlay=(W-w)/2:(H-h)/2,setsar=1,fps=${fps},format=yuv420p[v${i}]`);
  let last = 'v0';
  if (n > 1 && useFade) {
    for (let i = 1; i < n; i++) {
      parts.push(`[${last}][v${i}]xfade=transition=fade:duration=${f}:offset=${(i * sec).toFixed(3)}[x${i}]`);
      last = `x${i}`;
    }
  } else if (n > 1) {
    parts.push(`${images.map((_, i) => `[v${i}]`).join('')}concat=n=${n}:v=1:a=0[cat]`);
    last = 'cat';
  }
  if (music) parts.push(`[${n}:a]volume=${vol},afade=t=in:st=0:d=1,afade=t=out:st=${Math.max(0, total - 2).toFixed(2)}:d=${Math.min(2, total).toFixed(2)}[a]`);
  args.push('-filter_complex', parts.join(';'), '-map', `[${last}]`);
  if (music) args.push('-map', '[a]', ...AUDIO); else args.push('-an');
  args.push(...vcodec(enc), '-r', String(fps), '-t', total.toFixed(3), ...FAST, out);
  return { args, total };
}

// Normalkan satu klip (saiz, fps, audio stereo 44.1k; senyap kalau tiada audio) supaya boleh disambung tanpa encode semula.
export function normalizeArgs({ inp, out, w, h, fps = 30, hasAudio, enc }) {
  const vf = fitPad(w, h, fps);
  if (hasAudio) return ['-y', '-i', inp, '-vf', vf, ...vcodec(enc), ...AUDIO, out];
  return ['-y', '-i', inp, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo', '-shortest', '-map', '0:v', '-map', '1:a', '-vf', vf, ...vcodec(enc), ...AUDIO, out];
}

// Laluan fail hasil yang belum wujud: nama, nama-2, nama-3, ...
// Saiz gambar setiap platform. Mesti sama dengan server/visuals.js (diuji).
export const PLATFORM_SIZES = {
  fb: [1200, 630], ig: [1080, 1080], ig_potret: [1080, 1350], wa_status: [1080, 1920], tiktok: [1080, 1920],
};
export const FITS = ['blur', 'pad', 'cover'];

export function platformTarget(t) {
  const k = String(t ?? '').toLowerCase();
  if (PLATFORM_SIZES[k]) return { key: k, w: PLATFORM_SIZES[k][0], h: PLATFORM_SIZES[k][1] };
  if (/^\d+x\d+$/i.test(k)) { const { w, h } = parseSize(k); return { key: `${w}x${h}`, w, h }; }
  throw new Error(`Platform tidak dikenali: "${t}". Guna ${Object.keys(PLATFORM_SIZES).join(', ')} atau WxH.`);
}

// Satu gambar ke saiz platform. blur: gambar penuh di tengah atas latar kabur (tiada teks terpotong).
// pad: gambar penuh dengan jalur warna `bg`. cover: penuhkan bingkai, tepi dipotong.
export function platformArgs({ inp, out, w, h, fit = 'blur', bg = 'white' }) {
  if (!FITS.includes(fit)) throw new Error(`--fit mesti ${FITS.join(', ')}`);
  if (!/^(#[0-9a-f]{6}|[a-z]{3,20})$/i.test(bg)) throw new Error('--bg mesti nama warna atau #rrggbb');
  const head = ['-y', '-i', inp];
  const tail = ['-frames:v', '1', '-update', '1', out];
  if (fit === 'cover') return [...head, '-vf', `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1`, ...tail];
  if (fit === 'pad') return [...head, '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=${bg},setsar=1`, ...tail];
  return [...head, '-filter_complex',
    `[0:v]split=2[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20:2[bg];[b]scale=${w}:${h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`,
    ...tail];
}

export function uniquePath(path, exists = existsSync) {
  if (!exists(path)) return path;
  const ext = extname(path), stem = path.slice(0, path.length - ext.length);
  for (let i = 2; i < 1000; i++) if (!exists(`${stem}-${i}${ext}`)) return `${stem}-${i}${ext}`;
  throw new Error('Terlalu banyak fail dengan nama sama');
}

// ---------- Pelaksanaan (memanggil ffmpeg) ----------

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts });
  if (r.error) throw new Error(r.error.code === 'ENOENT' ? `${cmd} tidak dijumpai. Pasang ffmpeg dahulu.` : r.error.message);
  if (r.status !== 0) throw new Error(`${cmd} gagal:\n${(r.stderr || '').trim().split('\n').slice(-6).join('\n')}`);
  return r.stdout;
}
const ff = (args, opts) => sh(FFMPEG, ['-hide_banner', '-loglevel', 'error', ...args], opts);

let capsCache = null;
function caps() {
  if (capsCache) return capsCache;
  const list = (flag, col) => new Set(sh(FFMPEG, ['-hide_banner', flag]).split('\n').map(l => l.trim().split(/\s+/)[col]).filter(Boolean));
  capsCache = { encoders: list('-encoders', 1), filters: list('-filters', 1) };
  return capsCache;
}
const encoder = () => {
  const name = pickEncoder(caps().encoders, process.env.HANAN_VCODEC);
  if (name === 'mpeg4') console.error('AMARAN: ffmpeg ini tiada H.264. Guna mpeg4 (keserasian lebih rendah di media sosial).');
  return name;
};

export function probe(file) {
  if (!existsSync(file)) throw new Error(`Fail tiada: ${file}`);
  const j = JSON.parse(sh(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
  const v = j.streams.find(s => s.codec_type === 'video'), a = j.streams.find(s => s.codec_type === 'audio');
  const rate = v?.avg_frame_rate?.split('/').map(Number);
  const duration = Number(j.format?.duration) || Number(v?.duration) || 0;
  return {
    duration, width: v?.width || 0, height: v?.height || 0, hasVideo: !!v, hasAudio: !!a,
    fps: rate && rate[1] ? Math.round((rate[0] / rate[1]) * 100) / 100 : 0, bytes: Number(j.format?.size) || statSync(file).size,
  };
}

const abs = p => resolve(p);
function outFor(flags, firstInput, tag, ext = '.mp4') {
  if (flags.out) return uniquePath(abs(flags.out));
  const d = firstInput ? dirname(abs(firstInput)) : process.cwd();
  const stem = firstInput ? basename(firstInput, extname(firstInput)) : 'hasil';
  return uniquePath(join(d, `${stem}-${tag}${ext}`));
}
const mbOf = p => (statSync(p).size / 1048576).toFixed(1);

function report(out) {
  const pr = (() => { try { return probe(out); } catch { return null; } })();
  const bits = [`${mbOf(out)} MB`];
  if (pr?.hasVideo) bits.push(`${pr.width}x${pr.height}`);
  if (pr?.duration) bits.push(`${pr.duration.toFixed(1)} saat`);
  console.log(`HASIL: ${out}`);
  console.log(bits.join(' | '));
}

const COMMANDS = {
  info([file]) {
    if (!file) throw new Error('Guna: info <fail>');
    const p = probe(abs(file));
    console.log(`Fail: ${abs(file)}`);
    console.log(`Tempoh: ${p.duration.toFixed(1)} saat | Saiz: ${p.width}x${p.height} | FPS: ${p.fps || '-'} | Audio: ${p.hasAudio ? 'ada' : 'tiada'} | Fail: ${(p.bytes / 1048576).toFixed(1)} MB`);
  },
  trim([file, start, end], flags) {
    if (!file || start === undefined || end === undefined) throw new Error('Guna: trim <fail> <mula> <tamat|+tempoh>');
    probe(abs(file));
    const out = outFor(flags, file, 'potong');
    ff(trimArgs({ inp: abs(file), out, start, end, enc: encoder() }));
    report(out);
  },
  compress([file], flags) {
    if (!file) throw new Error('Guna: compress <fail> [--mb 16] [--max 720]');
    const p = probe(abs(file));
    const out = outFor(flags, file, 'mampat');
    ff(compressArgs({ inp: abs(file), out, mb: num(flags.mb, 'mb', { min: 0.5, max: 2000 }), max: num(flags.max, 'max', { min: 144, max: 2160, def: 720 }), duration: p.duration, enc: encoder() }));
    report(out);
  },
  concat(files, flags) {
    if (files.length < 2) throw new Error('Guna: concat <fail1> <fail2> ... (sekurang-kurangnya dua)');
    const probes = files.map(f => probe(abs(f)));
    if (probes.some(p => !p.hasVideo)) throw new Error('Semua fail mesti video');
    const { w, h } = flags.size ? parseSize(flags.size) : { w: probes[0].width - (probes[0].width % 2), h: probes[0].height - (probes[0].height % 2) };
    const out = outFor({ out: flags.out }, files[0], 'gabung');
    const enc = encoder();
    const tmp = mkdtempSync(join(tmpdir(), 'hanan-'));
    try {
      const list = files.map((f, i) => {
        const part = join(tmp, `p${i}.mp4`);
        ff(normalizeArgs({ inp: abs(f), out: part, w, h, hasAudio: probes[i].hasAudio, enc }));
        return `file '${part.replace(/'/g, `'\\''`)}'`;
      });
      writeFileSync(join(tmp, 'list.txt'), list.join('\n') + '\n');
      ff(['-y', '-f', 'concat', '-safe', '0', '-i', join(tmp, 'list.txt'), '-c', 'copy', ...FAST, out]);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
    report(out);
  },
  audio([video, music], flags) {
    if (!video || !music) throw new Error('Guna: audio <video> <muzik> [--vol 0.25]');
    const p = probe(abs(video));
    if (!p.hasVideo) throw new Error('Fail pertama mesti video');
    if (!probe(abs(music)).hasAudio) throw new Error('Fail muzik tiada audio');
    const out = outFor(flags, video, 'muzik');
    ff(audioArgs({ video: abs(video), music: abs(music), out, vol: num(flags.vol, 'vol', { min: 0.02, max: 1.5, def: 0.25 }), duration: p.duration, hasAudio: p.hasAudio }));
    report(out);
  },
  subs([video, srt], flags) {
    if (!video || !srt) throw new Error('Guna: subs <video> <fail.srt>');
    if (!caps().filters.has('subtitles')) throw new Error('ffmpeg ini tiada penapis "subtitles" (perlu libass). Letak teks dengan penapis drawtext atau ImageMagick pada bingkai sebaliknya.');
    const p = probe(abs(video));
    if (!existsSync(abs(srt))) throw new Error(`Fail tiada: ${srt}`);
    const out = outFor(flags, video, 'sarikata');
    const tmp = mkdtempSync(join(tmpdir(), 'hanan-'));
    try {
      copyFileSync(abs(srt), join(tmp, 'subs.srt'));
      ff(subsArgs({ video: abs(video), out, enc: encoder(), portrait: p.height > p.width }), { cwd: tmp });
    } finally { rmSync(tmp, { recursive: true, force: true }); }
    report(out);
  },
  convert([file, ext], flags) {
    if (!file || !ext) throw new Error('Guna: convert <fail> <mp4|gif|mp3|m4a|wav|jpg|png>');
    const e = '.' + String(ext).replace(/^\./, '').toLowerCase();
    if (!['.mp4', '.mov', '.gif', '.mp3', '.m4a', '.wav', '.jpg', '.png'].includes(e)) throw new Error(`Format ${e} tidak disokong`);
    const p = probe(abs(file));
    const out = outFor(flags, file, 'tukar', e);
    if (e === '.mp3' && !caps().encoders.has('libmp3lame')) throw new Error('ffmpeg ini tiada pengekod MP3. Guna m4a.');
    const a = convertArgs({ inp: abs(file), out, at: num(flags.at, 'at', { min: 0, def: 1 }), duration: p.duration });
    ff(a || ['-y', '-i', abs(file), ...vcodec(encoder()), ...AUDIO, ...FAST, out]);
    report(out);
  },
  platform([file, ...targets], flags) {
    if (!file || !targets.length) throw new Error('Guna: platform <gambar> <fb|ig|ig_potret|wa_status|tiktok|WxH> ... [--fit blur|pad|cover]');
    if (!IMAGES.includes(extname(file).toLowerCase())) throw new Error(`Bukan gambar yang disokong (png, jpg, webp): ${file}`);
    if (!existsSync(abs(file))) throw new Error(`Fail tiada: ${file}`);
    if (flags.out) throw new Error('Guna --out-dir untuk arahan platform (satu fail bagi setiap platform)');
    const list = [...new Map(targets.map(t => { const x = platformTarget(t); return [x.key, x]; })).values()];
    const dir = flags['out-dir'] ? abs(flags['out-dir']) : dirname(abs(file));
    if (!existsSync(dir)) throw new Error(`Folder tiada: ${dir}`);
    const stem = basename(file, extname(file));
    for (const t of list) {
      const out = uniquePath(join(dir, `${stem}-${t.key}.png`));
      ff(platformArgs({ inp: abs(file), out, w: t.w, h: t.h, fit: flags.fit || 'blur', bg: flags.bg || 'white' }));
      console.log(`PLATFORM ${t.key}: ${t.w}x${t.h}`);
      report(out);
    }
  },
  slideshow(images, flags) {
    if (!images.length) throw new Error('Guna: slideshow <gambar1> <gambar2> ... [--sec 3] [--music fail]');
    if (images.length > 30) throw new Error('Paling banyak 30 gambar');
    for (const f of images) {
      if (!IMAGES.includes(extname(f).toLowerCase())) throw new Error(`Bukan gambar yang disokong (png, jpg, webp): ${f}`);
      if (!existsSync(abs(f))) throw new Error(`Fail tiada: ${f}`);
    }
    const { w, h } = parseSize(flags.size || '1080x1920');
    if (flags.music && !probe(abs(flags.music)).hasAudio) throw new Error('Fail muzik tiada audio');
    const out = outFor(flags, images[0], 'slideshow');
    const { args } = slideshowArgs({
      images: images.map(abs), out, w, h,
      sec: num(flags.sec, 'sec', { min: 0.5, max: 30, def: 3 }), fade: num(flags.fade, 'fade', { min: 0, max: 3, def: 0.6 }), fps: num(flags.fps, 'fps', { min: 10, max: 60, def: 30 }),
      music: flags.music && abs(flags.music), vol: num(flags.vol, 'vol', { min: 0.02, max: 1.5, def: 0.5 }),
      enc: encoder(), xfade: caps().filters.has('xfade'),
    });
    ff(args);
    report(out);
  },
};

export function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || !COMMANDS[cmd]) {
    console.error(`Arahan: ${Object.keys(COMMANDS).join(', ')}\nContoh: node hanan-video.mjs slideshow a.png b.png c.png --sec 3 --music lagu.mp3`);
    return 2;
  }
  try {
    const { pos, flags } = parseArgs(rest);
    COMMANDS[cmd](pos, flags);
    return 0;
  } catch (e) {
    console.error('RALAT: ' + e.message);
    return 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
