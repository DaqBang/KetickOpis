// Pustaka: setiap hasil Writer (tulisan) dan Editor (poster, gambar, video) dari tugasan yang siap disimpan di sini.
// Kalendar kandungan: hasil jenis "kalendar" dipecah kepada satu item bagi setiap post, dengan tarikh dan platform.
// Item Editor menyimpan balasan Editor (laluan fail di dalamnya); fail dipaparkan semasa dibaca, jadi tiada salinan fail.
import { structure, parseCalendar, FORMATS } from './formats.js';
import { VISUALS } from './visuals.js';
import { extractFiles } from './files.js';

export const STATUSES = ['draf', 'dipost'];
const TEXT_MAX = 20000;

export function migrateLibrary(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS library (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER,
    format TEXT,
    platform TEXT,
    tarikh TEXT,
    visual TEXT,
    text TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draf',
    starred INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  // Pangkalan data lama: item sedia ada ialah tulisan Writer.
  const cols = db.prepare('PRAGMA table_info(library)').all().map(c => c.name);
  if (!cols.includes('agent')) db.exec("ALTER TABLE library ADD COLUMN agent TEXT NOT NULL DEFAULT 'writer'");
  // Fail visual (JSON: senarai laluan) yang dipasang pada draf Writer oleh Editor.
  if (!cols.includes('media')) db.exec('ALTER TABLE library ADD COLUMN media TEXT');
  // Log post: bila pemilik tanda "dipost". Tugasan Marketer yang sediakan pakej untuk draf ini.
  if (!cols.includes('posted_at')) db.exec('ALTER TABLE library ADD COLUMN posted_at TEXT');
  if (!cols.includes('haq_task')) db.exec('ALTER TABLE library ADD COLUMN haq_task INTEGER');
}

// Nama jenis (tulisan atau visual) untuk paparan.
export const kindName = it => (it.agent === 'editor' ? VISUALS[it.format]?.name || 'Visual' : FORMATS[it.format]?.name || 'Tulisan');

// Tarikh hari ini di Malaysia, YYYY-MM-DD.
export function today(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(d);
}
export function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const validDate = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));

// Penanda post dalam balasan Editor: "=== POST 3 ===".
const POST_RE = /^[ \t]*(?:#{1,4}[ \t]*)?(?:\*{1,2})?[ \t]*=*[ \t]*POST[ \t]*(\d+)\b.*$/i;
export const MAX_MEDIA = 6;
const shape = row => (row ? { ...row, media: row.media ? JSON.parse(row.media) : [] } : row);

export function makeLibrary(db) {
  const q = {
    setMedia: db.prepare('UPDATE library SET media=? WHERE id=?'),
    ins: db.prepare('INSERT INTO library (task_id, format, platform, tarikh, visual, text, agent) VALUES (?,?,?,?,?,?,?)'),
    dup: db.prepare('SELECT id FROM library WHERE text=? LIMIT 1'),
    get: db.prepare('SELECT * FROM library WHERE id=?'),
    del: db.prepare('DELETE FROM library WHERE id=?'),
    examples: db.prepare("SELECT * FROM library WHERE starred=1 AND agent='writer' AND format=? ORDER BY id DESC LIMIT ?"),
    upcoming: db.prepare("SELECT * FROM library WHERE tarikh BETWEEN ? AND ? AND status='draf' ORDER BY tarikh, id"),
    recent: db.prepare("SELECT * FROM library WHERE status='dipost' AND posted_at IS NOT NULL ORDER BY posted_at DESC, id DESC LIMIT ?"),
    setHaq: db.prepare('UPDATE library SET haq_task=? WHERE id=?'),
  };

  function add({ taskId = null, format = null, platform = null, tarikh = null, visual = null, text, agent = 'writer' }) {
    text = String(text || '').trim().slice(0, TEXT_MAX);
    if (!text || q.dup.get(text)) return null;
    return Number(q.ins.run(taskId, format, platform, validDate(tarikh) ? tarikh : null, visual, text, agent).lastInsertRowid);
  }

  // Simpan hasil satu langkah Editor, hanya kalau balasannya menyebut fail yang wujud dalam workspace.
  // Jenis visual tiada: simpan sebagai "visual" umum. Pulangkan id item yang baru disimpan.
  function addFromEditor(taskId, format, output, opts) {
    if (!extractFiles(output, opts).length) return [];
    return [add({ taskId, format: VISUALS[format] ? format : 'visual', text: output, agent: 'editor' })].filter(Boolean);
  }

  // Simpan hasil satu langkah Writer. Pulangkan id item yang baru disimpan.
  function addFromWriter(taskId, format, output) {
    if (format === 'kalendar') {
      const entries = parseCalendar(output);
      if (entries.length) return entries.map(e => add({ taskId, format, ...e })).filter(Boolean);
    }
    const st = structure(output, format);
    // Teks siap post kalau ia mengandungi semua bahagian; kalau tidak (iklan, skrip), simpan teks penuh.
    const text = st?.ready && st.sections.every(x => st.ready.includes(x.text)) ? st.ready : output;
    return [add({ taskId, format, text })].filter(Boolean);
  }

  function list({ q: search = '', format = '', starred = false, kalendar = false, agent = '', limit = 100 } = {}) {
    const where = [], args = [];
    if (agent) { where.push('agent=?'); args.push(String(agent)); }
    if (search) { where.push('text LIKE ?'); args.push(`%${String(search).slice(0, 100)}%`); }
    if (format) { where.push('format=?'); args.push(String(format)); }
    if (starred) where.push('starred=1');
    if (kalendar) where.push('tarikh IS NOT NULL');
    const order = kalendar ? 'tarikh, id' : 'id DESC';
    const sql = `SELECT * FROM library ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`;
    return db.prepare(sql).all(...args, Math.min(Number(limit) || 100, 300)).map(shape);
  }

  function update(id, input = {}) {
    const it = q.get.get(Number(id));
    if (!it) throw Object.assign(new Error('Tiada item itu dalam pustaka'), { code: 404 });
    const set = {};
    if (input.tarikh !== undefined) {
      if (input.tarikh !== null && input.tarikh !== '' && !validDate(input.tarikh)) throw new Error('Tarikh mesti YYYY-MM-DD');
      set.tarikh = input.tarikh || null;
    }
    if (input.status !== undefined) {
      if (!STATUSES.includes(input.status)) throw new Error('Status tidak sah');
      set.status = input.status;
      // Log post: masa pertama ditanda dipost. Kembali ke draf: log dibuang.
      if (input.status === 'dipost' && it.status !== 'dipost') set.posted_at = new Date().toISOString().slice(0, 19).replace('T', ' ');
      if (input.status === 'draf') set.posted_at = null;
    }
    if (input.starred !== undefined) set.starred = input.starred ? 1 : 0;
    if (input.text !== undefined) {
      const t = String(input.text).trim();
      if (!t) throw new Error('Teks kosong');
      if (t.length > TEXT_MAX) throw new Error(`Teks terlalu panjang (had ${TEXT_MAX} aksara)`);
      set.text = t;
    }
    const keys = Object.keys(set);
    if (keys.length) db.prepare(`UPDATE library SET ${keys.map(k => k + '=?').join(', ')} WHERE id=?`).run(...keys.map(k => set[k]), it.id);
    return shape(q.get.get(it.id));
  }

  // Pasang fail visual Editor pada draf Writer dari satu langkah (`ids`).
  // Kalendar: ikut penanda "=== POST n ===" dalam balasan Editor, atau ikut urutan kalau bilangan fail sama dengan bilangan post.
  // Lain-lain: satu draf menerima semua fail; beberapa draf hanya kalau bilangan fail sama (ikut urutan). Selain itu tiada apa dipasang.
  // Pulangkan bilangan draf yang dapat visual.
  function pairMedia(ids, output, opts) {
    const items = ids.map(id => q.get.get(Number(id))).filter(Boolean);
    if (!items.length) return 0;
    const all = extractFiles(output, opts);
    if (!all.length) return 0;
    const groups = items.map(() => []);
    const calendar = items.some(it => it.format === 'kalendar');
    let sections = null;
    if (calendar) {
      const found = [];
      let cur = null;
      for (const line of String(output).split(/\r?\n/)) {
        const m = line.match(POST_RE);
        if (m) { cur = { n: Number(m[1]), lines: [] }; found.push(cur); } else if (cur) cur.lines.push(line);
      }
      if (found.length) sections = found;
    }
    if (sections) {
      for (const sec of sections) if (groups[sec.n - 1]) groups[sec.n - 1].push(...extractFiles(sec.lines.join('\n'), opts));
    } else if (items.length === 1) groups[0].push(...all);
    else if (all.length === items.length) all.forEach((f, i) => groups[i].push(f));
    let n = 0;
    groups.forEach((g, i) => {
      const paths = [...new Set(g.map(f => f.path))].slice(0, MAX_MEDIA);
      if (!paths.length) return;
      q.setMedia.run(JSON.stringify(paths), items[i].id);
      n++;
    });
    return n;
  }

  function remove(id) {
    if (!q.del.run(Number(id)).changes) throw Object.assign(new Error('Tiada item itu dalam pustaka'), { code: 404 });
  }

  return {
    add, addFromWriter, addFromEditor, pairMedia, list, update, remove,
    get: id => shape(q.get.get(Number(id))) || null,
    examples: (format, n = 2) => (format ? q.examples.all(format, n) : []),
    upcoming: (days = 7, from = today()) => q.upcoming.all(from, addDays(from, days - 1)).map(shape),
    recentPosted: (n = 8) => q.recent.all(Math.min(Number(n) || 8, 50)).map(shape),
    setHaqTask: (ids, taskId) => { for (const id of ids) q.setHaq.run(taskId, Number(id)); },
  };
}

// "pustaka #12" dalam arahan: lampirkan teks item itu supaya CEO dan agent guna sebagai asas.
export function refsBlock(lib, instruction) {
  const ids = [...new Set([...String(instruction).matchAll(/pustaka\s*#?(\d+)/gi)].map(m => Number(m[1])))].slice(0, 3);
  const items = ids.map(id => lib.get(id)).filter(Boolean);
  if (!items.length) return '';
  return '\n\nRujukan dari Pustaka (guna sebagai asas):\n' + items.map(it =>
    `#${it.id} (${kindName(it)}${it.agent === 'editor' ? ', fail visual: laluan fail ada dalam teks' : ''}):\n"""\n${it.text.slice(0, 3000)}\n"""${it.media?.length ? `\nVisual terpasang pada draf ini: ${it.media.join(', ')}` : ''}`).join('\n');
}
