import { spawn } from 'node:child_process';

const BIN = process.env.OPENCLAW_BIN || 'openclaw';
const TIMEOUT = Number(process.env.OPENCLAW_TIMEOUT || 600);

// Jalankan satu giliran agent melalui CLI OpenClaw.
// Tiada API key dalam kod ini: auth diurus oleh OpenClaw sendiri.
export function runAgent(agent, message, { sessionKey } = {}) {
  const args = ['agent', '--agent', agent, '--message', message, '--json', '--timeout', String(TIMEOUT)];
  if (sessionKey) args.push('--session-key', sessionKey);
  return new Promise((resolve, reject) => {
    const child = spawn(BIN, args, { env: process.env });
    let out = '', err = '';
    // Had masa keras: kalau gateway tersangkut, CLI mungkin tidak pernah keluar sendiri.
    const kill = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`Agent ${agent} tidak menjawab (timeout ${TIMEOUT + 60} saat)`)); }, (TIMEOUT + 60) * 1000);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => clearTimeout(kill) || reject(new Error(`Tidak dapat jalankan "${BIN}": ${e.message}`)));
    child.on('close', code => {
      clearTimeout(kill);
      if (code !== 0) return reject(new Error((err || out).trim().slice(-800) || `openclaw keluar dengan kod ${code}`));
      resolve({ text: extractText(out), raw: out });
    });
  });
}

// Output --json boleh berubah antara versi OpenClaw, jadi cari teks balasan secara longgar.
export function extractText(out) {
  const json = parseJson(out);
  if (json === undefined) return stripNoise(out);
  const found = findText(json);
  return found ?? stripNoise(out);
}

function parseJson(out) {
  const s = out.trim();
  try { return JSON.parse(s); } catch {}
  // Kadang-kadang ada banner sebelum JSON: ambil blok JSON terakhir yang sah.
  const lines = s.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].trimStart();
    if (t.startsWith('{') || t.startsWith('[')) {
      try { return JSON.parse(lines.slice(i).join('\n')); } catch {}
    }
  }
  return undefined;
}

const KEYS = ['reply', 'text', 'content', 'message', 'output', 'result', 'response', 'final', 'payloads'];
function findText(v, depth = 0) {
  if (depth > 6 || v == null) return null;
  if (typeof v === 'string') return v.trim() || null;
  if (Array.isArray(v)) {
    const parts = v.map(x => findText(x, depth + 1)).filter(Boolean);
    return parts.length ? parts.join('\n\n') : null;
  }
  if (typeof v === 'object') {
    for (const k of KEYS) if (k in v) { const r = findText(v[k], depth + 1); if (r) return r; }
  }
  return null;
}

function stripNoise(out) {
  return out.split('\n').filter(l => !/^\s*(OpenClaw \d|[│◇◆]\s*$)/.test(l)).join('\n').trim();
}

// Ambil objek JSON pertama yang sah daripada teks (balasan CEO).
export function pickJsonObject(text) {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) {
      try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}
