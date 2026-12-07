import { DEFAULTS, companyText } from './settings.js';
import { writerBlock, checkWriting, variantBlock } from './writer.js';
import { formatBlock, formatList, structure, keyName } from './formats.js';
import { editorBlock, editorVariants, editorVariantBlock } from './editor.js';
import { marketerBlock, packageBlock } from './marketer.js';
import { recentBlock, abBlock, eventsBlock, adBlock } from './haq.js';
import { reportBlock } from './insights.js';
import { visualBlock, visualList, VISUALS } from './visuals.js';
const VISUALS_IMG = step => VISUALS[step.format]?.kind !== 'video';
import { toolsBlock, wantsTools, marketerToolsBlock } from './editortools.js';
import { visualBrief } from './brief.js';
import { checkVisuals, VISUAL_CHECKLIST } from './visualcheck.js';

// Senarai agent Ai Office. `id` mesti sama dengan id agent dalam OpenClaw
// (`openclaw agents list`).
export const AGENTS = [
  { id: 'ceo', name: 'CEO', role: 'Terima arahan pemilik dan agihkan kepada pasukan', model: 'claude-opus-5-5' },
  { id: 'writer', name: 'Writer', role: 'Copywriting: caption, iklan, skrip', model: 'claude-sonnet-5-5' },
  { id: 'editor', name: 'Editor', role: 'Edit poster dan video (ffmpeg; Remotion dan HyperFrames bila PC siap)', model: 'claude-sonnet-5-5' },
  { id: 'marketer', name: 'Marketer', role: 'Pakej post setiap platform media sosial (auto-post Facebook, Instagram, Threads selepas pemilik lulus), laporan prestasi mingguan dan draf iklan', model: 'claude-sonnet-5-5' },
  { id: 'blaster', name: 'Blaster', role: 'Balas mesej pelanggan melalui bot OpenClaw', model: 'claude-sonnet-5-5' },
];

export const WORKERS = AGENTS.filter(a => a.id !== 'ceo').map(a => a.id);

function companyBlock(settings) {
  const c = companyText(settings?.company);
  return c ? `Profil syarikat:\n"""\n${c}\n"""\n\n` : '';
}

// `settings` datang dari Tetapan CEO (settings.js). Bahagian format JSON di bawah tetap, tidak boleh diedit.
const clipC = (t, n) => (t.length > n ? t.slice(0, n) + '\n[... dipotong]' : t);
// Gambar yang pemilik hantar melalui WhatsApp dilampirkan pada arahan (whatsapp.js withImages).
// Draf pustaka dengan visual terpasang (library.js refsBlock) juga perlu saiz ikut platform.
const OWNER_IMAGES = /^(Gambar dari pemilik \(\d+\):|Visual terpasang pada draf ini:)/m;
const NAMES = { writer: 'Writer', editor: 'Editor', marketer: 'Marketer', blaster: 'Blaster' };

// Konteks bila arahan ialah susulan kepada tugasan terdahulu.
function contextBlock(ctx, { outputs = true } = {}) {
  if (!ctx?.history?.length) return '';
  let p = 'Arahan ini ialah SUSULAN kepada tugasan terdahulu:\n';
  for (const h of ctx.history) p += `- #${h.id}: "${clipC(h.instruction, 500)}"${h.summary ? `\n  Laporan: ${clipC(h.summary, 800)}` : ''}\n`;
  if (outputs) {
    const ent = Object.entries(ctx.latest || {});
    if (ent.length) p += '\nHasil terakhir setiap agent:\n' + ent.map(([a, o]) => `${keyName(a, NAMES)}:\n"""\n${clipC(o, 2000)}\n"""`).join('\n') + '\n';
  }
  return p + '\nGuna hasil terdahulu sebagai asas. Ubah hanya apa yang pemilik minta, dan guna agent yang perlu sahaja.\n\n';
}

export function ceoPrompt(instruction, settings = DEFAULTS, ctx = null) {
  const team = AGENTS.filter(a => a.id !== 'ceo').map(a => `- ${a.id}: ${a.role}`).join('\n');
  return `${settings.ceoPrompt || DEFAULTS.ceoPrompt}

${companyBlock(settings)}${contextBlock(ctx)}Pemilik beri arahan ini:

"""
${instruction}
"""

Pasukan kau:
${team}

Pecahkan arahan kepada langkah ikut urutan. Setiap langkah untuk SATU agent dari senarai di atas.
Hasil setiap langkah akan dihantar kepada langkah seterusnya.
Untuk setiap langkah writer, pilih "format" (jenis tulisan) dari senarai ini: ${formatList()}.
Kalau perlu beberapa jenis tulisan, buat satu langkah writer untuk setiap jenis.
Untuk setiap langkah editor, pilih "format" (jenis visual dan saiznya) dari senarai ini: ${visualList()}. Tinggalkan kosong kalau arahan tidak jelas.
Kalau pemilik mahu post untuk media sosial, letak langkah marketer PALING AKHIR (selepas writer dan editor): marketer sediakan pakej post untuk setiap platform.
Kalau pemilik mahu visual untuk tulisan, letak langkah writer dahulu, kemudian langkah editor: teks Writer dihantar kepada Editor secara automatik. Untuk kalendar kandungan dengan visual, guna writer jenis kalendar dan satu langkah editor sahaja (satu visual bagi setiap post).
Balas HANYA dengan JSON, tanpa teks lain, ikut bentuk ini:
{"reply":"jawapan ringkas kepada pemilik dalam Bahasa Malaysia","steps":[{"agent":"writer","format":"caption_fb","task":"arahan jelas untuk agent itu"}]}
Kalau arahan tidak perlukan pasukan, beri "steps": [].`;
}

export function workerPrompt(step, instruction, previous, settings, prior) {
  const style = step.agent === 'writer' ? writerBlock(settings?.writer || DEFAULTS.writer)
    : step.agent === 'editor' ? editorBlock(settings?.editor || DEFAULTS.editor)
    : step.agent === 'marketer' ? marketerBlock(settings?.marketer || DEFAULTS.marketer) : '';
  let p = `${style}${companyBlock(settings)}Arahan asal pemilik: "${instruction}"\n\nTugasan kau: ${step.task}`;
  if (step.agent === 'writer') {
    p += formatBlock(step.format, { today: step.today });
    if (step.examples?.length) p += `\n\nContoh tulisan pilihan pemilik (⭐ dalam Pustaka) untuk jenis ini. Ikut gaya dan nada, jangan salin ayatnya:\n${step.examples.map((x, i) => `Contoh ${i + 1}:\n"""\n${clipC(x, 1500)}\n"""`).join('\n')}`;
    const n = settings?.writer?.variasi || 1;
    if (n > 1 && !step.single && step.format !== 'kalendar') p += variantBlock(n);
  }
  if (step.agent === 'editor') {
    p += visualBlock(step.format) + (wantsTools(step) ? toolsBlock() : '');
    const e = settings?.editor || DEFAULTS.editor;
    if (editorVariants(step, e)) p += editorVariantBlock(e.variasi);
    if (VISUALS_IMG(step)) p += '\n\nDi hujung balasan, tulis satu baris "SEMAKAN:" yang jujur: saiz sepadan atau tidak, teks cukup besar, logo dan teks tetap ada atau tiada, nombor hubungi sama tepat dengan arahan. Kalau ada yang tidak dapat dibuat, tulis apa dan kenapa. Jangan tulis ok kalau tidak pasti.';
  }
  // Mod Marketer: laporan atau draf iklan menggantikan pakej post.
  const mode = String(instruction).match(/^\[MOD: (LAPORAN|IKLAN)\]/m)?.[1];
  if (step.agent === 'marketer' && mode) p += mode === 'LAPORAN' ? reportBlock() : adBlock();
  else if (step.agent === 'marketer') p += packageBlock((settings?.marketer || DEFAULTS.marketer).ab, step.now) + recentBlock(step.recent) + abBlock(step.abResults);
  // Acara akan datang (kempen bermusim) untuk Marketer dan kalendar Writer.
  if (step.events) p += eventsBlock(step.events);
  // Visual dari Editor, atau gambar pemilik dalam arahan (WhatsApp): Marketer ubah saiz ikut setiap platform aktif.
  if (step.agent === 'marketer' && !mode && (previous?.agent === 'editor' || OWNER_IMAGES.test(instruction))) p += marketerToolsBlock((settings?.marketer || DEFAULTS.marketer).platforms);
  if (prior) p += `\n\nIni susulan. Hasil kau sebelum ini dalam tugasan yang sama:\n"""\n${clipC(prior, 3000)}\n"""\nBaiki atau ubah hasil itu ikut tugasan di atas.`;
  if (previous) p += `\n\nHasil daripada agent sebelum ini (${previous.agent}):\n"""\n${previous.output}\n"""`;
  if (step.agent === 'editor') p += visualBrief(previous);
  // Teks siap post dari Writer: Marketer dan Blaster guna terus, tanpa tulis semula.
  // Kalau Editor di tengah (writer, editor, marketer), teks Writer dihantar melalui step.writer.
  const w = previous?.agent === 'writer' ? previous : step.writer;
  const ready = w?.agent === 'writer' && ['marketer', 'blaster'].includes(step.agent) && structure(w.output, w.format)?.ready;
  if (ready) p += `\n\nTeks siap guna dari Writer. Guna teks ini TEPAT seperti ditulis, jangan ubah atau tulis semula kecuali tugasan kau minta:\n"""\n${ready}\n"""`;
  p += '\n\nBalas dengan hasil kerja kau sahaja, dalam Bahasa Malaysia kecuali diminta lain.';
  p += '\nKalau kau hasilkan fail (gambar, video, audio, PDF), simpan dalam folder workspace kau dan tulis laluan penuh setiap fail dalam balasan, supaya pemilik boleh lihat dan muat turun dari Ai Office.';
  return p;
}

const clip = (t, n = 4000) => (t.length > n ? t.slice(0, n) + '\n[... dipotong]' : t);

// Semakan automatik hasil Writer ikut Tetapan Writer, untuk dibaca CEO semasa semakan.
function writerCheck(results, settings) {
  const w = settings?.writer || DEFAULTS.writer;
  const notes = [];
  results.forEach((r, i) => {
    if (r.agent !== 'writer') return;
    const { banned, missing } = checkWriting(r.output, w);
    if (banned.length) notes.push(`- Langkah ${i + 1}: ada perkataan LARANGAN: ${banned.join(', ')}. Minta Writer buang.`);
    if (missing.length) notes.push(`- Langkah ${i + 1}: tiada perkataan wajib: ${missing.join(', ')} (minta tambah hanya kalau sesuai dengan tugasan).`);
  });
  return notes.length ? `Semakan automatik gaya Writer:\n${notes.join('\n')}\n\n` : '';
}

// Semakan automatik visual Editor, dan senarai semak untuk CEO bila ada hasil Editor.
function visualCheck(results, settings) {
  if (!results.some(r => r.agent === 'editor')) return '';
  let notes = '';
  try { notes = checkVisuals(results, settings); } catch (e) { console.error('[semakan visual]', e.message); }
  return notes + VISUAL_CHECKLIST;
}

// Semakan CEO selepas semua langkah siap. Bahagian format JSON tetap, tidak boleh diedit.
export function reviewPrompt(instruction, results, settings = DEFAULTS, canRedo = true, rejected = [], ctx = null) {
  const work = results.map((r, i) => `Langkah ${i + 1} (${r.agent}): ${r.task}\nHasil:\n"""\n${clip(r.output)}\n"""`).join('\n\n');
  let p = `${settings.review?.prompt || DEFAULTS.review.prompt}

${companyBlock(settings)}${contextBlock(ctx, { outputs: false })}Arahan pemilik:
"""
${instruction}
"""

Hasil kerja pasukan:

${work}

${writerCheck(results, settings)}${visualCheck(results, settings)}${rejected.length ? 'Langkah yang DITOLAK oleh pemilik (tidak dijalankan):\n' + rejected.map(r => `- ${r.agent}: ${r.task}${r.note ? ' (sebab: ' + r.note + ')' : ''}`).join('\n') + '\n\n' : ''}`;
  p += canRedo
    ? `Balas HANYA dengan JSON, tanpa teks lain, ikut bentuk ini:
{"summary":"laporan ringkas kepada pemilik dalam Bahasa Malaysia","redo":[{"step":1,"feedback":"apa yang perlu dibaiki, dengan jelas"}]}
Kalau semua hasil sudah elok, beri "redo": []. Minta pembetulan hanya untuk kesilapan yang penting.`
    : `Ini semakan terakhir: tiada lagi pembetulan. Balas HANYA dengan JSON, tanpa teks lain, ikut bentuk ini:
{"summary":"laporan ringkas kepada pemilik dalam Bahasa Malaysia, termasuk apa-apa yang pemilik perlu semak sendiri"}`;
  return p;
}

export function redoPrompt(step, instruction, input, feedback, settings) {
  // Pembetulan: satu versi sahaja.
  let p = workerPrompt({ ...step, single: true }, instruction, input, settings);
  p += `\n\nCEO sudah semak hasil kau untuk tugasan ini dan minta pembetulan:\n"""\n${feedback}\n"""`;
  p += '\nBuat semula hasil kerja penuh dengan pembetulan itu. Kalau ada fail, simpan sebagai fail baharu dan tulis laluan penuhnya.';
  return p;
}

// Kata kunci untuk pelan sandaran bila jawapan CEO tidak boleh dibaca sebagai JSON.
export function fallbackPlan(instruction) {
  const t = instruction.toLowerCase();
  if (/kempen|campaign|launch/.test(t)) return ['writer', 'editor', 'marketer'];
  const r = [];
  if (/tulis|caption|copy|skrip|ayat|artikel/.test(t)) r.push('writer');
  if (/poster|video|edit|gambar|reka|design|banner/.test(t)) r.push('editor');
  if (/\bpost(ing)?\b|tiktok|facebook|instagram|iklan|jadual|upload|grup/.test(t)) r.push('marketer');
  if (/balas|pelanggan|customer|mesej|whatsapp|reply/.test(t)) r.push('blaster');
  return r.length ? r : ['writer'];
}
