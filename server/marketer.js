// Tetapan Marketer (Haq): platform aktif, waktu post, tema mingguan, bank hashtag dan CTA.
// Disimpan dalam SQLite (kunci 'marketer') dan boleh diedit dari PWA. Hanya agent marketer menerima blok ini.
// Fasa ini Haq belum post sendiri: dia sediakan pakej post siap guna untuk setiap platform, pemilik salin dan post.

export const MARKETER_PROMPT_MAX = 6000;
export const MAX_SEMINGGU = 21;

// Tarikh kempen bermusim yang berubah setiap tahun (satu baris: "YYYY-MM-DD Nama").
// Tarikh kelepasan am 2027 (Jabatan Perdana Menteri). Tanda * = bergantung pada anak bulan.
export const DEFAULT_KEMPEN = `2027-02-06 Tahun Baru Cina
2027-03-10 Hari Raya Aidilfitri *
2027-05-17 Hari Raya Haji *
2027-10-28 Deepavali *`;
const KEMPEN_LINE = /^\d{4}-\d{2}-\d{2}\s+\S/;

export const DEFAULT_MARKETER_PROMPT = `Kau Marketer Ai Office untuk syarikat pemilik.
Tugas kau: ambil teks dari Writer dan visual dari Editor, kemudian sediakan pakej post siap guna untuk setiap platform.
Sesuaikan caption ikut platform: panjang, nada, emoji dan hashtag. Jangan ubah maksud, harga, tawaran atau nombor hubungi.
Kalau Writer sudah beri teks siap post, guna teks itu sebagai asas. Pendekkan atau susun semula hanya untuk muatkan dengan platform.
Jangan reka harga, diskaun atau janji yang tiada dalam arahan atau profil syarikat.
Pilih masa post ikut waktu post pemilik. Kalau tiada, cadangkan masa yang sesuai untuk pelanggan di Malaysia.`;

// Peraturan setiap platform. Pemilik pilih platform aktif; peraturan ini dihantar kepada Haq.
export const PLATFORMS = {
  fb: { name: 'Facebook', rule: 'Caption 40 hingga 150 patah perkataan. Ayat pertama menarik perhatian. Boleh guna 2 hingga 4 emoji. 3 hingga 5 hashtag di hujung. CTA dengan cara hubungi.' },
  ig: { name: 'Instagram', rule: 'Baris pertama pendek dan menarik (dipotong selepas kira-kira 125 aksara). Caption pendek, perenggan pendek. 8 hingga 15 hashtag di hujung. Tulis "link di bio" atau nombor WhatsApp sebagai CTA.' },
  threads: { name: 'Threads', rule: 'Teks perbualan, santai dan ringkas: paling banyak 450 aksara (emoji dikira lebih). 0 hingga 2 hashtag sahaja. Satu soalan untuk galakkan balasan.' },
  tiktok: { name: 'TikTok', rule: 'Caption bawah 150 aksara dengan 3 hingga 5 hashtag. Tambah HOOK: ayat pembuka 3 saat pertama video.' },
  wa_status: { name: 'WhatsApp Status', rule: 'Satu atau dua ayat pendek sahaja. Tiada hashtag. Akhiri dengan CTA jelas, contoh "Balas status ni untuk sebut harga".' },
};
export const PLATFORM_KEYS = Object.keys(PLATFORMS);

export const MARKETER_FIELDS = [
  { key: 'waktu', label: 'Waktu post', max: 300 },
  { key: 'tema', label: 'Tema mingguan', max: 800 },
  { key: 'hashtag', label: 'Bank hashtag', max: 800 },
  { key: 'cta', label: 'Bank CTA', max: 600 },
  { key: 'elak', label: 'Elakkan', max: 500 },
  { key: 'kempen', label: 'Tarikh kempen', max: 1500 },
  { key: 'iklan', label: 'Bajet dan kawasan iklan', max: 300 },
];

export const MARKETER_DEFAULTS = {
  prompt: DEFAULT_MARKETER_PROMPT,
  platforms: ['fb', 'ig'],
  // Sasaran bilangan post seminggu (untuk pelan mingguan). 0 = tiada sasaran.
  seminggu: 3,
  // Jam peringatan WhatsApp harian (HH:MM). Kosong = tiada peringatan.
  ingat: '',
  waktu: '',
  tema: '',
  hashtag: '',
  cta: '',
  elak: '',
  kempen: DEFAULT_KEMPEN,
  iklan: '',
  // A/B: dua versi (A dan B) bagi setiap platform; pemilik tanda pemenang.
  ab: false,
};

const str = v => (typeof v === 'string' ? v : '');
const validPlatforms = p => Array.isArray(p) && p.length > 0 && p.every(k => PLATFORMS[k]);

export function loadMarketer(store) {
  const s = store.getSetting('marketer') || {};
  const m = { ...MARKETER_DEFAULTS, platforms: [...MARKETER_DEFAULTS.platforms] };
  if (str(s.prompt).trim()) m.prompt = s.prompt;
  if (validPlatforms(s.platforms)) m.platforms = [...new Set(s.platforms)];
  if (Number.isInteger(s.seminggu) && s.seminggu >= 0 && s.seminggu <= MAX_SEMINGGU) m.seminggu = s.seminggu;
  if (typeof s.ingat === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.ingat)) m.ingat = s.ingat;
  for (const f of MARKETER_FIELDS) if (typeof s[f.key] === 'string') m[f.key] = s[f.key];
  if (typeof s.ab === 'boolean') m.ab = s.ab;
  return m;
}

export function saveMarketer(store, input) {
  if (!input || typeof input !== 'object') throw new Error('Tetapan Marketer tidak sah');
  const prompt = str(input.prompt).trim();
  if (!prompt) throw new Error('Prompt Marketer kosong. Tekan "Guna prompt asal" untuk isi semula.');
  if (prompt.length > MARKETER_PROMPT_MAX) throw new Error(`Prompt Marketer terlalu panjang (had ${MARKETER_PROMPT_MAX} aksara)`);
  if (!Array.isArray(input.platforms) || input.platforms.some(k => !PLATFORMS[k])) throw new Error('Senarai platform tidak sah');
  if (!input.platforms.length) throw new Error('Pilih sekurang-kurangnya satu platform');
  const seminggu = Number(input.seminggu ?? MARKETER_DEFAULTS.seminggu);
  if (!Number.isInteger(seminggu) || seminggu < 0 || seminggu > MAX_SEMINGGU) throw new Error(`Post seminggu mesti 0 hingga ${MAX_SEMINGGU}`);
  const ingat = String(input.ingat ?? '').trim();
  if (ingat && !/^([01]\d|2[0-3]):[0-5]\d$/.test(ingat)) throw new Error('Jam peringatan mesti HH:MM, contoh 08:30');
  const m = { prompt, platforms: [...new Set(input.platforms)], seminggu, ingat };
  for (const f of MARKETER_FIELDS) {
    const v = input[f.key] ?? '';
    if (typeof v !== 'string') throw new Error(`${f.label}: mesti teks`);
    if (v.length > f.max) throw new Error(`${f.label}: terlalu panjang (had ${f.max} aksara)`);
    m[f.key] = v.trim();
  }
  const bad = m.kempen.split(/\r?\n/).map((l, i) => [i + 1, l.trim()]).filter(([, l]) => l && !KEMPEN_LINE.test(l)).map(([n]) => n);
  if (bad.length) throw new Error(`Tarikh kempen: baris ${bad.join(', ')} mesti "YYYY-MM-DD Nama"`);
  m.ab = input.ab === true;
  store.setSetting('marketer', m);
  return loadMarketer(store);
}

// Blok arahan yang diletak di depan tugasan Marketer.
export function marketerBlock(m = MARKETER_DEFAULTS) {
  const lines = [];
  const plats = (m.platforms?.length ? m.platforms : MARKETER_DEFAULTS.platforms).filter(k => PLATFORMS[k]);
  lines.push(`Platform aktif: ${plats.map(k => PLATFORMS[k].name).join(', ')}. Sediakan pakej untuk platform ini sahaja kecuali tugasan sebut platform lain.`);
  for (const k of plats) lines.push(`${PLATFORMS[k].name}: ${PLATFORMS[k].rule}`);
  if (m.waktu) lines.push(`Waktu post pemilik: ${m.waktu}`);
  if (m.seminggu) lines.push(`Sasaran: ${m.seminggu} post seminggu (untuk pelan mingguan).`);
  if (m.tema) lines.push(`Tema mingguan: ${m.tema}`);
  if (m.hashtag) lines.push(`Bank hashtag (pilih yang sesuai dari sini dahulu, tambah baharu hanya kalau perlu): ${m.hashtag}`);
  if (m.cta) lines.push(`Bank CTA (pilih satu yang sesuai, boleh ubah sedikit): ${m.cta}`);
  if (m.elak) lines.push(`ELAKKAN: ${m.elak}`);
  return `${m.prompt || DEFAULT_MARKETER_PROMPT}\n\nTetapan Marketer:\n${lines.map(l => '- ' + l).join('\n')}\n\n`;
}

// Format pakej post. Server pecah hasil ikut penanda ini supaya PWA beri butang salin setiap platform.
export function packageBlock(ab = false, hariIni = '') {
  const head = ab
    ? `Hasilkan DUA pakej (A dan B) bagi setiap platform. A dan B berbeza pada ayat pembuka dan CTA sahaja; maklumat, tawaran dan visual sama. Ikut bentuk ini tepat:
=== PAKEJ: <nama platform> (A) ===`
    : `Hasilkan PAKEJ POST untuk setiap platform. Ikut bentuk ini tepat, satu pakej bagi setiap platform:
=== PAKEJ: <nama platform> ===`;
  return `\n\n${head}
MASA: <hari dan masa cadangan post>
JADUAL: <tarikh dan jam post dalam masa Malaysia, bentuk YYYY-MM-DD HH:MM, 24 jam, selepas sekarang>
VISUAL: <laluan penuh fail visual (dari Editor atau gambar pemilik; beberapa fail dipisah koma), atau "tiada">
CAPTION:
<caption siap post>
HASHTAG:
<hashtag dipisah dengan ruang, atau "tiada">
Jangan tulis apa-apa sebelum pakej pertama. Selepas pakej terakhir boleh tulis satu baris "NOTA:" untuk pemilik kalau perlu.
${hariIni ? `Sekarang: ${hariIni} (masa Malaysia). ` : ''}Pemilik semak pakej dahulu. Facebook, Instagram dan Threads dipost sendiri oleh sistem pada JADUAL selepas pemilik lulus; platform lain disalin dan dipost dengan tangan.${ab ? '\nUlang bentuk yang sama untuk (B) selepas (A) bagi setiap platform.' : ''}`;
}

const NAME_KEY = Object.fromEntries(Object.entries(PLATFORMS).map(([k, v]) => [v.name.toLowerCase(), k]));

// Pecah hasil Haq kepada pakej. Bentuk sama dengan structure() Writer ({ sections, ready }) supaya PWA guna UI yang sama.
// Setiap bahagian: label platform + masa, teks = caption dan hashtag sedia untuk ditampal.
export function parsePackages(output) {
  if (typeof output !== 'string' || !/^===\s*PAKEJ\s*:/im.test(output)) return null;
  const chunks = output.split(/^===\s*PAKEJ\s*:\s*(.+?)\s*===\s*$/im);
  const sections = [];
  for (let i = 1; i < chunks.length; i += 2) {
    const head = chunks[i].trim();
    const abm = head.match(/^(.*?)\s*\(([ab])\)$/i);
    const platform = abm ? abm[1].trim() : head;
    let body = chunks[i + 1] || '';
    body = body.split(/^NOTA\s*:/im)[0];
    const one = re => (body.match(re)?.[1] || '').trim();
    const masa = one(/^MASA\s*:\s*(.*)$/im);
    const jadual = one(/^JADUAL\s*:\s*(.*)$/im).match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
    const visual = one(/^VISUAL\s*:\s*(.*)$/im);
    const caption = (body.match(/^CAPTION\s*:\s*\n?([\s\S]*?)(?=^HASHTAG\s*:|$(?![\s\S]))/im)?.[1] || '').trim();
    let tags = (body.match(/^HASHTAG\s*:\s*\n?([\s\S]*)$/im)?.[1] || '').trim();
    if (/^tiada\.?$/i.test(tags)) tags = '';
    if (!caption) continue;
    sections.push({
      label: (abm ? `${platform} ${abm[2].toUpperCase()}` : platform) + (masa ? ` · ${masa}` : ''),
      platform: NAME_KEY[platform.toLowerCase()] || null,
      platformName: platform,
      ab: abm ? abm[2].toUpperCase() : null,
      masa: masa || null,
      jadual: jadual ? `${jadual[1]} ${jadual[2].padStart(2, '0')}:${jadual[3]}` : null,
      visual: visual && !/^tiada\.?$/i.test(visual) ? visual : null,
      text: tags ? `${caption}\n\n${tags}` : caption,
    });
  }
  if (!sections.length) return null;
  const nota = output.match(/^NOTA\s*:\s*([\s\S]*)$/im)?.[1]?.trim() || null;
  return { sections, ready: null, nota };
}
