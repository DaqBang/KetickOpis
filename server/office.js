import { upcomingEvents, nowKL } from './haq.js';
// "2026-12-07 (Isnin) 12:30": supaya Marketer boleh tulis JADUAL yang betul.
const HARI = ['Ahad', 'Isnin', 'Selasa', 'Rabu', 'Khamis', 'Jumaat', 'Sabtu'];
const nowLabel = (d = new Date()) => { const n = nowKL(d); return `${n.date} (${HARI[new Date(n.date + 'T00:00:00Z').getUTCDay()]}) ${n.hm}`; };
import { EventEmitter } from 'node:events';
import { AGENTS, WORKERS, ceoPrompt, workerPrompt, reviewPrompt, redoPrompt, fallbackPlan } from './agents.js';
import { pickJsonObject } from './openclaw.js';
import { loadSettings } from './settings.js';
import { splitVariants } from './writer.js';
import { editorVariants } from './editor.js';
import { refsBlock, today } from './library.js';
import { classify } from './recovery.js';
import { detectFormat, validFormat, stepKey } from './formats.js';
import { detectVisual, validVisual } from './visuals.js';

// Pejabat: satu barisan tugasan. CEO rancang, kemudian agent bekerja ikut urutan.
// `retryDelays`: jarak antara cubaan (ms). Ralat had penggunaan tunggu 4 kali lebih lama.
export function createOffice({ store, runAgent: callAgent, retryDelays = [15000, 60000, 120000] }) {
  const bus = new EventEmitter();
  const state = Object.fromEntries(AGENTS.map(a => [a.id, { status: 'idle', taskId: null, detail: '' }]));
  const queue = [];
  let busy = false;

  function emit(type, data) {
    const id = store.logEvent(type, data);
    bus.emit('event', { id, type, at: new Date().toISOString(), ...data });
  }
  function setAgent(agent, status, taskId = null, detail = '') {
    state[agent] = { status, taskId, detail };
    emit('agent', { agent, status, taskId, detail });
  }

  // `parentId`: susulan kepada tugasan yang sudah siap atau gagal. CEO dapat konteks tugasan itu.
  function submit(instruction, { parentId = null } = {}) {
    const text = String(instruction || '').trim();
    if (!text) throw new Error('Arahan kosong');
    if (text.length > 4000) throw new Error('Arahan terlalu panjang (had 4000 aksara)');
    let link = {};
    if (parentId != null) {
      const p = store.task(Number(parentId));
      if (!p) throw new Error(`Tiada tugasan #${parentId}`);
      if (p.status !== 'done' && p.status !== 'error') throw new Error(`Tugasan #${p.id} belum selesai. Tunggu ia siap dulu.`);
      link = { parentId: p.id, rootId: p.root_id || p.id };
    }
    const id = store.createTask(text, link);
    emit('task', { taskId: id, status: 'queued', instruction: text, parentId: link.parentId || null });
    queue.push(id);
    pump();
    return store.task(id);
  }

  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (queue.length) await runTask(queue.shift());
    } finally { busy = false; }
  }

  // Pelan disimpan dalam tasks.plan supaya tugasan yang menunggu kelulusan boleh disambung,
  // walaupun server dihidupkan semula. Setiap langkah: { agent, task, format?, output?, decision?, note?, variants?, chosen?, seq? }.
  const pending = s => s.output === undefined && s.decision !== 'rejected';
  // Langkah Writer yang sudah siap tetapi menunggu pemilik pilih versi.
  const choosing = s => s.output === undefined && Array.isArray(s.variants);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // Panggil agent dengan cubaan semula automatik untuk ralat sementara.
  let retries = 2;
  async function runAgent(agent, prompt, opts, info = {}) {
    for (let attempt = 0; ; attempt++) {
      try { return await callAgent(agent, prompt, opts); }
      catch (e) {
        const c = classify(e, agent);
        if (!c.retry || attempt >= retries) throw Object.assign(e, { hint: c.hint, kind: c.kind });
        const wait = (retryDelays[Math.min(attempt, retryDelays.length - 1)] || 0) * (c.slow ? 4 : 1);
        emit('retry', { taskId: info.taskId ?? null, agent, attempt: attempt + 1, of: retries, error: e.message.slice(0, 300), kind: c.kind, waitSec: Math.round(wait / 1000) });
        await sleep(wait);
      }
    }
  }
  function inputFor(plan, i) {
    for (let j = i - 1; j >= 0; j--) if (plan.steps[j].output !== undefined) return { agent: plan.steps[j].agent, output: plan.steps[j].output, format: plan.steps[j].format };
    return null;
  }

  // Hasil Writer terdekat sebelum langkah i: Marketer dan Blaster perlukannya walaupun Editor ada di tengah.
  function writerFor(plan, i) {
    for (let j = i - 1; j >= 0; j--) if (plan.steps[j].agent === 'writer' && plan.steps[j].output !== undefined) return { agent: 'writer', output: plan.steps[j].output, format: plan.steps[j].format };
    return null;
  }

  async function runTask(id) {
    const t = store.task(id);
    // "pustaka #12" dalam arahan: teks item itu dilampirkan untuk CEO dan semua agent.
    const instruction = t.instruction + refsBlock(store.lib, t.instruction);
    // Satu sesi OpenClaw bagi setiap rantaian susulan, supaya agent ingat kerja sebelumnya.
    const sk = `task-${t.root_id || t.id}`;
    const ctx = followupContext(t);
    // Baca tetapan sekali bagi setiap tugasan: suntingan baharu terpakai pada tugasan seterusnya.
    const settings = loadSettings(store);
    retries = settings.recovery.retries;
    const gated = new Set(settings.approval.agents);
    let seq = t.steps.reduce((n, s) => Math.max(n, s.seq), 0);
    try {
      let plan = t.plan ? JSON.parse(t.plan) : null;
      if (!plan) {
        store.setTask(id, 'planning');
        emit('task', { taskId: id, status: 'planning' });
        setAgent('ceo', 'working', id, 'Merancang tugasan');
        const p = await planWith(id, instruction, settings, sk, ctx);
        setAgent('ceo', 'idle');
        plan = { steps: p.steps.map(s => ({ agent: s.agent, task: s.task, ...(s.format ? { format: s.format } : {}) })) };
        store.savePlan(id, plan);
        store.setTask(id, 'running', { reply: p.reply });
        emit('task', { taskId: id, status: 'running', reply: p.reply, agents: plan.steps.map(s => s.agent) });
      } else {
        store.setTask(id, 'running');
        emit('task', { taskId: id, status: 'running', resumed: true, agents: plan.steps.filter(pending).map(s => s.agent) });
      }

      // Jalankan setiap langkah ikut urutan. Langkah untuk agent yang perlu kelulusan berhenti dulu.
      for (let i = 0; i < plan.steps.length; i++) {
        const s = plan.steps[i];
        if (!pending(s)) continue;
        if (s.variants) { store.setTask(id, 'awaiting'); return; } // masih menunggu pilihan versi
        if (gated.has(s.agent) && s.decision !== 'approved') {
          store.setTask(id, 'awaiting');
          const prev = inputFor(plan, i);
          emit('task', { taskId: id, status: 'awaiting', step: i + 1, agent: s.agent, task: s.task, preview: prev && { agent: prev.agent, output: prev.output.slice(0, 3000) } });
          return; // tugasan seterusnya dalam barisan terus berjalan
        }
        const input = inputFor(plan, i);
        const task = s.note ? `${s.task}\nCatatan pemilik semasa lulus: ${s.note}` : s.task;
        // Writer: contoh tulisan berbintang dari Pustaka untuk jenis yang sama, dan tarikh hari ini untuk kalendar.
        // Marketer: post terkini dari log supaya tidak berulang.
        const extra = s.agent === 'writer' ? { examples: store.lib.examples(s.format, 2).map(x => x.text), today: today() }
          : s.agent === 'marketer' ? { recent: store.lib.recentPosted(8), abResults: store.ab.recent(5), now: nowLabel() } : {};
        // Acara akan datang (kempen bermusim) sebagai sudut post.
        if (s.agent === 'marketer' || (s.agent === 'writer' && s.format === 'kalendar')) extra.events = upcomingEvents(settings.marketer.kempen);
        const afterCalendar = input?.agent === 'writer' && input.format === 'kalendar';
        const out = await runStep(id, ++seq, s.agent, task, workerPrompt({ ...s, task, ...extra, writer: writerFor(plan, i), afterCalendar }, instruction, input, settings, ctx?.latest[stepKey(s)] ?? (s.agent === 'writer' ? undefined : ctx?.latest[s.agent])), input?.agent || 'ceo', sk, s.format);
        // Writer atau Editor beri beberapa versi: berhenti dan tunggu pemilik pilih satu.
        const wantsVersions = s.agent === 'writer' ? s.format !== 'kalendar' && settings.writer.variasi > 1
          : s.agent === 'editor' && editorVariants({ ...s, afterCalendar }, settings.editor);
        const vs = wantsVersions ? splitVariants(out) : [];
        if (vs.length) {
          s.variants = vs; s.seq = seq;
          store.setVariants(id, seq, vs);
          store.savePlan(id, plan);
          store.setTask(id, 'awaiting');
          emit('task', { taskId: id, status: 'awaiting', choose: true, step: i + 1, agent: s.agent, format: s.format, variants: vs });
          return;
        }
        s.output = out;
        store.savePlan(id, plan);
      }

      // CEO semak hasil. Kalau ada yang perlu dibaiki, agent itu buat semula, kemudian CEO semak sekali lagi.
      // Agent yang perlu kelulusan tidak dibuat semula tanpa kelulusan baharu.
      const idx = plan.steps.map((s, i) => i).filter(i => plan.steps[i].output !== undefined);
      const results = idx.map(i => plan.steps[i]);
      let summary = null;
      if (results.length && settings.review.enabled) {
        for (let round = 0; ; round++) {
          const canRedo = round < settings.review.maxRounds;
          const r = await reviewWith(id, instruction, results, settings, canRedo, plan.steps.filter(s => s.decision === 'rejected'), sk, ctx);
          summary = r.summary;
          const redo = r.redo.filter(f => !gated.has(results[f.index].agent));
          if (!canRedo || !redo.length) break;
          for (const fix of redo) {
            const s = results[fix.index];
            s.output = await runStep(id, ++seq, s.agent, 'Pembetulan: ' + fix.feedback,
              redoPrompt(s, instruction, inputFor(plan, idx[fix.index]), fix.feedback, settings), 'ceo', sk, s.format);
            store.savePlan(id, plan);
          }
        }
      }
      const last = results.at(-1)?.agent || 'ceo';
      // Simpan hasil Writer dan Editor ke Pustaka (kalendar: satu item bagi setiap post). Gagal simpan tidak gagalkan tugasan.
      // Editor yang menerima hasil Writer terus (writer, editor): fail visualnya dipasang pada draf Writer itu.
      const savedW = [], savedE = [], idsAt = new Map();
      let paired = 0;
      plan.steps.forEach((r, i) => {
        if (r.output === undefined) return;
        try {
          if (r.agent === 'writer') { const ids = store.lib.addFromWriter(id, r.format, r.output); idsAt.set(i, ids); savedW.push(...ids); }
          if (r.agent === 'editor') {
            savedE.push(...store.lib.addFromEditor(id, r.format, r.output));
            const j = plan.steps.findLastIndex((x, k) => k < i && x.output !== undefined);
            if (j >= 0 && plan.steps[j].agent === 'writer' && idsAt.get(j)?.length) paired += store.lib.pairMedia(idsAt.get(j), r.output);
          }
        } catch (e) { console.error('[pustaka]', e.message); }
      });
      if (savedW.length) emit('library', { taskId: id, ids: savedW, agent: 'writer' });
      if (savedE.length || paired) emit('library', { taskId: id, ids: savedE, agent: 'editor', paired });
      store.setTask(id, 'done', { summary });
      emit('task', { taskId: id, status: 'done', last, summary });
    } catch (e) {
      if (state.ceo.taskId === id) setAgent('ceo', 'idle');
      const msg = e.hint ? `${e.message}\n\nNasihat: ${e.hint}` : e.message;
      store.setTask(id, 'error', { error: msg });
      emit('task', { taskId: id, status: 'error', error: msg, kind: e.kind || 'other' });
    }
  }

  // Cuba semula tugasan yang gagal. Langkah yang sudah siap tidak diulang; sambung dari langkah yang gagal.
  function retry(id) {
    const t = store.task(Number(id));
    if (!t) throw new Error(`Tiada tugasan #${id}`);
    if (t.status !== 'error') throw new Error(`Tugasan #${t.id} tidak gagal, tiada apa untuk dicuba semula`);
    store.setTask(t.id, 'queued');
    emit('task', { taskId: t.id, status: 'queued', instruction: t.instruction, retry: true });
    queue.push(t.id);
    pump();
    return store.task(t.id);
  }

  // Pemilik lulus atau tolak langkah yang sedang menunggu. Tugasan disambung semula dalam barisan.
  function decide(id, approve, note = '') {
    const t = store.task(Number(id));
    if (!t || t.status !== 'awaiting' || !t.plan) throw new Error(`Tugasan #${id} tidak menunggu kelulusan`);
    const plan = JSON.parse(t.plan);
    if (plan.steps.some(choosing)) throw new Error(`Tugasan #${t.id} menunggu kau pilih versi Writer dulu`);
    const s = plan.steps.find(x => pending(x) && x.decision !== 'approved');
    if (!s) throw new Error(`Tugasan #${id} tidak menunggu kelulusan`);
    note = String(note || '').trim().slice(0, 1000);
    s.decision = approve ? 'approved' : 'rejected';
    if (note) s.note = note;
    if (!approve) {
      const seq = t.steps.reduce((n, x) => Math.max(n, x.seq), 0) + 1;
      const sid = store.addStep(t.id, seq, s.agent, s.task, s.format);
      store.endStep(sid, 'rejected', { error: 'Ditolak oleh pemilik' + (note ? ': ' + note : '') });
    }
    store.savePlan(t.id, plan);
    store.setTask(t.id, 'queued');
    emit('approval', { taskId: t.id, approved: !!approve, agent: s.agent, note });
    queue.push(t.id);
    pump();
    return store.task(t.id);
  }
  // Pemilik pilih satu versi Writer (bermula dari 1). Versi itu jadi hasil langkah dan dihantar kepada langkah seterusnya.
  function choose(id, n) {
    const t = store.task(Number(id));
    const plan = t?.status === 'awaiting' && t.plan ? JSON.parse(t.plan) : null;
    const s = plan?.steps.find(choosing);
    if (!s) throw new Error(`Tugasan #${id} tidak menunggu pilihan versi`);
    n = Number(n);
    if (!Number.isInteger(n) || n < 1 || n > s.variants.length) throw new Error(`Pilih versi 1 hingga ${s.variants.length}`);
    s.output = s.variants[n - 1];
    s.chosen = n;
    delete s.variants;
    store.chooseStep(t.id, s.seq, s.output, n);
    store.savePlan(t.id, plan);
    store.setTask(t.id, 'queued');
    emit('choice', { taskId: t.id, agent: s.agent, chosen: n });
    queue.push(t.id);
    pump();
    return store.task(t.id);
  }
  const awaiting = () => store.tasksByStatus('awaiting');

  // Konteks susulan: arahan dan laporan setiap tugasan terdahulu, dan hasil terakhir setiap agent.
  function followupContext(t) {
    if (!t.root_id) return null;
    const history = [], latest = {};
    for (const p of store.chain(t.root_id, t.id)) {
      history.push({ id: p.id, instruction: p.instruction, summary: p.summary || p.reply || '', status: p.status });
      // Writer dengan jenis tulisan berbeza disimpan berasingan (contoh writer:caption_ig dan writer:broadcast_wa).
      for (const s of p.steps) if (s.status === 'done' && s.output) latest[stepKey(s)] = s.output;
    }
    return { history, latest };
  }

  async function runStep(id, seq, agent, task, prompt, from, sk = `task-${id}`, format = null) {
    const sid = store.addStep(id, seq, agent, task, format);
    store.startStep(sid);
    setAgent(agent, 'working', id, task);
    emit('step', { taskId: id, seq, agent, status: 'running', task, from, format });
    try {
      const { text } = await runAgent(agent, prompt, { sessionKey: sk }, { taskId: id });
      store.endStep(sid, 'done', { output: text });
      emit('step', { taskId: id, seq, agent, status: 'done', output: text });
      return text;
    } catch (e) {
      store.endStep(sid, 'error', { error: e.message });
      emit('step', { taskId: id, seq, agent, status: 'error', error: e.message });
      throw e;
    } finally {
      setAgent(agent, 'idle');
    }
  }

  // Semakan CEO. Kalau CEO gagal atau tidak balas JSON, tugasan tetap siap: semakan hanya tambahan.
  async function reviewWith(id, instruction, results, settings, canRedo, rejected = [], sk = `task-${id}`, ctx = null) {
    store.setTask(id, 'reviewing');
    emit('task', { taskId: id, status: 'reviewing' });
    setAgent('ceo', 'working', id, 'Menyemak hasil');
    try {
      const { text } = await runAgent('ceo', reviewPrompt(instruction, results, settings, canRedo, rejected, ctx), { sessionKey: sk }, { taskId: id });
      const obj = pickJsonObject(text);
      if (!obj) return { summary: text.slice(0, 2000) || null, redo: [] };
      const seen = new Set();
      const redo = (canRedo && Array.isArray(obj.redo) ? obj.redo : [])
        .map(r => ({ index: Number(r?.step) - 1, feedback: String(r?.feedback || '').trim() }))
        .filter(r => Number.isInteger(r.index) && results[r.index] && r.feedback && !seen.has(r.index) && seen.add(r.index));
      return { summary: String(obj.summary || '').slice(0, 2000) || null, redo };
    } catch (e) {
      emit('review', { taskId: id, status: 'error', error: e.message });
      return { summary: null, redo: [] };
    } finally {
      setAgent('ceo', 'idle');
    }
  }

  // Langkah writer sentiasa ada jenis tulisan: pilihan CEO, atau teka dari tugasan dan arahan.
  // Langkah editor ada jenis visual kalau CEO pilih atau ada petunjuk; kalau tidak, tiada saiz dipaksa.
  const withFormat = instruction => s => {
    const { format, ...rest } = s;
    if (s.agent === 'writer') return { ...rest, format: validFormat(format) || detectFormat(s.task, instruction) };
    if (s.agent === 'editor') {
      const v = validVisual(format) || detectVisual(s.task, instruction);
      return v ? { ...rest, format: v } : rest;
    }
    return rest;
  };

  async function planWith(id, instruction, settings, sk = `task-${id}`, ctx = null) {
    const { text } = await runAgent('ceo', ceoPrompt(instruction, settings, ctx), { sessionKey: sk }, { taskId: id });
    const obj = pickJsonObject(text);
    if (obj && Array.isArray(obj.steps)) {
      const steps = obj.steps
        .filter(s => s && WORKERS.includes(String(s.agent).toLowerCase()) && s.task)
        .map(s => ({ agent: String(s.agent).toLowerCase(), task: String(s.task), format: s.format }))
        .slice(0, 8)
        .map(withFormat(instruction));
      return { reply: String(obj.reply || 'Baik, saya uruskan.'), steps };
    }
    // CEO tidak balas JSON: guna kata kunci, dan simpan jawapan CEO sebagai balasan.
    return {
      reply: text.slice(0, 1000) || 'Baik, saya uruskan.',
      steps: fallbackPlan(instruction).map(agent => ({ agent, task: instruction })).map(withFormat(instruction)),
    };
  }

  return {
    bus, submit, decide, choose, awaiting, retry,
    // Event dari luar pejabat (jadual post) ke log dan PWA.
    log: emit,
    agents: () => {
      const done = store.doneCounts();
      return AGENTS.map(a => ({ ...a, ...state[a.id], done: done[a.id] || 0 }));
    },
    queued: () => queue.length,
    detail: id => {
      const a = AGENTS.find(x => x.id === id);
      if (!a) return null;
      const base = { agent: { ...a, ...state[id] }, queued: queue.length };
      return id === 'ceo' ? { ...base, ...store.ceoDetail() } : { ...base, ...store.agentDetail(id) };
    },
  };
}
