import { EventEmitter } from 'node:events';
import { AGENTS, WORKERS, ceoPrompt, workerPrompt, fallbackPlan } from './agents.js';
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

      const stepIds = plan.steps.map((s, i) => store.addStep(id, i + 1, s.agent, s.task));
      let previous = null;
      for (let i = 0; i < plan.steps.length; i++) {
        const s = plan.steps[i], sid = stepIds[i];
        store.startStep(sid);
        setAgent(s.agent, 'working', id, s.task);
        emit('step', { taskId: id, seq: i + 1, agent: s.agent, status: 'running', task: s.task, from: previous?.agent || 'ceo' });
        try {
          const { text } = await runAgent(s.agent, workerPrompt(s, instruction, previous, settings), { sessionKey: `task-${id}` });
          store.endStep(sid, 'done', { output: text });
          emit('step', { taskId: id, seq: i + 1, agent: s.agent, status: 'done', output: text });
          previous = { agent: s.agent, output: text };
        } catch (e) {
          store.endStep(sid, 'error', { error: e.message });
          emit('step', { taskId: id, seq: i + 1, agent: s.agent, status: 'error', error: e.message });
          throw e;
        } finally {
          setAgent(s.agent, 'idle');
        }
      }
      store.setTask(id, 'done');
      emit('task', { taskId: id, status: 'done', last: previous?.agent || 'ceo' });
    } catch (e) {
      if (state.ceo.taskId === id) setAgent('ceo', 'idle');
      store.setTask(id, 'error', { error: e.message });
      emit('task', { taskId: id, status: 'error', error: e.message });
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
