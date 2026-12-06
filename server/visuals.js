// Jenis visual untuk Editor. CEO pilih jenis dalam pelan ("format") untuk langkah editor; kalau tiada, server teka dari kata kunci.
// Setiap jenis ada saiz tepat dan peraturan susun atur, supaya hasil terus sedia dimuat naik ke platform itu.

const IMG = (w, h, extra) => `- Saiz tepat ${w} x ${h} piksel. Simpan sebagai PNG.
- Teks dalam tiga peringkat sahaja: tajuk besar dan tebal, satu baris sokongan, dan ajakan bertindak. Tajuk sekurang-kurangnya 7% daripada tinggi gambar supaya jelas di telefon.
- Jauhkan teks dan logo sekurang-kurangnya 5% dari setiap tepi.
${extra}- Kalau arahan sebut saiz atau nisbah lain, ikut arahan.`;

const VID = (w, h, extra) => `- Saiz tepat ${w} x ${h} piksel, MP4 (H.264 video, AAC audio, yuv420p, +faststart) supaya boleh dimain di telefon dan dimuat naik ke media sosial.
- Tempoh ikut arahan. Kalau tiada, 15 hingga 30 saat.
- Teks skrin besar dan ringkas (paling banyak 6 patah perkataan satu masa), dalam zon selamat dan tidak terpotong.
- Skrin akhir: nama syarikat dan cara hubungi selama 2 hingga 3 saat.
${extra}- Kalau arahan sebut saiz atau nisbah lain, ikut arahan.`;

export const VISUALS = {
  poster: {
    name: 'Poster', kind: 'image', w: 1240, h: 1754,
    guide: IMG(1240, 1754, '- Saiz ini A4 potret (150 dpi), sesuai untuk cetak. Letak produk atau gambar utama di tengah, dan cara hubungi di bahagian bawah.\n'),
  },
  ig_post: {
    name: 'Post Instagram', kind: 'image', w: 1080, h: 1080,
    guide: IMG(1080, 1080, '- Segi empat sama. Elemen penting di dalam kawasan tengah supaya tidak terpotong dalam grid profil.\n'),
  },
  ig_potret: {
    name: 'Post Instagram potret', kind: 'image', w: 1080, h: 1350,
    guide: IMG(1080, 1350, '- Nisbah 4:5. Kawasan tengah 1080 x 1080 mesti mengandungi mesej utama kerana grid profil memotong atas dan bawah.\n'),
  },
  fb_post: {
    name: 'Post Facebook', kind: 'image', w: 1200, h: 630,
    guide: IMG(1200, 630, '- Landskap. Kekalkan mesej utama di tengah, jangan letak teks kecil di tepi.\n'),
  },
  wa_status: {
    name: 'Status WhatsApp / Story', kind: 'image', w: 1080, h: 1920,
    guide: IMG(1080, 1920, '- Potret penuh skrin. Jangan letak teks atau logo dalam 250 piksel teratas dan 250 piksel terbawah kerana ditutup antara muka aplikasi.\n'),
  },
  thumbnail: {
    name: 'Thumbnail video', kind: 'image', w: 1280, h: 720,
    guide: IMG(1280, 720, '- Landskap 16:9. Paling banyak 4 patah perkataan pada gambar, kontras tinggi, dan jauhkan sudut bawah kanan (ditutup tanda tempoh video).\n'),
  },
  banner_fb: {
    name: 'Banner / cover Facebook', kind: 'image', w: 1640, h: 624,
    guide: IMG(1640, 624, '- Mesej utama dalam bahagian tengah, kira-kira 1100 x 400 piksel, kerana telefon memotong bahagian tepi.\n'),
  },
  video_reel: {
    name: 'Video pendek (Reel/TikTok)', kind: 'video', w: 1080, h: 1920,
    guide: VID(1080, 1920, '- Potret penuh skrin. Jauhkan teks dari 250 piksel teratas dan 400 piksel terbawah (ditutup antara muka aplikasi).\n- 3 saat pertama mesti menarik perhatian.\n'),
  },
  video_landskap: {
    name: 'Video landskap (YouTube/Facebook)', kind: 'video', w: 1920, h: 1080,
    guide: VID(1920, 1080, ''),
  },
  slideshow: {
    name: 'Slideshow gambar ke video', kind: 'video', w: 1080, h: 1920,
    guide: VID(1080, 1920, '- Gabungkan gambar yang diberi mengikut urutan, setiap gambar 2 hingga 4 saat dengan peralihan lembut. Muat gambar penuh tanpa meregang (letak latar kabur atau warna jenama kalau nisbah berbeza).\n- Kalau ada muzik, perlahankan di hujung (fade out) dan jangan lebih kuat daripada suara.\n'),
  },
};

export const VISUAL_IDS = Object.keys(VISUALS);

export function validVisual(f) {
  const id = String(f || '').toLowerCase().trim();
  return VISUALS[id] ? id : null;
}

// Urutan penting: nama platform mengatasi perkataan "poster" ("poster Instagram" ialah post Instagram).
const RULES = [
  ['slideshow', /slideshow|slaid\s?syow|montaj/],
  ['thumbnail', /thumbnail|\bthumb\b/],
  ['wa_status', /status\s*(whatsapp|wa)\b|whatsapp\s*status|\bstory\b|\bstori\b/],
  ['banner_fb', /banner|\bcover\b/],
  ['video_landskap', /youtube|landskap|landscape/],
  ['video_reel', /video|\breel|tiktok|\bshorts?\b/],
  ['ig_potret', /(instagram|\big\b).*(potret|portrait)|4:5/],
  ['ig_post', /instagram|\big\b/],
  ['fb_post', /facebook|\bfb\b/],
  ['poster', /poster|flyer|pamflet|brosur/],
];
// Pulangkan null kalau tiada petunjuk: Editor tidak dipaksa guna saiz tertentu.
export function detectVisual(...texts) {
  for (const t of texts) {
    const s = String(t || '').toLowerCase();
    for (const [id, re] of RULES) if (re.test(s)) return id;
  }
  return null;
}

// Blok arahan jenis visual untuk Editor.
export function visualBlock(id) {
  const v = VISUALS[id];
  if (!v) return '';
  return `\n\nJenis hasil: ${v.name} (${v.kind === 'video' ? 'video' : 'gambar'} ${v.w} x ${v.h})\n${v.guide}`;
}

// Senarai untuk prompt CEO.
export function visualList() {
  return VISUAL_IDS.map(id => `${id} (${VISUALS[id].name})`).join(', ');
}
