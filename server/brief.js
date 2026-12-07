// Brief dari hasil Writer untuk Editor. Writer siapkan teks; Editor perlu tahu teks mana yang diletak pada visual,
// dan bagi kalendar kandungan, satu visual untuk setiap post dengan saiz ikut platform.
import { FORMATS, parseCalendar } from './formats.js';

export const MAX_POSTS = 14;

// Saiz visual ikut platform post kalendar (gambar, bukan video).
const PLATFORM_SIZE = [
  [/tiktok/i, [1080, 1920]],
  [/instagram|\big\b/i, [1080, 1080]],
  [/facebook|\bfb\b/i, [1200, 630]],
];
export const postSize = platform => (PLATFORM_SIZE.find(([re]) => re.test(String(platform || ''))) || [null, [1080, 1080]])[1];

const TEXT_RULE = 'Harga, nombor telefon, nama produk dan tawaran pada visual mesti sama tepat dengan teks Writer. Jangan reka fakta baharu.';

export function calendarPosts(output) {
  return parseCalendar(output).slice(0, MAX_POSTS);
}

// Pulangkan blok teks untuk tugasan Editor yang menerima hasil Writer, atau '' kalau tiada brief khusus.
export function visualBrief(prev) {
  if (prev?.agent !== 'writer' || !prev.output) return '';
  const f = FORMATS[prev.format];
  if (prev.format === 'kalendar') {
    const posts = calendarPosts(prev.output);
    if (!posts.length) return '';
    const lines = posts.map((p, i) => {
      const [w, h] = postSize(p.platform);
      return `- POST ${i + 1}${p.tarikh || p.platform ? ` (${[p.tarikh, p.platform].filter(Boolean).join(', ')})` : ''}: saiz ${w} x ${h}${p.visual ? `. Idea visual: ${p.visual}` : ''}`;
    });
    return `\n\nBrief kalendar kandungan: Writer rancang ${posts.length} post. Buat SATU visual (gambar) untuk setiap post, ikut urutan, setiap satu fail berasingan dengan nama berbeza.
${lines.join('\n')}
Teks pada setiap visual: tajuk ringkas (paling banyak 8 patah perkataan) dan satu baris sokongan dari caption post itu, serta ajakan bertindak. Jangan letak caption penuh atau hashtag. ${TEXT_RULE}
Susun balasan kau begini: mulakan setiap post dengan baris === POST n === dan di bawahnya laluan penuh fail visual post itu. Jangan tulis apa-apa sebelum post pertama.`;
  }
  if (prev.format === 'skrip_video') {
    return `\n\nBrief skrip video: ikut BABAK dalam skrip mengikut urutan. VISUAL ialah apa yang ditunjuk di skrin, dan TEKS SKRIN ialah teks pada skrin (guna tepat seperti ditulis). SUARA hanya rujukan kecuali arahan pemilik minta suara. ${TEXT_RULE}`;
  }
  if (prev.format === 'iklan') {
    return `\n\nBrief iklan: letak TAJUK sebagai tajuk visual, TEKS UTAMA PENDEK sebagai baris sokongan, dan BUTANG sebagai ajakan bertindak. ${TEXT_RULE}`;
  }
  return `\n\nBrief teks visual${f && prev.format !== 'umum' ? ` (daripada ${f.name})` : ''}: letak pada visual satu tajuk ringkas (paling banyak 8 patah perkataan) dari ayat pembuka, satu baris sokongan, dan ajakan bertindak. Jangan letak caption penuh atau hashtag pada gambar. ${TEXT_RULE}`;
}
