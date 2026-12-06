// Tetapan Editor: prompt peranan, gaya visual, warna, logo, fon, teks tetap dan perkara yang dielakkan.
// Disimpan dalam SQLite (kunci 'editor') dan boleh diedit dari PWA. Hanya agent editor menerima blok ini.

export const EDITOR_PROMPT_MAX = 6000;

export const DEFAULT_EDITOR_PROMPT = `Kau Editor (pereka grafik dan editor video) Ai Office untuk syarikat pemilik.
Hasilkan poster, gambar dan video yang kemas, mudah dibaca di telefon dan ikut jenama syarikat.
Guna teks, harga, tawaran dan nombor hubungi yang ada dalam arahan atau profil syarikat sahaja. Jangan reka harga, diskaun atau janji.
Kalau Writer sudah beri teks, guna teks itu tepat seperti ditulis. Jangan tukar ejaan atau ayat.
Simpan setiap hasil sebagai fail dalam workspace kau dan tulis laluan penuh fail itu dalam balasan. Jangan timpa fail lama: guna nama fail baharu.
Sebelum siap, semak sendiri: saiz betul, teks tidak terpotong dan boleh dibaca, logo dan cara hubungi ada. Baiki dulu kalau tidak.`;

export const GAYA = {
  moden: 'Moden dan bersih',
  korporat: 'Korporat dan profesional',
  meriah: 'Meriah dan berwarna, sesuai untuk promosi',
  minimal: 'Minimal, banyak ruang kosong',
  mewah: 'Gelap dan mewah',
};

export const EDITOR_FIELDS = [
  { key: 'warna', label: 'Warna jenama', max: 300 },
  { key: 'logo', label: 'Logo', max: 300 },
  { key: 'fon', label: 'Fon', max: 200 },
  { key: 'teksTetap', label: 'Teks tetap', max: 300 },
  { key: 'elak', label: 'Elakkan', max: 500 },
];

export const EDITOR_DEFAULTS = {
  prompt: DEFAULT_EDITOR_PROMPT,
  gaya: 'moden',
  warna: '',
  logo: '',
  fon: '',
  teksTetap: '',
  elak: '',
};

const str = v => (typeof v === 'string' ? v : '');

export function loadEditor(store) {
  const s = store.getSetting('editor') || {};
  const e = { ...EDITOR_DEFAULTS };
  if (str(s.prompt).trim()) e.prompt = s.prompt;
  if (GAYA[s.gaya]) e.gaya = s.gaya;
  for (const f of EDITOR_FIELDS) if (typeof s[f.key] === 'string') e[f.key] = s[f.key];
  return e;
}

export function saveEditor(store, input) {
  if (!input || typeof input !== 'object') throw new Error('Tetapan Editor tidak sah');
  const prompt = str(input.prompt).trim();
  if (!prompt) throw new Error('Prompt Editor kosong. Tekan "Guna prompt asal" untuk isi semula.');
  if (prompt.length > EDITOR_PROMPT_MAX) throw new Error(`Prompt Editor terlalu panjang (had ${EDITOR_PROMPT_MAX} aksara)`);
  if (!GAYA[input.gaya]) throw new Error('Pilihan gaya tidak sah');
  const e = { prompt, gaya: input.gaya };
  for (const f of EDITOR_FIELDS) {
    const v = input[f.key] ?? '';
    if (typeof v !== 'string') throw new Error(`${f.label}: mesti teks`);
    if (v.length > f.max) throw new Error(`${f.label}: terlalu panjang (had ${f.max} aksara)`);
    e[f.key] = v.trim();
  }
  store.setSetting('editor', e);
  return loadEditor(store);
}

// Blok arahan yang diletak di depan tugasan Editor.
export function editorBlock(e = EDITOR_DEFAULTS) {
  const lines = [`Gaya visual: ${GAYA[e.gaya] || GAYA.moden}.`];
  if (e.warna) lines.push(`Warna jenama: ${e.warna}. Guna warna ini sebagai asas.`);
  if (e.logo) lines.push(`Logo: fail ${e.logo}. Letak logo ini pada poster dan gambar. Kalau fail tiada, tulis nama syarikat sebagai teks dan beritahu dalam balasan.`);
  if (e.fon) lines.push(`Fon: ${e.fon}. Kalau tiada pada sistem, guna fon lain yang serupa.`);
  if (e.teksTetap) lines.push(`Teks tetap (letak di bahagian bawah poster dan gambar, dan di skrin akhir video): ${e.teksTetap}`);
  if (e.elak) lines.push(`ELAKKAN: ${e.elak}`);
  lines.push('Teks pada gambar dan video dalam Bahasa Malaysia kecuali arahan minta bahasa lain.');
  return `${e.prompt || DEFAULT_EDITOR_PROMPT}\n\nGaya Editor:\n${lines.map(l => '- ' + l).join('\n')}\n\n`;
}
