// Sambungan Meta untuk Marketer (Haq): post ke Facebook Page, Instagram Business dan Threads, dan baca Insights.
// Token disimpan dalam SQLite (kunci 'meta') dan tidak pernah dihantar penuh ke PWA.
// Instagram dan Threads ambil gambar dari URL awam. Tablet tiada URL awam, jadi gambar dimuat naik dahulu ke
// Facebook Page sebagai foto tidak diterbitkan (published=false), kemudian URL CDN Facebook itu diguna.
import { readFileSync } from 'node:fs';
import { resolveAllowed } from './files.js';

export const GRAPH_VERSION = 'v25.0';
export const META_DEFAULTS = { pageId: '', pageToken: '', igId: '', threadsId: '', threadsToken: '', version: GRAPH_VERSION, threadsRefreshed: '' };
export const AUTOPOST = ['fb', 'ig', 'threads'];
export const THREADS_MAX = 500;
const ID = /^\d{5,25}$/;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export function loadMeta(store) {
  const s = store.getSetting('meta') || {};
  const m = { ...META_DEFAULTS };
  for (const k of Object.keys(META_DEFAULTS)) if (typeof s[k] === 'string') m[k] = s[k];
  if (!/^v\d{2}\.0$/.test(m.version)) m.version = GRAPH_VERSION;
  return m;
}

// Token: tiada dalam input = kekal; '' = padam; teks baharu = ganti.
export function saveMeta(store, input = {}) {
  const cur = loadMeta(store);
  const m = { ...cur };
  for (const k of ['pageId', 'igId', 'threadsId']) {
    if (input[k] === undefined) continue;
    const v = String(input[k] ?? '').trim();
    if (v && !ID.test(v)) throw new Error(`${k}: mesti nombor ID (5 hingga 25 digit)`);
    m[k] = v;
  }
  for (const k of ['pageToken', 'threadsToken']) {
    if (input[k] === undefined) continue;
    const v = String(input[k] ?? '').trim();
    if (v && (v.length < 20 || v.length > 1000 || /\s/.test(v))) throw new Error(`${k}: token tidak sah`);
    m[k] = v;
    if (k === 'threadsToken') m.threadsRefreshed = v ? new Date().toISOString() : '';
  }
  if (input.version !== undefined) {
    const v = String(input.version || GRAPH_VERSION).trim();
    if (!/^v\d{2}\.0$/.test(v)) throw new Error('Versi Graph API mesti seperti v25.0');
    m.version = v;
  }
  store.setSetting('meta', m);
  return loadMeta(store);
}

const mask = t => (t ? '••••' + t.slice(-4) : '');
// Untuk PWA: tiada token penuh.
export function publicMeta(m) {
  return {
    pageId: m.pageId, igId: m.igId, threadsId: m.threadsId, version: m.version,
    pageToken: mask(m.pageToken), threadsToken: mask(m.threadsToken),
    ready: { fb: Boolean(m.pageId && m.pageToken), ig: Boolean(m.igId && m.pageId && m.pageToken), threads: Boolean(m.threadsId && m.threadsToken) },
  };
}

// Had aksara Threads: emoji dikira ikut bilangan bait UTF-8.
export function threadsLength(text) {
  let n = 0;
  for (const ch of String(text)) n += ch.codePointAt(0) < 0x2000 ? 1 : Buffer.byteLength(ch);
  return n;
}

// Gambar untuk post: laluan yang dibenarkan (workspace OpenClaw), wujud, dan jenis gambar.
export function resolveImages(paths, opts) {
  const out = [];
  for (const p of paths) {
    const f = resolveAllowed(p, opts);
    if (!f) throw new Error(`Fail visual tiada atau tidak dibenarkan: ${p}`);
    if (f.kind === 'video') throw new Error(`Video belum disokong untuk auto-post: ${f.name}`);
    if (!IMAGE_TYPES.includes(f.type)) throw new Error(`Bukan gambar (png, jpg, webp): ${f.name}`);
    out.push(f);
  }
  return out;
}

function metaError(e, status) {
  if (!e) return `HTTP ${status}`;
  const hint = e.code === 190 ? ' Token tamat atau dibatalkan: masukkan token baharu di Tetapan Marketer > Sambungan Meta.'
    : e.code === 10 || e.code === 200 || e.code === 3 ? ' Token tiada permission yang diperlukan.'
    : e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613 ? ' Had kadar Meta: cuba lagi kemudian.' : '';
  return `Meta: ${e.error_user_msg || e.message || 'ralat'} (kod ${e.code ?? status}${e.error_subcode ? '/' + e.error_subcode : ''}).${hint}`;
}

export function createMeta({ store, fetchFn = (...a) => fetch(...a), sleep = ms => new Promise(r => setTimeout(r, ms)), fileOpts } = {}) {
  const cfg = () => loadMeta(store);

  async function call(base, path, { method = 'GET', params = {}, form = null, token }) {
    if (!token) throw new Error('Token Meta belum diisi (Tetapan Marketer > Sambungan Meta)');
    const url = new URL(`${base}/${path}`);
    let body;
    if (method === 'GET') {
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
      url.searchParams.set('access_token', token);
    } else if (form) {
      form.append('access_token', token);
      body = form;
    } else {
      body = new URLSearchParams({ ...params, access_token: token });
    }
    let r;
    try { r = await fetchFn(url, { method, body, signal: AbortSignal.timeout(120000) }); }
    catch (e) { throw new Error(`Tak dapat hubungi Meta (${e.cause?.code || e.name || e.message}). Semak internet tablet.`); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(metaError(j.error, r.status));
    return j;
  }
  const fb = (path, o = {}) => { const m = cfg(); return call(`https://graph.facebook.com/${m.version}`, path, { ...o, token: o.token ?? m.pageToken }); };
  const th = (path, o = {}) => call('https://graph.threads.net/v1.0', path, { ...o, token: cfg().threadsToken });

  // Foto ke Page. published=false: tidak muncul di Page; untuk attached_media atau URL CDN.
  async function uploadPhoto(f, { published = false, message } = {}) {
    const m = cfg();
    if (!m.pageId || !m.pageToken) throw new Error('Facebook Page belum disambung: gambar perlu dimuat naik melalui Page dahulu');
    const form = new FormData();
    form.append('source', new Blob([readFileSync(f.real)], { type: f.type }), f.name);
    form.append('published', String(published));
    if (!published) form.append('temporary', 'true');
    if (message) form.append('message', message);
    return fb(`${m.pageId}/photos`, { method: 'POST', form });
  }
  async function cdnUrl(f) {
    const { id } = await uploadPhoto(f);
    const j = await fb(id, { params: { fields: 'images' } });
    const src = j.images?.[0]?.source;
    if (!src) throw new Error('Meta tidak beri URL gambar');
    return src;
  }

  async function postFacebook({ caption, images }) {
    const m = cfg();
    if (!m.pageId || !m.pageToken) throw new Error('Facebook Page belum disambung');
    let postId;
    if (images.length === 1) {
      const j = await uploadPhoto(images[0], { published: true, message: caption });
      postId = j.post_id || j.id;
    } else {
      const params = { message: caption };
      if (images.length) {
        for (const [i, f] of images.entries()) params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: (await uploadPhoto(f)).id });
      }
      postId = (await fb(`${m.pageId}/feed`, { method: 'POST', params })).id;
    }
    const p = await fb(postId, { params: { fields: 'permalink_url' } }).catch(() => ({}));
    return { id: postId, permalink: p.permalink_url || null };
  }

  // Tunggu bekas media siap (Instagram: status_code, Threads: status).
  async function waitReady(get, field, tries = 10) {
    for (let i = 0; i < tries; i++) {
      const j = await get();
      const s = j[field];
      if (s === 'FINISHED' || s === 'PUBLISHED') return;
      if (s === 'ERROR' || s === 'EXPIRED') throw new Error(`Meta tolak media: ${j.error_message || j.status || s}`);
      await sleep(3000);
    }
    throw new Error('Media belum siap diproses oleh Meta selepas 30 saat');
  }

  async function postInstagram({ caption, images }) {
    const m = cfg();
    if (!m.igId) throw new Error('Instagram belum disambung (ID akaun Instagram kosong)');
    if (!images.length) throw new Error('Instagram perlukan sekurang-kurangnya satu gambar');
    if (images.length > 10) throw new Error('Instagram: paling banyak 10 gambar');
    const urls = [];
    for (const f of images) urls.push(await cdnUrl(f));
    let creation;
    if (urls.length === 1) {
      creation = (await fb(`${m.igId}/media`, { method: 'POST', params: { image_url: urls[0], caption } })).id;
    } else {
      const kids = [];
      for (const u of urls) kids.push((await fb(`${m.igId}/media`, { method: 'POST', params: { image_url: u, is_carousel_item: 'true' } })).id);
      creation = (await fb(`${m.igId}/media`, { method: 'POST', params: { media_type: 'CAROUSEL', children: kids.join(','), caption } })).id;
    }
    await waitReady(() => fb(creation, { params: { fields: 'status_code' } }), 'status_code');
    const { id } = await fb(`${m.igId}/media_publish`, { method: 'POST', params: { creation_id: creation } });
    const p = await fb(id, { params: { fields: 'permalink' } }).catch(() => ({}));
    return { id, permalink: p.permalink || null };
  }

  async function postThreads({ caption, images }) {
    const m = cfg();
    if (!m.threadsId || !m.threadsToken) throw new Error('Threads belum disambung');
    if (threadsLength(caption) > THREADS_MAX) throw new Error(`Threads: teks melebihi ${THREADS_MAX} aksara`);
    const urls = [];
    for (const f of images) urls.push(await cdnUrl(f));
    let creation;
    if (!urls.length) creation = (await th(`${m.threadsId}/threads`, { method: 'POST', params: { media_type: 'TEXT', text: caption } })).id;
    else if (urls.length === 1) creation = (await th(`${m.threadsId}/threads`, { method: 'POST', params: { media_type: 'IMAGE', image_url: urls[0], text: caption } })).id;
    else {
      const kids = [];
      for (const u of urls.slice(0, 20)) kids.push((await th(`${m.threadsId}/threads`, { method: 'POST', params: { media_type: 'IMAGE', image_url: u, is_carousel_item: 'true' } })).id);
      creation = (await th(`${m.threadsId}/threads`, { method: 'POST', params: { media_type: 'CAROUSEL', children: kids.join(','), text: caption } })).id;
    }
    await waitReady(() => th(creation, { params: { fields: 'status,error_message' } }), 'status');
    const { id } = await th(`${m.threadsId}/threads_publish`, { method: 'POST', params: { creation_id: creation } });
    const p = await th(id, { params: { fields: 'permalink' } }).catch(() => ({}));
    return { id, permalink: p.permalink || null };
  }

  const publishers = { fb: postFacebook, ig: postInstagram, threads: postThreads };
  async function publish(platform, { caption, media = [] }) {
    const fn = publishers[platform];
    if (!fn) throw new Error(`Platform ${platform} tidak boleh auto-post`);
    return fn({ caption, images: resolveImages(media, fileOpts) });
  }

  // Uji sambungan: nama Page, nama pengguna Instagram dan Threads.
  async function test() {
    const m = cfg(), out = {};
    const tryIt = async (k, fn) => { try { out[k] = { ok: true, ...(await fn()) }; } catch (e) { out[k] = { ok: false, error: e.message }; } };
    if (m.pageId && m.pageToken) await tryIt('fb', async () => ({ name: (await fb(m.pageId, { params: { fields: 'name' } })).name }));
    if (m.igId && m.pageToken) await tryIt('ig', async () => ({ name: '@' + (await fb(m.igId, { params: { fields: 'username' } })).username }));
    if (m.threadsId && m.threadsToken) await tryIt('threads', async () => ({ name: '@' + (await th('me', { params: { fields: 'username' } })).username }));
    return out;
  }

  // ID Instagram Business yang dipautkan ke Page.
  async function findInstagram() {
    const m = cfg();
    if (!m.pageId || !m.pageToken) throw new Error('Isi Page ID dan token Page dahulu');
    const id = (await fb(m.pageId, { params: { fields: 'instagram_business_account' } })).instagram_business_account?.id;
    if (!id) throw new Error('Page ini belum dipautkan ke akaun Instagram Business atau Creator');
    return id;
  }

  // Token Threads tahan 60 hari. Diperbaharui sendiri seminggu sekali.
  async function refreshThreads(now = new Date()) {
    const m = cfg();
    if (!m.threadsToken) return false;
    if (m.threadsRefreshed && now - new Date(m.threadsRefreshed) < 7 * 86400000) return false;
    const r = await fetchFn(new URL(`https://graph.threads.net/refresh_access_token?grant_type=th_refresh_token&access_token=${encodeURIComponent(m.threadsToken)}`), { signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(metaError(j.error, r.status));
    store.setSetting('meta', { ...loadMeta(store), threadsToken: j.access_token, threadsRefreshed: now.toISOString() });
    return true;
  }

  return { publish, test, findInstagram, refreshThreads, fb, th };
}
