// Kenal pasti jenis ralat agent, supaya Ai Office tahu sama ada patut cuba semula dan apa nasihat untuk pemilik.
const RULES = [
  { kind: 'auth', retry: false, re: /missing-provider-auth|unauthori[sz]ed|\b401\b|invalid[ _-]?(api[ _-]?key|token)|auth(entication)? (failed|required|expired)|token (expired|revoked)/i,
    hint: agent => `Log masuk agent ${agent} tamat atau tiada. Jalankan: openclaw models auth --agent ${agent} paste-token --provider anthropic` },
  { kind: 'gateway', retry: true, re: /ECONNREFUSED|ECONNRESET|socket hang up|gateway (is )?(not running|unreachable|closed|down)|127\.0\.0\.1:18789|Tidak dapat jalankan/i,
    hint: () => 'Gateway OpenClaw mungkin mati. Jalankan: cd ~/KetickOpis-main && bash office.sh start' },
  { kind: 'rate', retry: true, slow: true, re: /\b429\b|\b529\b|rate.?limit|overloaded|usage limit|too many requests/i,
    hint: () => 'Had penggunaan model tercapai buat sementara. Cuba semula sekejap lagi.' },
  { kind: 'timeout', retry: true, re: /timed? ?out|timeout|ETIMEDOUT/i,
    hint: () => 'Agent ambil masa terlalu lama. Tablet mungkin tidur atau rangkaian perlahan.' },
];

export function classify(err, agent = 'agent') {
  const msg = String(err?.message || err || '');
  for (const r of RULES) if (r.re.test(msg)) return { kind: r.kind, retry: r.retry, slow: !!r.slow, hint: r.hint(agent) };
  return { kind: 'other', retry: true, slow: false, hint: '' };
}
