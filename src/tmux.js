// Every session is a tmux session on a dedicated socket — that is the whole trick
// behind "survives the closed tab": the browser only ever attaches to it.
const { execFile } = require('child_process');
const { TMUX_SOCKET, SESSION_PREFIX, SESSION_RE } = require('./config');

function tmux(args) {
  return new Promise((resolve, reject) => {
    execFile('tmux', ['-L', TMUX_SOCKET, ...args], { timeout: 5000 },
      (err, stdout, stderr) => err ? reject(new Error(stderr || err.message)) : resolve(stdout));
  });
}

// One entry per SESSION, not per pane: splitting a pane inside tmux must not turn one
// agent into two chips. The filter keeps the active pane of the active window — the one
// whose command the user actually sees when they attach.
async function listSessions() {
  try {
    const out = await tmux(['list-panes', '-a',
      '-f', '#{&&:#{pane_active},#{window_active}}',
      '-F', '#{session_name}\t#{session_created}\t#{session_attached}\t#{pane_current_command}\t#{pane_pid}']);
    const byName = new Map();
    for (const line of out.trim().split('\n').filter(Boolean)) {
      const [name, created, attached, cmd, pid] = line.split('\t');
      if (!SESSION_RE.test(name) || byName.has(name)) continue;
      byName.set(name, { name, created: Number(created) * 1000, attached: attached !== '0', cmd, pid: Number(pid) });
    }
    return [...byName.values()];
  } catch (e) {
    if (/no server running|No such file/i.test(e.message)) return []; // no session yet → no tmux server
    throw e;
  }
}

// Terminal look: no tmux status bar, plenty of scrollback, mouse reporting on
// (the frontend turns swipes and wheel ticks into tmux mouse events).
function applyOptions() {
  return Promise.all([
    tmux(['set-option', '-g', 'status', 'off']),
    tmux(['set-option', '-g', 'history-limit', '50000']),
    tmux(['set-option', '-g', 'mouse', 'on']),
  ]);
}

// Lowest free agent-N, so numbers get reused instead of counting up forever.
async function nextFreeName() {
  const used = new Set((await listSessions()).map(s => s.name));
  let n = 1;
  while (used.has(SESSION_PREFIX + n)) n++;
  return SESSION_PREFIX + n;
}

// Two browsers pressing "New agent" at the same moment would both be handed the same free
// number and the second new-session would fail as a duplicate. Creation is cheap and rare,
// so it is simply serialised: each call waits for the one before it.
let pending = Promise.resolve();

function createSession(opts = {}) {
  const next = pending.then(() => spawnSession(opts), () => spawnSession(opts));
  pending = next.catch(() => {}); // a failed create must not poison the queue
  return next;
}

async function spawnSession({ claude = false } = {}) {
  const name = await nextFreeName();
  await tmux(['new-session', '-d', '-s', name, '-x', '220', '-y', '50']);
  await applyOptions();
  // Start Claude Code inside the shell rather than as the session command — when
  // Claude exits you are left with the shell instead of a dead session.
  if (claude) await tmux(['send-keys', '-t', name, 'claude', 'Enter']);
  return name;
}

const killSession = name => tmux(['kill-session', '-t', name]);

// Last visible lines, for the taskbar hover preview.
const preview = name => tmux(['capture-pane', '-p', '-t', name, '-S', '-8']);

// Scrollback as plain text for the copy dialog: -J joins wrapped lines (long paths stay
// in one piece), -S -5000 takes history plus the visible screen, no -e means no colours.
const capture = name => tmux(['capture-pane', '-p', '-J', '-S', '-5000', '-t', name]);

module.exports = { tmux, listSessions, applyOptions, createSession, killSession, preview, capture };
