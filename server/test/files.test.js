import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { resolveAllowed, extractFiles } from '../files.js';

function setup() {
  const home = mkdtempSync(join(tmpdir(), 'oc-'));
  const ocHome = join(home, '.openclaw');
  mkdirSync(join(ocHome, 'workspace-editor', 'poster'), { recursive: true });
  mkdirSync(join(ocHome, 'agents', 'ceo'), { recursive: true });
  writeFileSync(join(ocHome, 'workspace-editor', 'poster', 'p.png'), 'png');
  writeFileSync(join(ocHome, 'workspace-editor', 'nota.sh'), 'echo');
  writeFileSync(join(ocHome, 'agents', 'ceo', 'secret.json'), '{}');
  writeFileSync(join(home, 'luar.png'), 'x');
  symlinkSync(join(home, 'luar.png'), join(ocHome, 'workspace-editor', 'lari.png'));
  return { home, ocHome, opts: { home, ocHome } };
}

test('benarkan fail dalam workspace, dalam bentuk laluan penuh, ~/ dan relatif', () => {
  const { ocHome, opts } = setup();
  const full = join(ocHome, 'workspace-editor', 'poster', 'p.png');
  assert.equal(resolveAllowed(full, opts)?.kind, 'image');
  assert.equal(resolveAllowed('~/.openclaw/workspace-editor/poster/p.png', opts)?.name, 'p.png');
  assert.equal(resolveAllowed('workspace-editor/poster/p.png', opts)?.size, 3);
});

test('tolak fail di luar workspace, traversal, symlink lari, jenis tidak dibenarkan, tidak wujud', () => {
  const { home, ocHome, opts } = setup();
  assert.equal(resolveAllowed(join(ocHome, 'agents', 'ceo', 'secret.json'), opts), null);
  assert.equal(resolveAllowed(join(ocHome, 'workspace-editor', '..', 'agents', 'ceo', 'secret.json'), opts), null);
  assert.equal(resolveAllowed(join(home, 'luar.png'), opts), null);
  assert.equal(resolveAllowed(join(ocHome, 'workspace-editor', 'lari.png'), opts), null);
  assert.equal(resolveAllowed(join(ocHome, 'workspace-editor', 'nota.sh'), opts), null);
  assert.equal(resolveAllowed(join(ocHome, 'workspace-editor', 'tiada.png'), opts), null);
  assert.equal(resolveAllowed('/etc/passwd', opts), null);
});

test('cari laluan dalam teks balasan agent (markdown, backtick, berulang)', () => {
  const { ocHome, opts } = setup();
  const full = join(ocHome, 'workspace-editor', 'poster', 'p.png');
  const text = `**Lokasi fail**\n- Poster: \`${full}\`\n- Lagi sekali: ${full}.\n- Hilang: \`${join(ocHome, 'workspace-editor', 'x.png')}\``;
  const files = extractFiles(text, opts);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, 'p.png');
  assert.equal(files[0].path, full);
});

import { saveToShared } from '../files.js';
import { readFileSync, existsSync, chmodSync } from 'node:fs';

test('simpan ke storan kongsi: salin, tidak timpa, tolak fail luar, izin ditolak', () => {
  const { home, ocHome, opts } = setup();
  const saveDir = join(home, 'Download', 'AiOffice');
  const src = join(ocHome, 'workspace-editor', 'poster', 'p.png');
  const a = saveToShared(src, { ...opts, saveDir });
  assert.equal(a.name, 'p.png');
  assert.equal(readFileSync(a.saved, 'utf8'), 'png');
  const b = saveToShared(src, { ...opts, saveDir });
  assert.equal(b.name, 'p-2.png');
  assert.throws(() => saveToShared(join(ocHome, 'agents', 'ceo', 'secret.json'), { ...opts, saveDir }), e => e.code === 404);
  if (process.getuid?.() !== 0) {
    const ro = join(home, 'ro'); mkdirSync(ro); chmodSync(ro, 0o500);
    assert.throws(() => saveToShared(src, { ...opts, saveDir: join(ro, 'x') }), e => e.code === 403);
  }
  assert.ok(!existsSync(join(saveDir, 'secret.json')));
});
