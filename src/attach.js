// Browser terminal ↔ tmux. One WebSocket per open window, each with its own PTY running
// "tmux attach". Closing the socket detaches; the session itself keeps running.
const pty = require('node-pty');
const { WebSocketServer } = require('ws');
const { TMUX_SOCKET, SESSION_RE } = require('./config');
const { ipAllowed } = require('./allowlist');

const MAX_COLS = 500;
const MAX_ROWS = 200;
// An attached-but-idle agent sends nothing for minutes at a time, which reverse proxies and
// mobile networks read as a dead connection and cut. A ping every 25s keeps it alive, and a
// client that stops answering two of them in a row is gone — drop it instead of leaking a PTY.
const PING_MS = 25000;
const clamp = (value, max, fallback) => Math.min(max, parseInt(value, 10) || fallback);

function attachWebSocket(server) {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    if (!ipAllowed(req.socket.remoteAddress)) return ws.close(4003, 'VPN only');

    const params = new URL(req.url, 'http://x').searchParams;
    const name = params.get('session');
    if (!SESSION_RE.test(name || '')) return ws.close(4000, 'bad session');

    const cols = clamp(params.get('cols'), MAX_COLS, 120);
    const rows = clamp(params.get('rows'), MAX_ROWS, 30);

    const term = pty.spawn('tmux', ['-L', TMUX_SOCKET, 'attach-session', '-t', name], {
      name: 'xterm-256color', cols, rows,
      env: { ...process.env, TERM: 'xterm-256color' },
    });
    term.onData(d => { if (ws.readyState === ws.OPEN) ws.send(d); });
    term.onExit(() => ws.close(4001, 'session ended')); // killed session, or tmux server gone

    // Protocol: {t:'i',d:input} for keystrokes, {t:'r',c:cols,r:rows} for a resize.
    ws.on('message', raw => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.t === 'i') term.write(msg.d);
        else if (msg.t === 'r') term.resize(Math.min(MAX_COLS, msg.c | 0) || cols, Math.min(MAX_ROWS, msg.r | 0) || rows);
      } catch { /* malformed frame — ignore */ }
    });

    let alive = true;
    ws.on('pong', () => { alive = true; });
    const heartbeat = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, PING_MS);

    ws.on('close', () => {
      clearInterval(heartbeat);
      try { term.kill(); } catch { /* already gone */ }
    });
  });

  return wss;
}

module.exports = { attachWebSocket };
