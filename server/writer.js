// Tetapan Writer: prompt peranan, bahasa, nada, perkataan wajib/larangan, CTA dan hashtag tetap.
// Disimpan dalam SQLite (kunci 'writer') dan boleh diedit dari PWA. Hanya agent writer menerima blok ini.

export const WRITER_PROMPT_MAX = 6000;

export const DEFAULT_WRITER_PROMPT = `Kau Writer (copywriter) Ai Office untuk syarikat pemilik.
Tulis ayat yang jelas, padat dan mudah faham oleh pelanggan biasa.
Mulakan dengan ayat pembuka yang menarik perhatian, terangkan manfaat kepada pelanggan (bukan spesifikasi sahaja), dan tamatkan dengan ajakan bertindak.
Guna hanya produk, harga dan tawaran yang ada dalam profil syarikat atau arahan. Jangan reka harga, diskaun atau janji.
Kalau maklumat penting tiada, tulis [ISI: ...] di tempat itu supaya pemilik boleh lengkapkan.`;

export const LANGS = {
  santai: 'Bahasa Malaysia santai dan mesra',
  formal: 'Bahasa Malaysia formal',
  rojak: 'Bahasa Malaysia bercampur sedikit perkataan Inggeris (gaya media sosial Malaysia)',
  bi: 'English',
};
export const EMOJIS = {
  tiada: 'Jangan guna emoji.',
  sikit: 'Guna emoji sedikit sahaja (1 hingga 3), bila sesuai.',
  banyak: 'Boleh guna emoji dengan lebih banyak untuk media sosial.',
};

export const WRITER_FIELDS = [
  { key: 'nada', label: 'Nada', max: 500 },
  { key: 'wajib', label: 'Perkataan wajib', max: 1000 },
  { key: 'larangan', label: 'Perkataan larangan', max: 1000 },
  { key: 'cta', label: 'Ajakan bertindak (CTA)', max: 300 },
  { key: 'hashtag', label: 'Hashtag tetap', max: 300 },
];

export const WRITER_DEFAULTS = {
  prompt: DEFAULT_WRITER_PROMPT,
  bahasa: 'santai',
  emoji: 'sikit',
  nada: 'Mesra, yakin dan jujur. Jangan hard-sell melampau.',
  wajib: '',
  larangan: '',
  cta: '',
  hashtag: '',
  // Bilangan versi setiap tugasan Writer. 1 = satu versi sahaja. 2 atau 3: pemilik pilih satu sebelum agent lain sambung.
  variasi: 1,
};
export const MAX_VARIASI = 3;

const str = v => (typeof v === 'string' ? v : '');

export function loadWriter(store) {
  const s = store.getSetting('writer') || {};
  const w = { ...WRITER_DEFAULTS };
  if (str(s.prompt).trim()) w.prompt = s.prompt;
  if (LANGS[s.bahasa]) w.bahasa = s.bahasa;
  if (EMOJIS[s.emoji]) w.emoji = s.emoji;
  if (Number.isInteger(s.variasi) && s.variasi >= 1 && s.variasi <= MAX_VARIASI) w.variasi = s.variasi;
  for (const f of WRITER_FIELDS) if (typeof s[f.key] === 'string') w[f.key] = s[f.key];
  return w;
}

export function saveWriter(store, input) {
  if (!input || typeof input !== 'object') throw new Error('Tetapan Writer tidak sah');
  const prompt = str(input.prompt).trim();
  if (!prompt) throw new Error('Prompt Writer kosong. Tekan "Guna prompt asal" untuk isi semula.');
  if (prompt.length > WRITER_PROMPT_MAX) throw new Error(`Prompt Writer terlalu panjang (had ${WRITER_PROMPT_MAX} aksara)`);
  if (!LANGS[input.bahasa]) throw new Error('Pilihan bahasa tidak sah');
  if (!EMOJIS[input.emoji]) throw new Error('Pilihan emoji tidak sah');
  // Klien lama tidak hantar variasi: kekalkan nilai sedia ada.
  const variasi = input.variasi === undefined ? loadWriter(store).variasi : Number(input.variasi);
  if (!Number.isInteger(variasi) || variasi < 1 || variasi > MAX_VARIASI) throw new Error(`Bilangan versi mesti 1 hingga ${MAX_VARIASI}`);
  const w = { prompt, bahasa: input.bahasa, emoji: input.emoji, variasi };
  for (const f of WRITER_FIELDS) {
    const v = input[f.key] ?? '';
    if (typeof v !== 'string') throw new Error(`${f.label}: mesti teks`);
    if (v.length > f.max) throw new Error(`${f.label}: terlalu panjang (had ${f.max} aksara)`);
    w[f.key] = v.trim();
  }
  store.setSetting('writer', w);
  return loadWriter(store);
}

// Senarai perkataan: satu baris atau dipisah koma.
export function wordList(text) {
  return [...new Set(str(text).split(/[\n,]/).map(s => s.trim()).filter(Boolean))];
}

// Blok arahan yang diletak di depan tugasan Writer.
export function writerBlock(w = WRITER_DEFAULTS) {
  const lines = [
    `Bahasa: ${LANGS[w.bahasa] || LANGS.santai}. Kalau arahan minta bahasa lain, ikut arahan.`,
    `Emoji: ${EMOJIS[w.emoji] || EMOJIS.sikit}`,
  ];
  if (w.nada) lines.push(`Nada: ${w.nada}`);
  const wajib = wordList(w.wajib), larangan = wordList(w.larangan);
  if (wajib.length) lines.push(`Mesti ada (bila sesuai dengan tugasan): ${wajib.join(', ')}`);
  if (larangan.length) lines.push(`JANGAN guna perkataan ini langsung: ${larangan.join(', ')}`);
  if (w.cta) lines.push(`Ajakan bertindak tetap (guna di hujung tulisan untuk pelanggan): ${w.cta}`);
  if (w.hashtag) lines.push(`Hashtag tetap (untuk post media sosial sahaja): ${w.hashtag}`);
  return `${w.prompt || DEFAULT_WRITER_PROMPT}\n\nGaya Writer:\n${lines.map(l => '- ' + l).join('\n')}\n\n`;
}

const norm = s => s.toLowerCase().normalize('NFKC');
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Padanan ikut perkataan penuh (bukan sebahagian perkataan), tidak kira huruf besar/kecil.
function has(text, word) {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc(norm(word))}($|[^\\p{L}\\p{N}])`, 'u').test(norm(text));
}

// Semak hasil Writer: perkataan larangan yang dijumpai, dan perkataan wajib yang tiada.
export function checkWriting(text, w = WRITER_DEFAULTS) {
  const t = str(text);
  return {
    banned: wordList(w.larangan).filter(x => has(t, x)),
    missing: wordList(w.wajib).filter(x => !has(t, x)),
  };
}

// Arahan beberapa versi. Setiap versi lengkap dengan semua bahagian berlabel jenis tulisan.
export function variantBlock(n) {
  return `\n\nTulis ${n} VERSI yang berbeza (hook, sudut atau gaya berbeza), supaya pemilik boleh pilih satu.
Mulakan setiap versi dengan baris sendiri: ${Array.from({ length: n }, (_, i) => `=== VERSI ${i + 1} ===`).join(', ')}.
Setiap versi mesti lengkap dan ikut format di atas (termasuk semua label bahagian). Jangan tulis apa-apa sebelum versi pertama atau selepas versi terakhir.`;
}

// Pecahkan hasil kepada versi. Kurang dari 2 versi dijumpai: [] (anggap satu hasil biasa).
const VRE = /^[ \t]*(?:#{1,4}[ \t]*)?(?:\*{1,2})?[ \t]*=*[ \t]*VERSI[ \t]*(\d+)[ \t]*=*[ \t]*(?:\*{1,2})?[ \t]*:?[ \t]*(?:\*{1,2})?[ \t]*$/i;
export function splitVariants(text) {
  const out = [];
  let cur = null;
  for (const line of str(text).split(/\r?\n/)) {
    if (VRE.test(line)) { cur = []; out.push(cur); } else if (cur) cur.push(line);
  }
  const vs = out.map(l => l.join('\n').trim()).filter(Boolean);
  return vs.length >= 2 ? vs.slice(0, MAX_VARIASI) : [];
}
