// Tetapan CEO: profil syarikat dan prompt peranan CEO. Disimpan dalam SQLite dan boleh diedit dari PWA.
// Format jawapan JSON CEO TIDAK termasuk dalam prompt yang boleh diedit: server tambah sendiri,
// supaya pelan CEO tetap boleh dibaca walaupun prompt ditukar.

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

export const DEFAULTS = {
  company: {
    nama: 'DB Smarthome & Security',
    perniagaan: 'Pemasangan dan jualan CCTV Tiandy',
    produk: '', kawasan: '', hubungi: '', sasaran: '', gaya: '', nota: '',
  },
  ceoPrompt: DEFAULT_CEO_PROMPT,
};

export function loadSettings(store) {
  const saved = store.getSetting('ceo') || {};
  return {
    company: { ...DEFAULTS.company, ...(saved.company || {}) },
    ceoPrompt: typeof saved.ceoPrompt === 'string' && saved.ceoPrompt.trim() ? saved.ceoPrompt : DEFAULTS.ceoPrompt,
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
  store.setSetting('ceo', { company, ceoPrompt });
  return loadSettings(store);
}

// Profil syarikat dalam bentuk teks untuk prompt. Ruangan kosong tidak ditulis.
export function companyText(company = {}) {
  return COMPANY_FIELDS
    .filter(f => company[f.key])
    .map(f => `${f.label}: ${company[f.key]}`)
    .join('\n');
}
