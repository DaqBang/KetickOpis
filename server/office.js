import { EventEmitter } from 'node:events';
import { AGENTS, WORKERS, ceoPrompt, workerPrompt, reviewPrompt, redoPrompt, fallbackPlan } from './agents.js';
import { pickJsonObject } from './openclaw.js';
import { loadSettings } from './settings.js';

// Pejabat: satu barisan tugasan. CEO rancang, kemudian agent bekerja ikut urutan.
export function createOffice({ store, runAgent }) {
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

  function submit(instruction) {
    const text = String(instruction || '').trim();
    if (!text) throw new Error('Arahan kosong');
    if (text.length > 4000) throw new Error('Arahan terlalu panjang (had 4000 aksara)');
    const id = store.createTask(text);
    emit('task', { taskId: id, status: 'queued', instruction: text });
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

  async function runTask(id) {
    const { instruction } = store.task(id);
    // Baca tetapan sekali bagi setiap tugasan: suntingan baharu terpakai pada tugasan seterusnya.
    const settings = loadSettings(store);
    try {
      store.setTask(id, 'planning');
      emit('task', { taskId: id, status: 'planning' });
      setAgent('ceo', 'working', id, 'Merancang tugasan');
      const plan = await planWith(id, instruction, settings);
      setAgent('ceo', 'idle');
      store.setTask(id, 'running', { reply: plan.reply });
      emit('task', { taskId: id, status: 'running', reply: plan.reply, agents: plan.steps.map(s => s.agent) });

      // Jalankan setiap langkah ikut urutan. `inputs[i]` ialah hasil yang langkah i terima, untuk pembetulan nanti.
      const results = [], inputs = [];
      let previous = null, seq = 0;
      for (const s of plan.steps) {
        inputs.push(previous);
        const text = await runStep(id, ++seq, s.agent, s.task, workerPrompt(s, instruction, previous, settings), previous?.agent || 'ceo');
        previous = { agent: s.agent, output: text };
        results.push({ ...s, output: text });
      }

      // CEO semak hasil. Kalau ada yang perlu dibaiki, agent itu buat semula, kemudian CEO semak sekali lagi.
      let summary = null;
      if (results.length && settings.review.enabled) {
        for (let round = 0; ; round++) {
          const canRedo = round < settings.review.maxRounds;
          const r = await reviewWith(id, instruction, results, settings, canRedo);
          summary = r.summary;
          if (!canRedo || !r.redo.length) break;
          for (const fix of r.redo) {
            const i = fix.index, s = results[i];
            const text = await runStep(id, ++seq, s.agent, 'Pembetulan: ' + fix.feedback,
              redoPrompt(s, instruction, inputs[i], fix.feedback, settings), 'ceo');
            results[i] = { ...s, output: text };
          }
        }
      }
      const last = results.at(-1)?.agent || 'ceo';
      store.setTask(id, 'done', { summary });
      emit('task', { taskId: id, status: 'done', last, summary });
    } catch (e) {
      if (state.ceo.taskId === id) setAgent('ceo', 'idle');
      store.setTask(id, 'error', { error: e.message });
      emit('task', { taskId: id, status: 'error', error: e.message });
    }
  }

  async function runStep(id, seq, agent, task, prompt, from) {
    const sid = store.addStep(id, seq, agent, task);
    store.startStep(sid);
    setAgent(agent, 'working', id, task);
    emit('step', { taskId: id, seq, agent, status: 'running', task, from });
    try {
      const { text } = await runAgent(agent, prompt, { sessionKey: `task-${id}` });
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
  async function reviewWith(id, instruction, results, settings, canRedo) {
    store.setTask(id, 'reviewing');
    emit('task', { taskId: id, status: 'reviewing' });
    setAgent('ceo', 'working', id, 'Menyemak hasil');
    try {
      const { text } = await runAgent('ceo', reviewPrompt(instruction, results, settings, canRedo), { sessionKey: `task-${id}` });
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

  async function planWith(id, instruction, settings) {
    const { text } = await runAgent('ceo', ceoPrompt(instruction, settings), { sessionKey: `task-${id}` });
    const obj = pickJsonObject(text);
    if (obj && Array.isArray(obj.steps)) {
      const steps = obj.steps
        .filter(s => s && WORKERS.includes(String(s.agent).toLowerCase()) && s.task)
        .map(s => ({ agent: String(s.agent).toLowerCase(), task: String(s.task) }))
        .slice(0, 8);
      return { reply: String(obj.reply || 'Baik, saya uruskan.'), steps };
    }
    // CEO tidak balas JSON: guna kata kunci, dan simpan jawapan CEO sebagai balasan.
    return {
      reply: text.slice(0, 1000) || 'Baik, saya uruskan.',
      steps: fallbackPlan(instruction).map(agent => ({ agent, task: instruction })),
    };
  }

  return {
    bus, submit,
    agents: () => {
      const done = store.doneCounts();
      return AGENTS.map(a => ({ ...a, ...state[a.id], done: done[a.id] || 0 }));
    },
    queued: () => queue.length,
  };
}
