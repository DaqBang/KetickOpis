// Jadual post Marketer (Haq). Pemilik lulus pakej (butang "Jadual post" atau WhatsApp "jadual 12"),
// kemudian sistem post sendiri ke Facebook, Instagram dan Threads pada masa JADUAL setiap pakej.
// Tiada apa dipost tanpa kelulusan itu. Post yang terlepas lebih 6 jam (tablet tidur) tidak dipost lewat.
import { parsePackages, PLATFORMS } from './marketer.js';
import { AUTOPOST, THREADS_MAX, threadsLength, resolveImages } from './meta.js';

export const LATE_MS = 6 * 3600 * 1000;
export const STATUSES = ['jadual', 'menghantar', 'dipost', 'gagal', 'terlepas', 'batal'];

export function migratePosts(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER,
    platform TEXT NOT NULL,
    caption TEXT NOT NULL,
    media TEXT,
    run_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'jadual',
    remote_id TEXT,
    permalink TEXT,
    error TEXT,
    insights TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    posted_at TEXT
  )`);
  // Server mati semasa menghantar: mungkin sudah keluar di platform. Jangan cuba sendiri (elak post berganda).
  db.exec("UPDATE posts SET status='gagal', error='Server dimulakan semula semasa menghantar. Semak di platform dahulu: kalau post belum keluar, tekan Cuba semula.' WHERE status='menghantar'");
}

// "2026-12-08 20:30" masa Malaysia kepada ISO UTC.
export function klToIso(s) {
  const m = String(s || '').trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[1]}T${m[2]}:${m[3]}:00+08:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
export function isoToKl(iso) {
  const d = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 16).replace('T', ' ');
}

const shape = r => (r ? { ...r, media: r.media ? JSON.parse(r.media) : [], insights: r.insights ? JSON.parse(r.insights) : null, at: isoToKl(r.run_at) } : r);

export function makePosts(db) {
  const q = {
    ins: db.prepare('INSERT INTO posts (task_id, platform, caption, media, run_at) VALUES (?,?,?,?,?)'),
    get: db.prepare('SELECT * FROM posts WHERE id=?'),
    due: db.prepare("SELECT * FROM posts WHERE status='jadual' AND run_at<=? ORDER BY run_at, id"),
    forTask: db.prepare('SELECT * FROM posts WHERE task_id=? ORDER BY id'),
    upcoming: db.prepare("SELECT * FROM posts WHERE status='jadual' ORDER BY run_at, id LIMIT ?"),
    recent: db.prepare("SELECT * FROM posts WHERE status='dipost' AND posted_at>=? ORDER BY posted_at"),
    cancelOpen: db.prepare("UPDATE posts SET status='batal' WHERE task_id=? AND platform=? AND status='jadual'"),
    set: db.prepare('UPDATE posts SET status=?, remote_id=?, permalink=?, error=?, posted_at=? WHERE id=?'),
    setInsights: db.prepare('UPDATE posts SET insights=? WHERE id=?'),
    requeue: db.prepare("UPDATE posts SET status='jadual', run_at=?, error=NULL WHERE id=?"),
  };
  return {
    add: (taskId, platform, caption, media, runAt) => Number(q.ins.run(taskId, platform, caption, JSON.stringify(media), runAt).lastInsertRowid),
    get: id => shape(q.get.get(Number(id))) || null,
    due: iso => q.due.all(iso).map(shape),
    forTask: id => q.forTask.all(id).map(shape),
    upcoming: (n = 20) => q.upcoming.all(n).map(shape),
    postedSince: iso => q.recent.all(iso).map(shape),
    cancelOpen: (taskId, platform) => q.cancelOpen.run(taskId, platform).changes,
    set: (id, status, { remoteId = null, permalink = null, error = null, postedAt = null } = {}) => q.set.run(status, remoteId, permalink, error, postedAt, id),
    setInsights: (id, data) => q.setInsights.run(JSON.stringify(data), id),
    requeue: (id, iso) => q.requeue.run(iso, id),
  };
}

// Pakej terakhir Marketer dalam tugasan.
export function packagesOf(task) {
  const s = [...(task?.steps || [])].reverse().find(x => x.agent === 'marketer' && x.status === 'done' && x.output);
  return s ? parsePackages(s.output) : null;
}

// "jadual 12", "jadual 12 B", "jadual 12 fb ig", "jadual 12 2026-12-08 20:30".
export function parseJadual(text) {
  const m = String(text).trim().match(/^jadual\s+#?(\d+)((?:\s+\S+)*)$/i);
  if (!m) return null;
  const rest = m[2].trim();
  const dt = rest.match(/(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/);
  const words = rest.replace(dt?.[0] || '', '').split(/\s+/).filter(Boolean).map(w => w.toLowerCase());
  const bad = words.filter(w => !/^[ab]$/.test(w) && !AUTOPOST.includes(w));
  return {
    taskId: Number(m[1]),
    version: words.find(w => /^[ab]$/.test(w))?.toUpperCase() || null,
    platforms: words.filter(w => AUTOPOST.includes(w)),
    at: dt ? `${dt[1]} ${dt[2].padStart(2, '0')}:${dt[3]}` : null,
    bad,
  };
}

const NAME = k => PLATFORMS[k]?.name || k;

export function createPoster({ store, meta, emit = () => {}, clock = () => new Date(), fileOpts } = {}) {
  let running = false;

  // Jadual pakej tugasan. Pulangkan { scheduled, skipped }. Jadual lama yang belum dipost untuk platform sama dibatalkan.
  function schedule(taskId, { platforms = [], version = null, at = null } = {}) {
    const t = store.task(Number(taskId));
    if (!t) throw Object.assign(new Error(`Tiada tugasan #${taskId}`), { code: 404 });
    const parts = packagesOf(t);
    if (!parts) throw new Error(`Tugasan #${t.id} tiada pakej post dari Marketer`);
    const now = clock().getTime();
    const forceAt = at ? klToIso(at) : null;
    if (at && !forceAt) throw new Error('Masa mesti YYYY-MM-DD HH:MM, contoh 2026-12-08 20:30');
    const hasAb = parts.sections.some(s => s.ab);
    const want = version || (hasAb ? 'A' : null);
    const scheduled = [], skipped = [], seen = new Set();
    for (const sec of parts.sections) {
      const k = sec.platform;
      if (hasAb && sec.ab !== want) continue;
      if (!k || !AUTOPOST.includes(k)) { skipped.push({ platform: sec.platformName, reason: 'salin dan post dengan tangan' }); continue; }
      if (platforms.length && !platforms.includes(k)) continue;
      if (seen.has(k)) continue;
      seen.add(k);
      try {
        const runAt = forceAt || klToIso(sec.jadual);
        if (!runAt) throw new Error('tiada JADUAL dalam pakej: beri masa, contoh "jadual ' + t.id + ' 2026-12-08 20:30"');
        if (new Date(runAt).getTime() < now - 5 * 60000) throw new Error(`masa ${isoToKl(runAt)} sudah lepas`);
        const media = (sec.visual || '').split(/\s*,\s*/).filter(Boolean);
        const imgs = resolveImages(media, fileOpts);
        if (k === 'ig' && !imgs.length) throw new Error('Instagram perlukan gambar');
        if (k === 'threads' && threadsLength(sec.text) > THREADS_MAX) throw new Error(`teks melebihi ${THREADS_MAX} aksara`);
        store.posts.cancelOpen(t.id, k);
        const id = store.posts.add(t.id, k, sec.text, imgs.map(f => f.real), runAt);
        scheduled.push({ id, platform: NAME(k), at: isoToKl(runAt) });
      } catch (e) { skipped.push({ platform: NAME(k), reason: e.message }); }
    }
    if (platforms.length) for (const k of platforms) if (!seen.has(k)) skipped.push({ platform: NAME(k), reason: 'tiada pakej untuk platform ini' });
    if (scheduled.length) emit('post', { status: 'jadual', taskId: t.id, posts: scheduled });
    return { taskId: t.id, scheduled, skipped, version: want };
  }

  function cancel(id) {
    const p = store.posts.get(id);
    if (!p) throw Object.assign(new Error(`Tiada post #${id}`), { code: 404 });
    if (p.status !== 'jadual') throw new Error(`Post #${id} tidak boleh dibatalkan (status: ${p.status})`);
    store.posts.set(p.id, 'batal');
    emit('post', { status: 'batal', id: p.id, taskId: p.task_id, platform: NAME(p.platform) });
    return store.posts.get(p.id);
  }

  // Cuba semula post yang gagal atau terlepas, sekarang.
  function retry(id) {
    const p = store.posts.get(id);
    if (!p) throw Object.assign(new Error(`Tiada post #${id}`), { code: 404 });
    if (p.status !== 'gagal' && p.status !== 'terlepas') throw new Error(`Post #${id} tidak perlu dicuba semula (status: ${p.status})`);
    store.posts.requeue(p.id, clock().toISOString());
    return store.posts.get(p.id);
  }

  // Draf pustaka yang diserah kepada Haq dalam tugasan ini: tanda dipost (log post).
  function markLibrary(taskId) {
    for (const it of store.lib.list({ kalendar: true, limit: 300 })) {
      if (it.haq_task === taskId && it.status !== 'dipost') store.lib.update(it.id, { status: 'dipost' });
    }
  }

  // Dipanggil setiap minit. Satu post pada satu masa, ikut urutan masa.
  async function tick() {
    if (running) return 0;
    running = true;
    let n = 0;
    try {
      try { await meta.refreshThreads(clock()); } catch (e) { emit('post', { status: 'amaran', error: 'Token Threads gagal diperbaharui: ' + e.message }); }
      const now = clock();
      for (const p of store.posts.due(now.toISOString())) {
        if (now - new Date(p.run_at) > LATE_MS) {
          store.posts.set(p.id, 'terlepas', { error: `Tablet tidak aktif pada ${p.at}. Post tidak dihantar lewat.` });
          emit('post', { status: 'terlepas', id: p.id, taskId: p.task_id, platform: NAME(p.platform), at: p.at });
          continue;
        }
        store.posts.set(p.id, 'menghantar');
        try {
          const r = await meta.publish(p.platform, { caption: p.caption, media: p.media });
          store.posts.set(p.id, 'dipost', { remoteId: r.id, permalink: r.permalink, postedAt: clock().toISOString() });
          if (p.task_id) markLibrary(p.task_id);
          emit('post', { status: 'dipost', id: p.id, taskId: p.task_id, platform: NAME(p.platform), permalink: r.permalink });
          n++;
        } catch (e) {
          store.posts.set(p.id, 'gagal', { error: e.message });
          emit('post', { status: 'gagal', id: p.id, taskId: p.task_id, platform: NAME(p.platform), error: e.message });
        }
      }
    } finally { running = false; }
    return n;
  }

  return { schedule, cancel, retry, tick };
}
