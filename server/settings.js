// Tetapan CEO: profil syarikat dan prompt peranan CEO. Disimpan dalam SQLite dan boleh diedit dari PWA.
// Format jawapan JSON CEO TIDAK termasuk dalam prompt yang boleh diedit: server tambah sendiri,
// supaya pelan CEO tetap boleh dibaca walaupun prompt ditukar.

import { loadWriter, WRITER_DEFAULTS } from './writer.js';
import { loadEditor, EDITOR_DEFAULTS } from './editor.js';
import { loadMarketer, MARKETER_DEFAULTS } from './marketer.js';

export const COMPANY_FIELDS = [
  { key: 'nama', label: 'Nama syarikat', max: 200 },
  { key: 'perniagaan', label: 'Perniagaan', max: 1500 },
  { key: 'produk', label: 'Produk, pakej dan harga', max: 3000 },
  { key: 'kawasan', label: 'Kawasan servis', max: 500 },
  { key: 'hubungi', label: 'Cara hubungi', max: 500 },
  { key: 'sasaran', label: 'Pelanggan sasaran', max: 1000 },
  { key: 'gaya', label: 'Gaya bahasa', max: 1000 },
  { key: 'nota', label: 'Nota lain', max: 3000 },
];
export const PROMPT_MAX = 6000;

export const DEFAULT_CEO_PROMPT = `Kau CEO Ai Office untuk syarikat pemilik.
Tugas kau: faham arahan pemilik, pecahkan kepada langkah ikut urutan, dan pilih agent yang paling sesuai untuk setiap langkah.
Tulis arahan setiap agent dengan jelas dan lengkap: sebut produk, harga, pelanggan sasaran dan gaya bahasa ikut profil syarikat.
Jangan reka harga, tawaran atau maklumat syarikat yang tiada dalam profil syarikat. Kalau maklumat penting tiada, beritahu pemilik dalam "reply".
Guna seberapa sedikit langkah yang perlu. Kalau soalan boleh dijawab terus, jawab sendiri tanpa pasukan.`;

export const DEFAULT_REVIEW_PROMPT = `Kau CEO Ai Office. Pasukan kau sudah siapkan kerja untuk arahan pemilik.
Semak setiap hasil: adakah ia ikut arahan pemilik, betul dengan profil syarikat (nama, harga, kawasan, cara hubungi), dan sedia untuk diguna?
Jangan terima harga atau tawaran yang tiada dalam profil syarikat.
Tulis laporan ringkas kepada pemilik: apa yang siap, dan apa yang pemilik perlu semak sendiri.`;

export const DEFAULTS = {
  company: {
    nama: 'DB Smarthome & Security',
    perniagaan: 'Pemasangan dan jualan CCTV Tiandy',
    produk: '', kawasan: '', hubungi: '', sasaran: '', gaya: '', nota: '',
  },
  ceoPrompt: DEFAULT_CEO_PROMPT,
  review: { enabled: true, maxRounds: 1, prompt: DEFAULT_REVIEW_PROMPT },
  // Agent yang kerjanya keluar kepada orang lain: perlu kelulusan pemilik dulu.
  approval: { agents: ['marketer', 'blaster'] },
  // Cuba semula automatik bila agent gagal kerana ralat sementara (gateway, timeout, had penggunaan).
  recovery: { retries: 2 },
  // Tetapan Writer disimpan berasingan (writer.js), disertakan di sini supaya agents.js boleh guna.
  writer: WRITER_DEFAULTS,
  // Tetapan Editor disimpan berasingan (editor.js), disertakan di sini atas sebab yang sama.
  editor: EDITOR_DEFAULTS,
  // Tetapan Marketer (Haq) disimpan berasingan (marketer.js), atas sebab yang sama.
  marketer: MARKETER_DEFAULTS,
};
export const MAX_RETRIES = 3;
export const APPROVABLE = ['writer', 'editor', 'marketer', 'blaster'];
export const REVIEW_MAX_ROUNDS = 2;

export function loadSettings(store) {
  const saved = store.getSetting('ceo') || {};
  return {
    company: { ...DEFAULTS.company, ...(saved.company || {}) },
    ceoPrompt: typeof saved.ceoPrompt === 'string' && saved.ceoPrompt.trim() ? saved.ceoPrompt : DEFAULTS.ceoPrompt,
    review: {
      enabled: typeof saved.review?.enabled === 'boolean' ? saved.review.enabled : DEFAULTS.review.enabled,
      maxRounds: Number.isInteger(saved.review?.maxRounds) ? saved.review.maxRounds : DEFAULTS.review.maxRounds,
      prompt: typeof saved.review?.prompt === 'string' && saved.review.prompt.trim() ? saved.review.prompt : DEFAULTS.review.prompt,
    },
    approval: { agents: Array.isArray(saved.approval?.agents) ? saved.approval.agents.filter(a => APPROVABLE.includes(a)) : DEFAULTS.approval.agents },
    recovery: { retries: Number.isInteger(saved.recovery?.retries) ? saved.recovery.retries : DEFAULTS.recovery.retries },
    writer: loadWriter(store),
    editor: loadEditor(store),
    marketer: loadMarketer(store),
  };
}

export function saveSettings(store, input) {
  if (!input || typeof input !== 'object') throw new Error('Tetapan tidak sah');
  const company = {};
  for (const f of COMPANY_FIELDS) {
    const v = input.company?.[f.key] ?? '';
    if (typeof v !== 'string') throw new Error(`${f.label}: mesti teks`);
    if (v.length > f.max) throw new Error(`${f.label}: terlalu panjang (had ${f.max} aksara)`);
    company[f.key] = v.trim();
  }
  const ceoPrompt = typeof input.ceoPrompt === 'string' ? input.ceoPrompt.trim() : '';
  if (!ceoPrompt) throw new Error('Prompt CEO kosong. Tekan "Guna prompt asal" untuk isi semula.');
  if (ceoPrompt.length > PROMPT_MAX) throw new Error(`Prompt CEO terlalu panjang (had ${PROMPT_MAX} aksara)`);
  // Tetapan semakan boleh ditinggalkan (klien lama): kekalkan nilai sedia ada.
  const cur = loadSettings(store).review, r = input.review ?? {};
  const review = {
    enabled: r.enabled === undefined ? cur.enabled : r.enabled === true,
    maxRounds: r.maxRounds === undefined ? cur.maxRounds : Number(r.maxRounds),
    prompt: r.prompt === undefined ? cur.prompt : (typeof r.prompt === 'string' ? r.prompt.trim() : ''),
  };
  if (!Number.isInteger(review.maxRounds) || review.maxRounds < 0 || review.maxRounds > REVIEW_MAX_ROUNDS) throw new Error(`Bilangan pembetulan mesti 0 hingga ${REVIEW_MAX_ROUNDS}`);
  if (!review.prompt) throw new Error('Prompt semakan kosong. Tekan "Guna prompt asal" untuk isi semula.');
  if (review.prompt.length > PROMPT_MAX) throw new Error(`Prompt semakan terlalu panjang (had ${PROMPT_MAX} aksara)`);
  const agents = input.approval?.agents;
  if (agents !== undefined && (!Array.isArray(agents) || agents.some(a => !APPROVABLE.includes(a)))) throw new Error('Senarai agent kelulusan tidak sah');
  const approval = { agents: agents === undefined ? loadSettings(store).approval.agents : [...new Set(agents)] };
  const retries = input.recovery?.retries === undefined ? loadSettings(store).recovery.retries : Number(input.recovery.retries);
  if (!Number.isInteger(retries) || retries < 0 || retries > MAX_RETRIES) throw new Error(`Cubaan semula mesti 0 hingga ${MAX_RETRIES}`);
  store.setSetting('ceo', { company, ceoPrompt, review, approval, recovery: { retries } });
  return loadSettings(store);
}

// Profil syarikat dalam bentuk teks untuk prompt. Ruangan kosong tidak ditulis.
export function companyText(company = {}) {
  return COMPANY_FIELDS
    .filter(f => company[f.key])
    .map(f => `${f.label}: ${company[f.key]}`)
    .join('\n');
}
