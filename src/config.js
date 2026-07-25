// Configuration. Everything is an environment variable — see .env.example.
// A .env next to server.js is read on start, but never overrides variables that are
// already set (systemd Environment=/EnvironmentFile= wins).
const path = require('path');

const ROOT = path.join(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env'), quiet: true });

// IP allowlist: comma-separated address prefixes, e.g. "192.168.1.,10.8.0.".
// Unset means every private RFC-1918 range; localhost is always allowed.
const DEFAULT_PREFIXES = [
  '10.', '192.168.',
  ...Array.from({ length: 16 }, (_, i) => `172.${16 + i}.`),
].join(',');

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT) || 7700,
  UPLOAD_DIR: process.env.UPLOAD_DIR || '/root/uploads',
  DATA_DIR: process.env.DATA_DIR || path.join(ROOT, 'data'),
  TMUX_SOCKET: process.env.TMUX_SOCKET || 'agentconsole',
  MAX_UPLOAD: Number(process.env.MAX_UPLOAD_BYTES) || 2 * 1024 ** 3, // 2 GB
  ALLOW_PREFIXES: (process.env.ALLOW_PREFIXES || DEFAULT_PREFIXES)
    .split(',').map(s => s.trim()).filter(Boolean),

  // Sessions are named agent-1, agent-2, … — anything else on the tmux socket is
  // none of our business, and the regex is what keeps client input out of argv.
  SESSION_PREFIX: 'agent-',
  SESSION_RE: /^agent-\d+$/,
};
