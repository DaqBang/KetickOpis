// Pustaka tulisan: setiap hasil Writer dari tugasan yang siap disimpan di sini.
// Kalendar kandungan: hasil jenis "kalendar" dipecah kepada satu item bagi setiap post, dengan tarikh dan platform.
import { structure, parseCalendar, FORMATS } from './formats.js';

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
}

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

export function makeLibrary(db) {
  const q = {
    ins: db.prepare('INSERT INTO library (task_id, format, platform, tarikh, visual, text) VALUES (?,?,?,?,?,?)'),
    dup: db.prepare('SELECT id FROM library WHERE text=? LIMIT 1'),
    get: db.prepare('SELECT * FROM library WHERE id=?'),
    del: db.prepare('DELETE FROM library WHERE id=?'),
    examples: db.prepare('SELECT * FROM library WHERE starred=1 AND format=? ORDER BY id DESC LIMIT ?'),
    upcoming: db.prepare("SELECT * FROM library WHERE tarikh BETWEEN ? AND ? AND status='draf' ORDER BY tarikh, id"),
  };

  function add({ taskId = null, format = null, platform = null, tarikh = null, visual = null, text }) {
    text = String(text || '').trim().slice(0, TEXT_MAX);
    if (!text || q.dup.get(text)) return null;
    return Number(q.ins.run(taskId, format, platform, validDate(tarikh) ? tarikh : null, visual, text).lastInsertRowid);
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

  function list({ q: search = '', format = '', starred = false, kalendar = false, limit = 100 } = {}) {
    const where = [], args = [];
    if (search) { where.push('text LIKE ?'); args.push(`%${String(search).slice(0, 100)}%`); }
    if (format) { where.push('format=?'); args.push(String(format)); }
    if (starred) where.push('starred=1');
    if (kalendar) where.push('tarikh IS NOT NULL');
    const order = kalendar ? 'tarikh, id' : 'id DESC';
    const sql = `SELECT * FROM library ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`;
    return db.prepare(sql).all(...args, Math.min(Number(limit) || 100, 300));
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
    return q.get.get(it.id);
  }

  function remove(id) {
    if (!q.del.run(Number(id)).changes) throw Object.assign(new Error('Tiada item itu dalam pustaka'), { code: 404 });
  }

  return {
    add, addFromWriter, list, update, remove,
    get: id => q.get.get(Number(id)) || null,
    examples: (format, n = 2) => (format ? q.examples.all(format, n) : []),
    upcoming: (days = 7, from = today()) => q.upcoming.all(from, addDays(from, days - 1)),
  };
}

// "pustaka #12" dalam arahan: lampirkan teks item itu supaya CEO dan agent guna sebagai asas.
export function refsBlock(lib, instruction) {
  const ids = [...new Set([...String(instruction).matchAll(/pustaka\s*#?(\d+)/gi)].map(m => Number(m[1])))].slice(0, 3);
  const items = ids.map(id => lib.get(id)).filter(Boolean);
  if (!items.length) return '';
  return '\n\nRujukan dari Pustaka (guna sebagai asas):\n' + items.map(it =>
    `#${it.id} (${FORMATS[it.format]?.name || 'Tulisan'}):\n"""\n${it.text.slice(0, 3000)}\n"""`).join('\n');
}
