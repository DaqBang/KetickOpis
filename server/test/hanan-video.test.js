import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  toSec, parseSize, parseArgs, num, pickEncoder, vcodec, trimArgs, compressArgs, audioArgs, subsArgs,
  convertArgs, slideshowArgs, normalizeArgs, uniquePath, probe,
} from '../tools/hanan-video.mjs';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'hanan-video.mjs');

// ---------- Fungsi tulen ----------

test('masa: saat, mm:ss dan hh:mm:ss', () => {
  assert.equal(toSec('12.5'), 12.5);
  assert.equal(toSec('1:05'), 65);
  assert.equal(toSec('01:02:03'), 3723);
  assert.throws(() => toSec('abc'), /Masa tidak sah/);
  assert.throws(() => toSec(''), /Masa tidak sah/);
});

test('saiz: genap, dan had', () => {
  assert.deepEqual(parseSize('1080x1920'), { w: 1080, h: 1920 });
  assert.deepEqual(parseSize('1081x1921'), { w: 1080, h: 1920 });
  assert.throws(() => parseSize('besar'), /Saiz tidak sah/);
  assert.throws(() => parseSize('99999x10'), /Saiz tidak sah/);
  assert.throws(() => parseSize('20x2000'), /antara 64 dan 4096/);
});

test('hujah baris arahan', () => {
  assert.deepEqual(parseArgs(['a.png', 'b.png', '--sec', '2', '--out', 'x.mp4']), { pos: ['a.png', 'b.png'], flags: { sec: '2', out: 'x.mp4' } });
  assert.throws(() => parseArgs(['a', '--sec']), /perlukan nilai/);
  assert.throws(() => parseArgs(['a', '--sec', '--out', 'x']), /perlukan nilai/);
  assert.equal(num(undefined, 'x', { def: 3 }), 3);
  assert.equal(num('2.5', 'x', { min: 1, max: 5 }), 2.5);
  assert.throws(() => num('9', 'sec', { min: 1, max: 5 }), /--sec mesti nombor/);
  assert.throws(() => num('abc', 'sec'), /--sec/);
});

test('pilih encoder: ikut keutamaan, boleh dipaksa, ralat bila tiada', () => {
  assert.equal(pickEncoder(new Set(['mpeg4', 'libx264'])), 'libx264');
  assert.equal(pickEncoder(new Set(['mpeg4', 'h264_mediacodec'])), 'h264_mediacodec');
  assert.equal(pickEncoder(new Set(['mpeg4'])), 'mpeg4');
  assert.equal(pickEncoder(new Set(['mpeg4', 'libx264']), 'mpeg4'), 'mpeg4');
  assert.throws(() => pickEncoder(new Set(['libx264']), 'libopenh264'), /tiada dalam ffmpeg/);
  assert.throws(() => pickEncoder(new Set(['aac'])), /Tiada encoder video/);
  assert.deepEqual(vcodec('libx264', { crf: 30 }).slice(0, 6), ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30']);
  assert.ok(vcodec('libx264', { kbps: 1000 }).includes('-maxrate'));
  assert.ok(vcodec('mpeg4').includes('-b:v'));
  assert.throws(() => vcodec('hevc'), /tidak disokong/);
});

test('potong: tamat boleh "+tempoh", dan mesti selepas mula', () => {
  const a = trimArgs({ inp: 'in.mp4', out: 'o.mp4', start: '2', end: '+3', enc: 'libx264' });
  assert.deepEqual(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 4), ['-ss', '2', '-to', '5']);
  assert.throws(() => trimArgs({ inp: 'i', out: 'o', start: '5', end: '3', enc: 'libx264' }), /selepas masa mula/);
});

test('mampat: sasar saiz fail memberi bitrate dari tempoh', () => {
  // 16 MB, 60 saat: (16*8*1024*0.93)/60 - 128 = 1903.6 kbps (dibundarkan ke bawah)
  const a = compressArgs({ inp: 'i', out: 'o', mb: 16, duration: 60, enc: 'libx264' });
  assert.equal(a[a.indexOf('-b:v') + 1], '1903k');
  assert.throws(() => compressArgs({ inp: 'i', out: 'o', mb: 16, duration: 0, enc: 'libx264' }), /Tempoh video tidak diketahui/);
  assert.ok(compressArgs({ inp: 'i', out: 'o', duration: 10, enc: 'libx264' }).includes('-crf'));
});

test('muzik: campur dengan audio asal bila ada, dan fade out di hujung', () => {
  const g = args => args[args.indexOf('-filter_complex') + 1];
  const withA = g(audioArgs({ video: 'v', music: 'm', out: 'o', duration: 10, hasAudio: true }));
  assert.match(withA, /amix=inputs=2/);
  assert.match(withA, /afade=t=out:st=8\.00:d=2\.00/);
  const noA = g(audioArgs({ video: 'v', music: 'm', out: 'o', duration: 10, hasAudio: false }));
  assert.doesNotMatch(noA, /amix/);
  const short = g(audioArgs({ video: 'v', music: 'm', out: 'o', duration: 1, hasAudio: false }));
  assert.match(short, /st=0\.00:d=1\.00/);
});

test('slideshow: xfade, jumlah tempoh, muzik, dan sandaran tanpa xfade', () => {
  const imgs = ['a.png', 'b.png', 'c.png'];
  const g = r => r.args[r.args.indexOf('-filter_complex') + 1];
  const x = slideshowArgs({ images: imgs, out: 'o.mp4', w: 1080, h: 1920, sec: 3, fade: 0.6, enc: 'libx264' });
  assert.equal(x.total, 9.6);
  assert.match(g(x), /xfade=transition=fade:duration=0\.6:offset=3\.000\[x1\]/);
  assert.match(g(x), /\[x1\]\[v2\]xfade=transition=fade:duration=0\.6:offset=6\.000\[x2\]/);
  assert.ok(x.args.includes('-an'));
  const m = slideshowArgs({ images: imgs, out: 'o.mp4', w: 1080, h: 1920, music: 'm.mp3', enc: 'libx264' });
  assert.match(g(m), /\[3:a\]volume=0\.5/);
  assert.ok(!m.args.includes('-an'));
  const c = slideshowArgs({ images: imgs, out: 'o.mp4', w: 1080, h: 1920, sec: 2, enc: 'libx264', xfade: false });
  assert.equal(c.total, 6);
  assert.match(g(c), /concat=n=3:v=1:a=0\[cat\]/);
  const one = slideshowArgs({ images: ['a.png'], out: 'o.mp4', w: 1080, h: 1920, sec: 4, enc: 'libx264' });
  assert.equal(one.total, 4);
  assert.doesNotMatch(g(one), /xfade|concat/);
});

test('normalkan klip: tambah audio senyap bila tiada audio', () => {
  assert.ok(normalizeArgs({ inp: 'i', out: 'o', w: 720, h: 1280, hasAudio: false, enc: 'libx264' }).includes('anullsrc=r=44100:cl=stereo'));
  assert.ok(!normalizeArgs({ inp: 'i', out: 'o', w: 720, h: 1280, hasAudio: true, enc: 'libx264' }).includes('anullsrc=r=44100:cl=stereo'));
});

test('tukar format: gif, audio, bingkai; mp4 diserahkan kepada pemanggil', () => {
  assert.ok(convertArgs({ inp: 'i', out: 'o.gif' }).includes('palettegen'.length ? '-filter_complex' : ''));
  assert.ok(convertArgs({ inp: 'i', out: 'o.mp3' }).includes('libmp3lame'));
  const f = convertArgs({ inp: 'i', out: 'o.jpg', at: 5, duration: 3 });
  assert.equal(f[f.indexOf('-ss') + 1], '0'); // melebihi tempoh: bingkai pertama
  assert.equal(convertArgs({ inp: 'i', out: 'o.mp4' }), null);
  assert.match(subsArgs({ video: 'v', out: 'o', enc: 'libx264', portrait: true }).join(' '), /MarginV=75/);
});

test('laluan hasil tidak menimpa fail sedia ada', () => {
  const have = new Set(['/a/x.mp4', '/a/x-2.mp4']);
  assert.equal(uniquePath('/a/y.mp4', p => have.has(p)), '/a/y.mp4');
  assert.equal(uniquePath('/a/x.mp4', p => have.has(p)), '/a/x-3.mp4');
});

// ---------- Hujung ke hujung dengan ffmpeg sebenar (dilangkau kalau tiada) ----------

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const e2e = { skip: hasFfmpeg ? false : 'ffmpeg tiada' };

function ffq(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
}
function tool(...args) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8' });
  const m = r.stdout.match(/^HASIL: (.+)$/m);
  return { ...r, out: m?.[1] };
}
function fixtures() {
  const d = mkdtempSync(join(tmpdir(), 'hanan-test-'));
  ffq(['-f', 'lavfi', '-i', 'testsrc=duration=4:size=320x240:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-c:a', 'aac', '-pix_fmt', 'yuv420p', join(d, 'a.mp4')]);
  ffq(['-f', 'lavfi', '-i', 'testsrc2=duration=2:size=640x360:rate=25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', join(d, 'silent.mp4')]);
  for (const [n, c, s] of [['r.png', 'red', '400x300'], ['g.png', 'green', '300x500'], ['b.jpg', 'blue', '640x360']]) ffq(['-f', 'lavfi', '-i', `color=c=${c}:s=${s}`, '-frames:v', '1', join(d, n)]);
  ffq(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', join(d, 'music.wav')]);
  writeFileSync(join(d, 's.srt'), '1\n00:00:00,500 --> 00:00:02,500\nHello Hanan\n');
  return d;
}

test('info dan potong', e2e, () => {
  const d = fixtures();
  try {
    const info = spawnSync(process.execPath, [TOOL, 'info', join(d, 'a.mp4')], { encoding: 'utf8' });
    assert.match(info.stdout, /Saiz: 320x240/);
    assert.match(info.stdout, /Audio: ada/);
    const t = tool('trim', join(d, 'a.mp4'), '1', '+2');
    assert.equal(t.status, 0, t.stderr);
    assert.equal(t.out, join(d, 'a-potong.mp4'));
    const p = probe(t.out);
    assert.ok(Math.abs(p.duration - 2) < 0.3, `tempoh ${p.duration}`);
    // Jalankan lagi: fail baharu, tidak menimpa.
    assert.equal(tool('trim', join(d, 'a.mp4'), '0', '1').out, join(d, 'a-potong-2.mp4'));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('mampat sasar saiz, dan hadkan sisi pendek', e2e, () => {
  const d = fixtures();
  try {
    const r = tool('compress', join(d, 'silent.mp4'), '--max', '240', '--out', join(d, 'kecil.mp4'));
    assert.equal(r.status, 0, r.stderr);
    const p = probe(r.out);
    assert.equal(p.height, 240);
    assert.equal(p.width, 426);
    const m = tool('compress', join(d, 'a.mp4'), '--mb', '0.5', '--out', join(d, 'sasar.mp4'));
    assert.equal(m.status, 0, m.stderr);
    assert.ok(statSync(m.out).size < 0.5 * 1048576);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('gabung klip berbeza saiz dan tanpa audio', e2e, () => {
  const d = fixtures();
  try {
    const r = tool('concat', join(d, 'a.mp4'), join(d, 'silent.mp4'), '--size', '480x848');
    assert.equal(r.status, 0, r.stderr);
    const p = probe(r.out);
    assert.equal(p.width, 480);
    assert.equal(p.height, 848);
    assert.ok(p.hasAudio);
    assert.ok(Math.abs(p.duration - 6) < 0.5, `tempoh ${p.duration}`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('muzik: pada video dengan audio dan tanpa audio, tempoh kekal', e2e, () => {
  const d = fixtures();
  try {
    for (const v of ['a.mp4', 'silent.mp4']) {
      const r = tool('audio', join(d, v), join(d, 'music.wav'), '--vol', '0.3');
      assert.equal(r.status, 0, r.stderr);
      const p = probe(r.out), src = probe(join(d, v));
      assert.ok(p.hasAudio, v);
      assert.ok(Math.abs(p.duration - src.duration) < 0.3, `${v} ${p.duration} vs ${src.duration}`);
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('sarikata dibakar, dan fail srt dengan laluan berspasi', e2e, () => {
  const d = fixtures();
  try {
    const r = tool('subs', join(d, 'a.mp4'), join(d, 's.srt'));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(probe(r.out).width, 320);
    assert.ok(probe(r.out).hasAudio);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('tukar ke gif, mp3, bingkai jpg dan mp4', e2e, () => {
  const d = fixtures();
  try {
    for (const [ext, check] of [['gif', p => p.hasVideo], ['mp3', p => !p.hasVideo && p.hasAudio], ['jpg', p => p.width === 320], ['mp4', p => p.hasVideo && p.hasAudio]]) {
      const r = tool('convert', join(d, 'a.mp4'), ext);
      assert.equal(r.status, 0, `${ext}: ${r.stderr}`);
      assert.ok(existsSync(r.out), ext);
      assert.ok(check(probe(r.out)), ext);
    }
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('slideshow: saiz, tempoh dan muzik', e2e, () => {
  const d = fixtures();
  try {
    const imgs = ['r.png', 'g.png', 'b.jpg'].map(f => join(d, f));
    const r = tool('slideshow', ...imgs, '--sec', '1', '--fade', '0.4', '--size', '360x640');
    assert.equal(r.status, 0, r.stderr);
    const p = probe(r.out);
    assert.equal(p.width, 360);
    assert.equal(p.height, 640);
    assert.ok(Math.abs(p.duration - 3.4) < 0.3, `tempoh ${p.duration}`);
    assert.ok(!p.hasAudio);
    const m = tool('slideshow', ...imgs, '--sec', '1', '--size', '360x640', '--music', join(d, 'music.wav'), '--out', join(d, 'muzik.mp4'));
    assert.equal(m.status, 0, m.stderr);
    assert.ok(probe(m.out).hasAudio);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('ralat jelas: fail tiada, bukan gambar, arahan salah', e2e, () => {
  const d = fixtures();
  try {
    let r = tool('trim', join(d, 'tiada.mp4'), '0', '1');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /RALAT: Fail tiada/);
    r = tool('slideshow', join(d, 'a.mp4'));
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Bukan gambar/);
    r = tool('slideshow', join(d, 'r.png'), '--sec', '99');
    assert.match(r.stderr, /--sec mesti nombor/);
    r = tool('lompat');
    assert.equal(r.status, 2);
    assert.match(r.stderr, /Arahan:/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
