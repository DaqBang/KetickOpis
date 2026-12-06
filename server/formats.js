// Jenis tulisan untuk Writer. CEO pilih jenis dalam pelan ("format"); kalau tiada, server teka dari kata kunci.
// Setiap jenis ada struktur dan had panjang sendiri, supaya hasil sedia guna di platform itu.

export const FORMATS = {
  caption_fb: {
    name: 'Caption Facebook',
    social: true,
    guide: `- Ayat pertama mesti menarik perhatian (soalan, masalah pelanggan atau fakta mengejutkan).
- Isi 3 hingga 6 ayat pendek atau poin bertanda, fokus pada manfaat kepada pelanggan.
- Tamatkan dengan satu ajakan bertindak yang jelas.
- Letak 3 hingga 5 hashtag di baris terakhir.
- Panjang 80 hingga 200 patah perkataan.`,
  },
  caption_ig: {
    name: 'Caption Instagram',
    social: true,
    guide: `- Baris pertama ialah hook, kurang dari 125 aksara (Instagram potong selepas itu).
- Perenggan pendek, pisahkan dengan baris kosong supaya mudah dibaca di telefon.
- Tamatkan dengan satu ajakan bertindak yang jelas.
- Letak 5 hingga 10 hashtag di hujung, selepas satu baris kosong.
- Panjang 50 hingga 150 patah perkataan.`,
  },
  caption_tiktok: {
    name: 'Caption TikTok',
    social: true,
    guide: `- 1 hingga 3 ayat sahaja, kurang dari 150 aksara tidak termasuk hashtag.
- Gaya santai dan terus kepada intipati.
- Letak 3 hingga 5 hashtag di hujung.`,
  },
  iklan: {
    name: 'Iklan (Meta Ads)',
    social: false,
    guide: `Tulis dalam bahagian berlabel ini, ikut urutan:
TEKS UTAMA PENDEK: kurang dari 125 aksara.
TEKS UTAMA PANJANG: 2 hingga 5 ayat, kurang dari 500 aksara.
TAJUK: kurang dari 40 aksara.
PENERANGAN: kurang dari 30 aksara.
BUTANG: pilih satu: Hantar Mesej WhatsApp, Dapatkan Sebut Harga, Ketahui Lebih Lanjut, Hubungi Kami.
- Tiada hashtag.
- Jangan buat dakwaan yang tidak boleh dibuktikan (contoh "paling murah", "100% selamat").`,
  },
  skrip_video: {
    name: 'Skrip video pendek',
    social: true,
    guide: `- Panjang 30 hingga 60 saat, kecuali arahan sebut lain.
- 3 saat pertama mesti ada hook yang buat orang berhenti scroll.
- Tulis setiap babak dalam bentuk ini:
BABAK 1 (0-3s)
VISUAL: apa yang ditunjuk di skrin
TEKS SKRIN: paling banyak 6 patah perkataan
SUARA: ayat yang dibaca (voice over)
- Babak terakhir ialah ajakan bertindak.
- Selepas semua babak, tulis CAPTION: satu caption pendek dengan 3 hingga 5 hashtag.`,
  },
  broadcast_wa: {
    name: 'Broadcast WhatsApp',
    social: false,
    guide: `- Gaya mesra macam mesej peribadi kepada pelanggan, bukan iklan.
- Kurang dari 600 aksara.
- Boleh guna *tebal* (format WhatsApp) untuk 1 atau 2 frasa penting sahaja.
- Satu ajakan bertindak yang jelas.
- Tiada hashtag.
- Baris terakhir: "Balas STOP untuk berhenti terima mesej."`,
  },
  artikel: {
    name: 'Artikel / blog',
    social: false,
    guide: `- TAJUK yang mengandungi kata kunci utama.
- Pengenalan 2 hingga 3 ayat yang sebut kata kunci utama.
- 3 hingga 5 subtajuk, setiap satu dengan perenggan pendek.
- Penutup dengan ajakan bertindak.
- Panjang 500 hingga 900 patah perkataan. Tiada hashtag.`,
  },
  umum: {
    name: 'Umum',
    social: false,
    guide: '- Ikut arahan tugasan. Tiada hashtag kecuali diminta.',
  },
};

export const FORMAT_IDS = Object.keys(FORMATS);

// Teka jenis tulisan dari teks tugasan. Urutan penting: "skrip TikTok" ialah skrip, bukan caption.
const RULES = [
  ['skrip_video', /skrip|script|storyboard/],
  ['iklan', /iklan|\bads?\b|meta ads|adcopy|ad copy/],
  // "CTA WhatsApp" dalam caption bukan broadcast: perlu "broadcast" atau "mesej WhatsApp".
  ['broadcast_wa', /broadcast|\bblast|mesej (whatsapp|wa)\b/],
  ['artikel', /artikel|\bblog|article/],
  ['caption_tiktok', /tiktok/],
  ['caption_ig', /instagram|\big\b/],
  ['caption_fb', /facebook|\bfb\b/],
];
export function detectFormat(...texts) {
  for (const t of texts) {
    const s = String(t || '').toLowerCase();
    for (const [id, re] of RULES) if (re.test(s)) return id;
  }
  return 'umum';
}

export function validFormat(f) {
  const id = String(f || '').toLowerCase().trim();
  return FORMATS[id] ? id : null;
}

// Blok arahan jenis tulisan untuk Writer.
export function formatBlock(id) {
  const f = FORMATS[id] || FORMATS.umum;
  let p = `\n\nJenis tulisan: ${f.name}\n${f.guide}`;
  if (!f.social) p += '\n- Abaikan hashtag tetap untuk jenis tulisan ini.';
  return p;
}

// Senarai untuk prompt CEO.
export function formatList() {
  return FORMAT_IDS.map(id => `${id} (${FORMATS[id].name})`).join(', ');
}
