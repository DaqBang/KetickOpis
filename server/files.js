import { realpathSync, statSync, readdirSync, copyFileSync, existsSync, mkdirSync as mkdirP, constants as FS } from 'node:fs';
import { join, resolve, sep, extname, basename } from 'node:path';
import { homedir } from 'node:os';

// Fail yang agent hasilkan hanya boleh dibaca dari folder workspace OpenClaw (~/.openclaw/workspace*).
// Fail lain dalam tablet tidak didedahkan.
const OC_HOME = process.env.OPENCLAW_HOME || join(homedir(), '.openclaw');

export const KINDS = {
  '.png': ['image', 'image/png'], '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'],
  '.webp': ['image', 'image/webp'], '.gif': ['image', 'image/gif'],
  '.mp4': ['video', 'video/mp4'], '.webm': ['video', 'video/webm'], '.mov': ['video', 'video/quicktime'],
  '.mp3': ['audio', 'audio/mpeg'], '.wav': ['audio', 'audio/wav'], '.m4a': ['audio', 'audio/mp4'], '.ogg': ['audio', 'audio/ogg'],
  '.pdf': ['file', 'application/pdf'], '.txt': ['file', 'text/plain; charset=utf-8'], '.md': ['file', 'text/plain; charset=utf-8'],
  '.csv': ['file', 'text/csv; charset=utf-8'], '.json': ['file', 'application/json'],
};

function roots(ocHome) {
  try {
    return readdirSync(ocHome, { withFileTypes: true })
      .filter(d => d.isDirectory() && /^workspace(-[\w.-]+)?$/.test(d.name))
      .map(d => realpathSync(join(ocHome, d.name)));
  } catch { return []; }
}

// Pulangkan maklumat fail kalau ia sah dan dibenarkan, atau null.
export function resolveAllowed(p, { ocHome = OC_HOME, home = homedir() } = {}) {
  if (typeof p !== 'string' || !p || p.length > 1000 || p.includes('\0')) return null;
  let abs = p.trim();
  if (abs.startsWith('~/')) abs = join(home, abs.slice(2));
  else if (!abs.startsWith('/')) abs = join(ocHome, abs);
  abs = resolve(abs);
  const ext = extname(abs).toLowerCase();
  if (!KINDS[ext]) return null;
  let real;
  try { real = realpathSync(abs); } catch { return null; } // tidak wujud
  if (!roots(ocHome).some(r => real.startsWith(r + sep))) return null; // termasuk symlink yang lari keluar
  let st;
  try { st = statSync(real); } catch { return null; }
  if (!st.isFile()) return null;
  return { path: p, real, name: basename(real), kind: KINDS[ext][0], type: KINDS[ext][1], size: st.size };
}

// Cari laluan fail dalam teks balasan agent.
const EXT = Object.keys(KINDS).map(e => e.slice(1)).join('|');
const PATH_RE = new RegExp(String.raw`(?:~\/|\/)[^\s\`'"<>()\[\]*]*?\.openclaw\/workspace[^\s\`'"<>()\[\]*]*?\.(?:${EXT})(?![\w])|~\/\.openclaw\/workspace[^\s\`'"<>()\[\]*]*?\.(?:${EXT})(?![\w])`, 'gi');

export function extractFiles(text, opts) {
  if (!text) return [];
  const seen = new Set(), out = [];
  for (const m of String(text).matchAll(PATH_RE)) {
    const f = resolveAllowed(m[0], opts);
    if (f && !seen.has(f.real)) { seen.add(f.real); out.push({ path: m[0], name: f.name, kind: f.kind, size: f.size }); }
    if (out.length >= 12) break;
  }
  return out;
}

// Salin fail workspace ke storan kongsi tablet supaya nampak dalam File Manager dan Galeri.
// Destinasi tetap (SAVE_DIR), nama dibersihkan, dan fail sedia ada tidak ditimpa.
export function saveToShared(p, { saveDir = process.env.SAVE_DIR || '/sdcard/Download/AiOffice', ...opts } = {}) {
  const f = resolveAllowed(p, opts);
  if (!f) throw Object.assign(new Error('Fail tiada atau tidak dibenarkan'), { code: 404 });
  const clean = f.name.replace(/[^\w.-]/g, '_');
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean, ext = dot > 0 ? clean.slice(dot) : '';
  try {
    mkdirP(saveDir, { recursive: true });
    let dest = join(saveDir, clean);
    for (let i = 2; existsSync(dest) && i < 1000; i++) dest = join(saveDir, `${stem}-${i}${ext}`);
    copyFileSync(f.real, dest, FS.COPYFILE_EXCL);
    return { saved: dest, name: basename(dest) };
  } catch (e) {
    if (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'ENOENT' || e.code === 'EROFS')
      throw Object.assign(new Error('App OpenClaw belum ada izin storan. Buka Tetapan > App > OpenClaw > Permissions, benarkan "Files and media" atau "All files access", kemudian cuba lagi.'), { code: 403 });
    throw e;
  }
}
