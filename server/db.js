import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrateLibrary, makeLibrary } from './library.js';
import { migrateAb, makeAb } from './haq.js';
import { migratePosts, makePosts } from './poster.js';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      instruction TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      reply TEXT,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id INTEGER NOT NULL REFERENCES tasks(id),
      seq INTEGER NOT NULL,
      agent TEXT NOT NULL,
      task TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      output TEXT,
      error TEXT,
      started_at TEXT,
      finished_at TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      data TEXT NOT NULL,
      at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  // Lajur baharu untuk pangkalan data lama.
  const cols = db.prepare('PRAGMA table_info(tasks)').all().map(c => c.name);
  if (!cols.includes('summary')) db.exec('ALTER TABLE tasks ADD COLUMN summary TEXT');
  if (!cols.includes('plan')) db.exec('ALTER TABLE tasks ADD COLUMN plan TEXT');
  // Susulan: tugasan baharu yang menyambung tugasan lain. root_id = tugasan asal dalam rantaian.
  if (!cols.includes('parent_id')) db.exec('ALTER TABLE tasks ADD COLUMN parent_id INTEGER');
  if (!cols.includes('root_id')) db.exec('ALTER TABLE tasks ADD COLUMN root_id INTEGER');
  // Jenis tulisan untuk langkah Writer (formats.js).
  if (!db.prepare('PRAGMA table_info(steps)').all().some(c => c.name === 'format')) db.exec('ALTER TABLE steps ADD COLUMN format TEXT');
  // Versi Writer (JSON) dan versi yang dipilih pemilik.
  const scols = db.prepare('PRAGMA table_info(steps)').all().map(c => c.name);
  if (!scols.includes('variants')) db.exec('ALTER TABLE steps ADD COLUMN variants TEXT');
  if (!scols.includes('chosen')) db.exec('ALTER TABLE steps ADD COLUMN chosen INTEGER');
  migrateLibrary(db);
  migrateAb(db);
  migratePosts(db);
  // Tugasan yang tergantung masa server mati: tandakan gagal supaya tidak kekal "running".
  db.exec(`UPDATE tasks SET status='error', error='Server dimulakan semula semasa tugasan berjalan' WHERE status IN ('queued','planning','running','reviewing');
           UPDATE steps SET status='error', error='Server dimulakan semula' WHERE status IN ('queued','running');`);
  return db;
}

export function makeStore(db) {
  const q = {
    insTask: db.prepare('INSERT INTO tasks (instruction, parent_id, root_id) VALUES (?, ?, ?)'),
    chain: db.prepare('SELECT * FROM tasks WHERE (id=? OR root_id=?) AND id<? ORDER BY id'),
    setTask: db.prepare("UPDATE tasks SET status=?, reply=COALESCE(?, reply), summary=COALESCE(?, summary), error=?, updated_at=datetime('now') WHERE id=?"),
    getTask: db.prepare('SELECT * FROM tasks WHERE id=?'),
    savePlan: db.prepare("UPDATE tasks SET plan=?, updated_at=datetime('now') WHERE id=?"),
    byStatus: db.prepare('SELECT * FROM tasks WHERE status=? ORDER BY id'),
    listTasks: db.prepare('SELECT * FROM tasks ORDER BY id DESC LIMIT ?'),
    setVariants: db.prepare('UPDATE steps SET variants=? WHERE task_id=? AND seq=?'),
    chooseStep: db.prepare('UPDATE steps SET output=?, chosen=? WHERE task_id=? AND seq=?'),
    insStep: db.prepare('INSERT INTO steps (task_id, seq, agent, task, format) VALUES (?,?,?,?,?)'),
    startStep: db.prepare("UPDATE steps SET status='running', started_at=datetime('now') WHERE id=?"),
    endStep: db.prepare("UPDATE steps SET status=?, output=?, error=?, finished_at=datetime('now') WHERE id=?"),
    stepsOf: db.prepare('SELECT * FROM steps WHERE task_id=? ORDER BY seq'),
    insEvent: db.prepare('INSERT INTO events (type, data) VALUES (?, ?)'),
    recentEvents: db.prepare('SELECT * FROM events ORDER BY id DESC LIMIT ?'),
    doneCount: db.prepare("SELECT agent, COUNT(*) AS n FROM steps WHERE status='done' GROUP BY agent"),
    // Statistik untuk halaman detail agent.
    taskStats: db.prepare(`SELECT COUNT(*) AS total,
        SUM(status='done') AS done, SUM(status='error') AS error, SUM(status='awaiting') AS awaiting,
        SUM(summary IS NOT NULL) AS reviewed, SUM(parent_id IS NOT NULL) AS followups,
        SUM(date(created_at,'+8 hours')=date('now','+8 hours')) AS today,
        AVG(CASE WHEN status='done' THEN (julianday(updated_at)-julianday(created_at))*86400 END) AS avgSec
      FROM tasks`),
    redoCount: db.prepare("SELECT COUNT(*) AS n FROM steps WHERE task LIKE 'Pembetulan:%'"),
    rejectCount: db.prepare("SELECT COUNT(*) AS n FROM steps WHERE status='rejected'"),
    recentTasks: db.prepare('SELECT id, instruction, status, reply, summary, error, parent_id, created_at, updated_at FROM tasks ORDER BY id DESC LIMIT ?'),
    stepStats: db.prepare(`SELECT COUNT(*) AS total, SUM(status='done') AS done, SUM(status='error') AS error, SUM(status='rejected') AS rejected,
        SUM(task LIKE 'Pembetulan:%') AS redo,
        SUM(date(started_at,'+8 hours')=date('now','+8 hours')) AS today,
        AVG(CASE WHEN status='done' THEN (julianday(finished_at)-julianday(started_at))*86400 END) AS avgSec
      FROM steps WHERE agent=?`),
    recentSteps: db.prepare(`SELECT s.id, s.task_id, s.seq, s.task, s.status, substr(s.output,1,600) AS output, s.error, s.started_at, s.finished_at, t.instruction
      FROM steps s JOIN tasks t ON t.id=s.task_id WHERE s.agent=? ORDER BY s.id DESC LIMIT ?`),
    getSetting: db.prepare('SELECT value FROM settings WHERE key=?'),
    setSetting: db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')"),
  };
  return {
    lib: makeLibrary(db),
    ab: makeAb(db),
    posts: makePosts(db),
    createTask: (text, { parentId = null, rootId = null } = {}) => Number(q.insTask.run(text, parentId, rootId).lastInsertRowid),
    // Tugasan terdahulu dalam rantaian susulan yang sama, sebelum tugasan `beforeId`.
    chain: (rootId, beforeId) => q.chain.all(rootId, rootId, beforeId).map(t => ({ ...t, steps: q.stepsOf.all(t.id) })),
    setTask: (id, status, { reply = null, summary = null, error = null } = {}) => q.setTask.run(status, reply, summary, error, id),
    task: id => {
      const t = q.getTask.get(id);
      return t && { ...t, steps: q.stepsOf.all(id) };
    },
    savePlan: (id, plan) => q.savePlan.run(JSON.stringify(plan), id),
    tasksByStatus: status => q.byStatus.all(status).map(t => ({ ...t, steps: q.stepsOf.all(t.id) })),
    tasks: (limit = 50) => q.listTasks.all(limit).map(t => ({ ...t, steps: q.stepsOf.all(t.id) })),
    setVariants: (taskId, seq, variants) => q.setVariants.run(JSON.stringify(variants), taskId, seq),
    chooseStep: (taskId, seq, output, chosen) => q.chooseStep.run(output, chosen, taskId, seq),
    addStep: (taskId, seq, agent, task, format = null) => Number(q.insStep.run(taskId, seq, agent, task, format || null).lastInsertRowid),
    startStep: id => q.startStep.run(id),
    endStep: (id, status, { output = null, error = null } = {}) => q.endStep.run(status, output, error, id),
    logEvent: (type, data) => Number(q.insEvent.run(type, JSON.stringify(data)).lastInsertRowid),
    events: (limit = 60) => q.recentEvents.all(limit).map(e => ({ id: e.id, type: e.type, at: e.at, ...JSON.parse(e.data) })),
    doneCounts: () => Object.fromEntries(q.doneCount.all().map(r => [r.agent, r.n])),
    ceoDetail: (limit = 15) => {
      const st = q.taskStats.get();
      const stats = Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v == null ? 0 : (k === 'avgSec' ? Math.round(v) : Number(v))]));
      stats.redo = q.redoCount.get().n; stats.rejected = q.rejectCount.get().n;
      const recent = q.recentTasks.all(limit).map(t => ({ ...t, agents: q.stepsOf.all(t.id).map(s => s.agent) }));
      return { stats, recent };
    },
    agentDetail: (agent, limit = 15) => {
      const st = q.stepStats.get(agent);
      const stats = Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v == null ? 0 : (k === 'avgSec' ? Math.round(v) : Number(v))]));
      return { stats, recent: q.recentSteps.all(agent, limit) };
    },
    getSetting: key => { const r = q.getSetting.get(key); return r ? JSON.parse(r.value) : null; },
    setSetting: (key, value) => q.setSetting.run(key, JSON.stringify(value)),
  };
}
