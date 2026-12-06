// Jenis tulisan untuk Writer. CEO pilih jenis dalam pelan ("format"); kalau tiada, server teka dari kata kunci.
// Setiap jenis ada struktur dan had panjang sendiri, supaya hasil sedia guna di platform itu.

export const FORMATS = {
  caption_fb: {
    name: 'Caption Facebook',
    social: true,
    sections: ['CAPTION', 'HASHTAG'],
    ready: b => join(b.CAPTION, b.HASHTAG),
    guide: `- Ayat pertama mesti menarik perhatian (soalan, masalah pelanggan atau fakta mengejutkan).
- Isi 3 hingga 6 ayat pendek atau poin bertanda, fokus pada manfaat kepada pelanggan.
- Tamatkan dengan satu ajakan bertindak yang jelas.
- Hashtag: 3 hingga 5.
- Panjang 80 hingga 200 patah perkataan.`,
  },
  caption_ig: {
    name: 'Caption Instagram',
    social: true,
    sections: ['CAPTION', 'HASHTAG'],
    ready: b => join(b.CAPTION, b.HASHTAG),
    guide: `- Baris pertama ialah hook, kurang dari 125 aksara (Instagram potong selepas itu).
- Perenggan pendek, pisahkan dengan baris kosong supaya mudah dibaca di telefon.
- Tamatkan dengan satu ajakan bertindak yang jelas.
- Hashtag: 5 hingga 10.
- Panjang 50 hingga 150 patah perkataan.`,
  },
  caption_tiktok: {
    name: 'Caption TikTok',
    social: true,
    sections: ['CAPTION', 'HASHTAG'],
    ready: b => join(b.CAPTION, b.HASHTAG),
    guide: `- 1 hingga 3 ayat sahaja, kurang dari 150 aksara tidak termasuk hashtag.
- Gaya santai dan terus kepada intipati.
- Hashtag: 3 hingga 5.`,
  },
  iklan: {
    name: 'Iklan (Meta Ads)',
    social: false,
    // Setiap bahagian diisi dalam ruangan berbeza di Meta Ads Manager: tiada satu teks siap guna.
    sections: ['TEKS UTAMA PENDEK', 'TEKS UTAMA PANJANG', 'TAJUK', 'PENERANGAN', 'BUTANG'],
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
    sections: ['SKRIP', 'CAPTION'],
    ready: b => b.CAPTION,
    guide: `- Panjang 30 hingga 60 saat, kecuali arahan sebut lain.
- 3 saat pertama mesti ada hook yang buat orang berhenti scroll.
- Di bawah SKRIP:, tulis setiap babak dalam bentuk ini:
BABAK 1 (0-3s)
VISUAL: apa yang ditunjuk di skrin
TEKS SKRIN: paling banyak 6 patah perkataan
SUARA: ayat yang dibaca (voice over)
- Babak terakhir ialah ajakan bertindak.
- Di bawah CAPTION:, tulis satu caption pendek untuk post video ini, dengan 3 hingga 5 hashtag di hujung.`,
  },
  broadcast_wa: {
    name: 'Broadcast WhatsApp',
    social: false,
    sections: ['MESEJ'],
    ready: b => b.MESEJ,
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
    sections: ['TAJUK', 'ARTIKEL'],
    ready: b => join(b.TAJUK, b.ARTIKEL),
    guide: `- TAJUK: mengandungi kata kunci utama.
- Di bawah ARTIKEL:, tulis isi artikel.
- Pengenalan 2 hingga 3 ayat yang sebut kata kunci utama.
- 3 hingga 5 subtajuk, setiap satu dengan perenggan pendek.
- Penutup dengan ajakan bertindak.
- Panjang 500 hingga 900 patah perkataan. Tiada hashtag.`,
  },
  kalendar: {
    name: 'Kalendar kandungan',
    social: true,
    // Banyak post: dipecah oleh parseCalendar(), bukan structure().
    guide: `- Rancang beberapa post untuk tempoh yang diminta (default 7 hari, satu post sehari). Ikut bilangan dan platform dalam arahan.
- Pelbagaikan sudut: tips keselamatan, kisah pelanggan, promosi, soalan lazim, di sebalik tabir pemasangan.
- Mulakan setiap post dengan baris sendiri: === POST 1 ===, === POST 2 ===, dan seterusnya.
- Dalam setiap post, tulis label ini, setiap label di baris sendiri:
TARIKH: YYYY-MM-DD
PLATFORM: Facebook, Instagram atau TikTok
CAPTION: caption lengkap dengan ajakan bertindak
HASHTAG: hashtag sahaja
VISUAL: idea gambar atau video ringkas untuk Editor
- Jangan tulis apa-apa sebelum post pertama.`,
  },
  umum: {
    name: 'Umum',
    social: false,
    guide: '- Ikut arahan tugasan. Tiada hashtag kecuali diminta.',
  },
};

export const FORMAT_IDS = Object.keys(FORMATS);

const join = (...parts) => parts.filter(Boolean).join('\n\n') || null;

// Teka jenis tulisan dari teks tugasan. Urutan penting: "skrip TikTok" ialah skrip, bukan caption.
const RULES = [
  ['kalendar', /kalendar|calendar|content plan|jadual (post|kandungan)|seminggu|sebulan|\b\d+\s+(caption|post(ing)?)\b/],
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

// Kunci untuk hasil terakhir setiap agent. Writer dibezakan ikut jenis tulisan.
export function stepKey(s) {
  return s.agent === 'writer' && FORMATS[s.format] ? `writer:${s.format}` : s.agent;
}
export function keyName(key, names = {}) {
  const [a, f] = String(key).split(':');
  const n = names[a] || a;
  return f && FORMATS[f] ? `${n} (${FORMATS[f].name})` : n;
}

export function validFormat(f) {
  const id = String(f || '').toLowerCase().trim();
  return FORMATS[id] ? id : null;
}

// Blok arahan jenis tulisan untuk Writer.
export function formatBlock(id, { today } = {}) {
  const f = FORMATS[id] || FORMATS.umum;
  let p = `\n\nJenis tulisan: ${f.name}\n${f.guide}`;
  if (id === 'kalendar' && today) p += `\n- Hari ini ${today}. Mula dari esok kecuali arahan sebut tarikh lain.`;
  if (f.sections && id !== 'iklan') p += `\n\nTulis hasil dalam bahagian berlabel ini sahaja, ikut urutan, setiap label di baris sendiri: ${f.sections.map(x => x + ':').join(' ')}
Jangan tulis apa-apa sebelum label pertama. Bahagian HASHTAG mengandungi hashtag sahaja.`;
  if (!f.social) p += '\n- Abaikan hashtag tetap untuk jenis tulisan ini.';
  return p;
}

// Senarai untuk prompt CEO.
export function formatList() {
  return FORMAT_IDS.map(id => `${id} (${FORMATS[id].name})`).join(', ');
}

const escRe = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Pecahkan hasil Writer ikut label bahagian jenis tulisan itu. Label boleh ada **tebal** atau # Markdown.
// Pulangkan null kalau tiada label dijumpai (hasil dipapar sebagai teks penuh).
export function structure(text, id) {
  const f = FORMATS[id];
  if (!f?.sections || typeof text !== 'string') return null;
  const labels = [...f.sections].sort((a, b) => b.length - a.length); // "TEKS UTAMA PANJANG" sebelum "TAJUK"
  const re = new RegExp(`^[ \\t]*(?:#{1,4}[ \\t]*)?(?:\\*{1,2}|_)?[ \\t]*(${labels.map(escRe).join('|')})[ \\t]*(?:\\*{1,2}|_)?[ \\t]*:[ \\t]*(?:\\*{1,2}|_)?[ \\t]*(.*)$`, 'i');
  const found = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(re);
    if (m) {
      cur = { label: m[1].toUpperCase(), lines: m[2] ? [m[2]] : [] };
      found.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  if (!found.length) return null;
  const by = {};
  const sections = [];
  for (const x of found) {
    const t = x.lines.join('\n').trim();
    if (!t) continue;
    by[x.label] = by[x.label] ? by[x.label] + '\n\n' + t : t;
  }
  for (const label of f.sections) if (by[label]) sections.push({ label, text: by[label] });
  if (!sections.length) return null;
  return { sections, ready: f.ready ? f.ready(by) || null : null };
}

// Pecahkan hasil jenis "kalendar" kepada post. Setiap post: { tarikh, platform, visual, text } (text = caption + hashtag).
const PRE = /^[ \t]*(?:#{1,4}[ \t]*)?(?:\*{1,2})?[ \t]*=*[ \t]*POST[ \t]*(\d+)\b.*$/i;
const CAL = ['TARIKH', 'PLATFORM', 'CAPTION', 'HASHTAG', 'VISUAL'];
const CRE = new RegExp(`^[ \\t]*(?:#{1,4}[ \\t]*)?(?:\\*{1,2})?[ \\t]*(${CAL.join('|')})[ \\t]*(?:\\*{1,2})?[ \\t]*:[ \\t]*(?:\\*{1,2})?[ \\t]*(.*)$`, 'i');
export function parseCalendar(text) {
  const posts = [];
  let cur = null, key = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    if (PRE.test(line) && !CRE.test(line)) { cur = {}; key = null; posts.push(cur); continue; }
    if (!cur) continue;
    const m = line.match(CRE);
    if (m) { key = m[1].toUpperCase(); cur[key] = m[2] ? [m[2]] : []; } else if (key) cur[key].push(line);
  }
  const val = (p, k) => (p[k] || []).join('\n').trim().replace(/^\*+|\*+$/g, '').trim();
  return posts.map(p => {
    const d = val(p, 'TARIKH').match(/\d{4}-\d{2}-\d{2}/);
    return { tarikh: d ? d[0] : null, platform: val(p, 'PLATFORM') || null, visual: val(p, 'VISUAL') || null, text: join(val(p, 'CAPTION'), val(p, 'HASHTAG')) };
  }).filter(p => p.text);
}
