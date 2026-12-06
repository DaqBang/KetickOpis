// Nama paparan agent. Id agent (ceo, writer, ...) kekal sama dengan OpenClaw;
// hanya nama yang dipaparkan di PWA dan WhatsApp boleh ditukar oleh pemilik.

export const DEFAULT_NAMES = { ceo: 'CEO', writer: 'Writer', editor: 'Editor', marketer: 'Marketer', blaster: 'Blaster' };
export const NAME_MAX = 20;

export function cleanName(v) {
  return String(v ?? '')
    .replace(/[\u0000-\u001f\u007f<>`*_~]/g, '') // aksara kawalan, HTML, dan format WhatsApp
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

export function loadNames(store) {
  const saved = store.getSetting('names') || {};
  const out = { ...DEFAULT_NAMES };
  for (const id of Object.keys(DEFAULT_NAMES)) {
    const n = typeof saved[id] === 'string' ? cleanName(saved[id]) : '';
    if (n) out[id] = n;
  }
  return out;
}

// Nama kosong = kembali kepada nama asal.
export function saveName(store, id, name) {
  if (!Object.hasOwn(DEFAULT_NAMES, id)) throw Object.assign(new Error('Tiada agent itu'), { code: 404 });
  const saved = { ...(store.getSetting('names') || {}) };
  const n = cleanName(name);
  if (!n || n === DEFAULT_NAMES[id]) delete saved[id];
  else saved[id] = n;
  store.setSetting('names', saved);
  return loadNames(store);
}
