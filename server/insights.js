// Prestasi post (Meta Insights) dan laporan mingguan Marketer (Haq).
// Metrik reach/impressions lama Facebook dibuang oleh Meta pada 2026; guna metrik "media view" yang baharu.
// Setiap metrik diminta berasingan supaya satu metrik yang ditolak tidak menggagalkan yang lain.
import { PLATFORMS } from './marketer.js';
import { nowKL } from './haq.js';
import { isoToKl } from './poster.js';

export const INSIGHT_DAYS = 14;
export const REPORT_DAY = 1; // Isnin
export const REPORT_HM = '09:00';

// Nilai metrik dari jawapan /insights (values[] atau total_value).
export function metricValues(json) {
  const out = {};
  for (const d of json?.data || []) {
    const v = d.total_value?.value ?? d.values?.at(-1)?.value;
    if (typeof v === 'number') out[d.name] = v;
  }
  return out;
}

const pick = (o, ...keys) => { for (const k of keys) if (typeof o[k] === 'number') return o[k]; return null; };

async function metrics(get, id, names) {
  const out = {};
  for (const n of names) {
    try { Object.assign(out, metricValues(await get(`${id}/insights`, { params: { metric: n } }))); } catch {}
  }
  return out;
}

// Ambil prestasi satu post: { views, reach, likes, comments, shares, saves }.
export async function fetchInsights(meta, post) {
  const id = post.remote_id;
  if (!id) throw new Error('Post tiada ID platform');
  if (post.platform === 'fb') {
    const f = await meta.fb(id, { params: { fields: 'shares,comments.summary(true).limit(0),reactions.summary(true).limit(0)' } });
    const m = await metrics(meta.fb, id, ['post_media_view', 'post_total_media_view_unique']);
    return { views: pick(m, 'post_media_view'), reach: pick(m, 'post_total_media_view_unique'), likes: f.reactions?.summary?.total_count ?? null, comments: f.comments?.summary?.total_count ?? null, shares: f.shares?.count ?? 0, saves: null };
  }
  if (post.platform === 'ig') {
    const m = await metrics(meta.fb, id, ['views', 'reach', 'likes', 'comments', 'shares', 'saved']);
    if (m.likes == null || m.comments == null) {
      const f = await meta.fb(id, { params: { fields: 'like_count,comments_count' } }).catch(() => ({}));
      m.likes ??= f.like_count; m.comments ??= f.comments_count;
    }
    return { views: pick(m, 'views'), reach: pick(m, 'reach'), likes: pick(m, 'likes'), comments: pick(m, 'comments'), shares: pick(m, 'shares'), saves: pick(m, 'saved') };
  }
  if (post.platform === 'threads') {
    const m = await metrics(meta.th, id, ['views', 'likes', 'replies', 'reposts', 'quotes', 'shares']);
    const rq = (m.reposts ?? 0) + (m.quotes ?? 0) + (m.shares ?? 0);
    return { views: pick(m, 'views'), reach: null, likes: pick(m, 'likes'), comments: pick(m, 'replies'), shares: rq, saves: null };
  }
  throw new Error(`Platform ${post.platform} tiada Insights`);
}

const SYM = [['views', '👁'], ['reach', '👤'], ['likes', '❤'], ['comments', '💬'], ['shares', '🔁'], ['saves', '🔖']];
export const insightLine = i => (i ? SYM.filter(([k]) => typeof i[k] === 'number').map(([k, s]) => `${s} ${i[k]}`).join(' · ') : '');

// Skor kasar untuk susun post: interaksi lebih berat dari tontonan.
export const score = i => (i ? (i.likes || 0) + 3 * (i.comments || 0) + 4 * (i.shares || 0) + 3 * (i.saves || 0) + (i.views || 0) / 100 : 0);

// Arahan laporan. "[MOD: LAPORAN]" tukar format Marketer daripada pakej kepada laporan.
export function reportInstruction(posts, { from, to } = {}) {
  const rows = [...posts].sort((a, b) => score(b.insights) - score(a.insights)).map(p =>
    `- post #${p.id} · ${PLATFORMS[p.platform]?.name || p.platform} · ${isoToKl(p.posted_at || p.run_at)} · ${insightLine(p.insights) || 'tiada data'}\n  "${p.caption.split('\n').find(l => l.trim())?.slice(0, 120) || ''}"`);
  return `[MOD: LAPORAN]
Laporan prestasi media sosial ${from || ''}${to ? ' hingga ' + to : ''}. Rancang satu langkah marketer sahaja.
Data dari Meta Insights (disusun dari terbaik; 👁 tontonan, 👤 capaian, ❤ suka, 💬 komen, 🔁 kongsi, 🔖 simpan):
${rows.join('\n') || '- tiada post dalam tempoh ini'}`;
}

export function reportBlock() {
  return `\n\nIni LAPORAN, bukan pakej post. Jangan tulis PAKEJ. Tulis dalam bentuk ini:
RINGKASAN: <2 ayat: prestasi keseluruhan minggu ini>
TERBAIK: <post terbaik, angka, dan sebab ia menjadi (sudut, masa, visual, CTA)>
LEMAH: <post paling lemah dan sebab yang mungkin>
CORAK: <platform, hari dan masa, atau jenis post yang lebih baik>
CADANGAN: <3 tindakan konkrit untuk minggu depan, satu baris setiap satu>
Guna angka dari data sahaja: jangan reka angka. Kalau data sedikit atau kosong, katakan begitu dan beri cadangan umum yang berhati-hati.`;
}

// Mingguan: Isnin selepas 09:00, sekali seminggu, hanya kalau ada post dipost dalam 7 hari.
export function reportDue(lastSent, now = nowKL()) {
  const day = new Date(now.date + 'T00:00:00Z').getUTCDay();
  return day === REPORT_DAY && now.hm >= REPORT_HM && lastSent !== now.date;
}

export function createReporter({ store, office, meta, clock = () => new Date(), log = console } = {}) {
  // Kemas kini Insights post 14 hari terakhir. Pulangkan bilangan post yang dikemas kini.
  async function refresh() {
    const since = new Date(clock().getTime() - INSIGHT_DAYS * 86400000).toISOString();
    let n = 0;
    for (const p of store.posts.postedSince(since)) {
      try { store.posts.setInsights(p.id, { ...(await fetchInsights(meta, p)), at: clock().toISOString() }); n++; }
      catch (e) { log.error?.(`[insights] post #${p.id}: ${e.message}`); }
    }
    return n;
  }

  // Buat tugasan laporan 7 hari. Pulangkan tugasan atau null kalau tiada post.
  async function report({ force = false } = {}) {
    await refresh();
    const now = clock();
    const since = new Date(now.getTime() - 7 * 86400000);
    const posts = store.posts.postedSince(since.toISOString());
    if (!posts.length && !force) return null;
    return office.submit(reportInstruction(posts, { from: nowKL(since).date, to: nowKL(now).date }));
  }

  // Dipanggil setiap minit (dengan penjadual post).
  async function tick() {
    const now = nowKL(clock());
    if (!reportDue(store.getSetting('haq_laporan'), now)) return null;
    store.setSetting('haq_laporan', now.date);
    return report();
  }

  return { refresh, report, tick };
}
