// agent-console — Web-Mission-Control für persistente Shells/Claude-Agents auf dem pve-Host.
// Jede Session = tmux-Session (eigener Socket "agentconsole") → überlebt Browser/Server-Neustart.
// Zugriff: VPN/LAN-only (IP-Allowlist hier + vpn-only-Middleware in Traefik). NIE in den CF-Tunnel!
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { WebSocketServer } = require('ws');
const pty = require('node-pty');

// ---------- Konfiguration (per Environment überschreibbar, siehe .env.example) ----------
const PORT = Number(process.env.PORT) || 7700;
const UPLOAD_DIR = process.env.UPLOAD_DIR || '/root/uploads';
const TMUX_SOCKET = process.env.TMUX_SOCKET || 'agentconsole';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const PREFIX = 'agent-';
const NAME_RE = /^agent-\d+$/;

// IP-Allowlist: kommaseparierte Präfixe in ALLOW_PREFIXES (z.B. "192.168.1.,10.8.0.").
// Ohne Angabe → alle privaten RFC-1918-Netze + localhost. localhost ist immer erlaubt.
const ALLOW_PREFIXES = (process.env.ALLOW_PREFIXES || '10.,192.168.,172.16.,172.17.,172.18.,172.19.,172.20.,172.21.,172.22.,172.23.,172.24.,172.25.,172.26.,172.27.,172.28.,172.29.,172.30.,172.31.')
  .split(',').map(s => s.trim()).filter(Boolean);

// ---------- Sicherheit: nur localhost + erlaubte Netze (LAN/VPN) ----------
function ipAllowed(remote) {
  const ip = (remote || '').replace(/^::ffff:/, '');
  return ip === '127.0.0.1' || ip === '::1' ||
    ALLOW_PREFIXES.some(p => ip.startsWith(p));
}

// ---------- tmux-Helfer ----------
function tmux(args) {
  return new Promise((resolve, reject) => {
    execFile('tmux', ['-L', TMUX_SOCKET, ...args], { timeout: 5000 },
      (err, stdout, stderr) => err ? reject(new Error(stderr || err.message)) : resolve(stdout));
  });
}

async function listSessions() {
  try {
    const out = await tmux(['list-panes', '-a', '-F',
      '#{session_name}\t#{session_created}\t#{session_attached}\t#{pane_current_command}\t#{pane_pid}']);
    return out.trim().split('\n').filter(Boolean).map(l => {
      const [name, created, attached, cmd, pid] = l.split('\t');
      return { name, created: Number(created) * 1000, attached: attached !== '0', cmd, pid: Number(pid) };
    }).filter(s => NAME_RE.test(s.name));
  } catch (e) {
    if (/no server running|No such file/i.test(e.message)) return []; // noch keine Session → kein tmux-Server
    throw e;
  }
}

async function applyOptions() { // CMD-Look: keine tmux-Statusbar, viel Scrollback, Maus-Scrolling
  await tmux(['set-option', '-g', 'status', 'off']);
  await tmux(['set-option', '-g', 'history-limit', '50000']);
  await tmux(['set-option', '-g', 'mouse', 'on']);
}

// ---------- Meta-Store: Farben/Namen/Ordner der Agents, geteilt über alle Geräte ----------
// Früher lag das in localStorage (pro Browser) — jetzt serverseitig als JSON-Datei, damit
// Handy und Desktop dieselben Farben/Ordner sehen. Schreiben ist atomar (tmp + rename).
const META_FILE = path.join(DATA_DIR, 'meta.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

function loadMeta() {
  try {
    const m = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
    if (m && typeof m === 'object') return { agents: m.agents || {}, folders: m.folders || [] };
  } catch { /* fehlt oder kaputt → frisch */ }
  return { agents: {}, folders: [] };
}
let meta = loadMeta();

function saveMeta() {
  const tmp = META_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2));
  fs.renameSync(tmp, META_FILE);
}

// Client-Eingaben strikt filtern: nur bekannte Felder, begrenzte Längen, gültige Werte.
// <> fliegt raus (Defense-in-Depth gegen HTML-Injection, das Frontend escaped zusätzlich).
const cleanStr = (v, max) => typeof v === 'string'
  ? v.replace(/[\x00-\x1f\x7f<>]/g, '').slice(0, max) : '';
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const ID_RE = /^[\w-]{1,40}$/;

function sanitizeMeta(body) {
  const out = { agents: {}, folders: [] };
  if (!body || typeof body !== 'object') return out;
  const agents = (body.agents && typeof body.agents === 'object') ? body.agents : {};
  for (const [name, v] of Object.entries(agents)) {
    if (!NAME_RE.test(name) || !v || typeof v !== 'object') continue;
    const a = {};
    if (COLOR_RE.test(v.color || '')) a.color = v.color;
    if (ID_RE.test(v.folder || '')) a.folder = v.folder;
    const alias = cleanStr(v.alias, 40).trim();
    if (alias) a.alias = alias;
    if (Object.keys(a).length) out.agents[name] = a;
  }
  const folders = Array.isArray(body.folders) ? body.folders.slice(0, 100) : [];
  for (const f of folders) {
    if (!f || typeof f !== 'object' || !ID_RE.test(f.id || '')) continue;
    const name = cleanStr(f.name, 40).trim();
    if (!name) continue;
    const folder = { id: f.id, name };
    if (COLOR_RE.test(f.color || '')) folder.color = f.color;
    out.folders.push(folder);
  }
  return out;
}

// ---------- HTTP-API ----------
const app = express();
app.use((req, res, next) => ipAllowed(req.socket.remoteAddress) ? next() : res.status(403).send('VPN only.'));
app.use(express.json({ limit: '256kb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/vendor/xterm', express.static(path.join(__dirname, 'node_modules/@xterm/xterm')));
app.use('/vendor/addon-fit', express.static(path.join(__dirname, 'node_modules/@xterm/addon-fit')));

app.get('/api/sessions', async (_req, res) => {
  try { res.json(await listSessions()); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const used = new Set((await listSessions()).map(s => s.name));
    let n = 1; while (used.has(PREFIX + n)) n++;
    const name = PREFIX + n;
    await tmux(['new-session', '-d', '-s', name, '-x', '220', '-y', '50']);
    await applyOptions();
    if (req.body && req.body.mode === 'claude') // Claude im Shell starten — endet claude, bleibt die Shell
      await tmux(['send-keys', '-t', name, 'claude', 'Enter']);
    if (meta.agents[name]) { delete meta.agents[name]; saveMeta(); } // frischer Agent erbt keine alte Farbe
    res.json({ name });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/sessions/:name', async (req, res) => {
  if (!NAME_RE.test(req.params.name)) return res.status(400).json({ error: 'bad name' });
  try {
    await tmux(['kill-session', '-t', req.params.name]);
    if (meta.agents[req.params.name]) { delete meta.agents[req.params.name]; saveMeta(); }
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Meta lesen/schreiben (ganzer Datensatz, last-write-wins — für ein Heimnetz völlig ok).
app.get('/api/meta', (_req, res) => res.json(meta));
app.put('/api/meta', (req, res) => {
  try { meta = sanitizeMeta(req.body); saveMeta(); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- Datei-Manager: alles unter /root/uploads ----------
// resolveSafe: einen vom Client gelieferten Relativpfad in UPLOAD_DIR auflösen und
// sicherstellen, dass er NICHT aus dem Verzeichnis ausbricht (kein ../, keine Absolutpfade).
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
function resolveSafe(rel = '') {
  const full = path.resolve(UPLOAD_DIR, '.' + path.sep + String(rel));
  if (full !== UPLOAD_DIR && !full.startsWith(UPLOAD_DIR + path.sep))
    throw new Error('Pfad ausserhalb ' + UPLOAD_DIR);
  return full;
}
const sanitizeName = n => path.basename(String(n || ''))
  .replace(/[^\w.\-äöüÄÖÜ ()]/g, '_').slice(0, 120);

// Verzeichnis auflisten (Ordner zuerst, dann Dateien — je alphabetisch).
app.get('/api/files', (req, res) => {
  try {
    const dir = resolveSafe(req.query.path);
    const entries = fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
      try {
        const st = fs.statSync(path.join(dir, d.name));
        return [{ name: d.name, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs }];
      } catch { // kaputter Symlink o.ä. — Eintrag zeigen statt die ganze Liste kippen zu lassen
        return [{ name: d.name, dir: false, size: 0, mtime: 0 }];
      }
    }).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'de'));
    res.json({ path: path.relative(UPLOAD_DIR, dir), root: UPLOAD_DIR, entries });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Ordner anlegen unter <path>.
app.post('/api/files/mkdir', (req, res) => {
  try {
    const name = sanitizeName(req.body && req.body.name);
    if (!name) return res.status(400).json({ error: 'Name fehlt' });
    const target = resolveSafe(path.join(String((req.body && req.body.path) || ''), name));
    fs.mkdirSync(target); // wirft, wenn schon vorhanden → klare Fehlermeldung
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.code === 'EEXIST' ? 'Existiert bereits' : e.message }); }
});

// Datei/Ordner umbenennen (bleibt im selben Verzeichnis).
app.post('/api/files/rename', (req, res) => {
  try {
    const from = resolveSafe(req.body && req.body.path);
    if (from === UPLOAD_DIR) return res.status(400).json({ error: 'Wurzel nicht umbenennbar' });
    const name = sanitizeName(req.body && req.body.name);
    if (!name) return res.status(400).json({ error: 'Name fehlt' });
    const to = path.join(path.dirname(from), name);
    if (to !== from && fs.existsSync(to)) return res.status(400).json({ error: 'Existiert bereits' });
    fs.renameSync(from, to);
    res.json({ ok: true, name });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Datei herunterladen (nur Dateien — Ordner haben keinen sinnvollen Stream).
// realpath-Check: ein Symlink im Upload-Ordner darf nicht nach draussen zeigen.
app.get('/api/files/download', (req, res) => {
  try {
    const target = resolveSafe(req.query.path);
    const real = fs.realpathSync(target);
    const rootReal = fs.realpathSync(UPLOAD_DIR);
    if (real !== rootReal && !real.startsWith(rootReal + path.sep))
      return res.status(400).json({ error: 'Pfad ausserhalb ' + UPLOAD_DIR });
    if (fs.statSync(target).isDirectory()) return res.status(400).json({ error: 'Ordner nicht herunterladbar' });
    res.download(target);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Datei oder Ordner (rekursiv) löschen. UPLOAD_DIR selbst ist tabu.
app.delete('/api/files', (req, res) => {
  try {
    const target = resolveSafe(req.body && req.body.path);
    if (target === UPLOAD_DIR) return res.status(400).json({ error: 'Wurzel nicht löschbar' });
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Datei-Upload: roher Body wird nach /root/uploads[/<dir>] gestreamt, Antwort enthält den
// Server-Pfad — den tippt das Frontend in die Ziel-Session (für Claude & Co.).
// Grössenlimit gegen Disk-Füllen (express.json-Limit greift hier nicht: octet-stream).
const MAX_UPLOAD = Number(process.env.MAX_UPLOAD_BYTES) || 2 * 1024 ** 3; // 2 GB
app.post('/api/upload', (req, res) => {
  try {
    const dir = resolveSafe(req.query.dir);
    const declared = Number(req.headers['content-length']);
    if (declared > MAX_UPLOAD) return res.status(413).json({ error: `Datei zu gross (Limit ${MAX_UPLOAD} Bytes)` });
    const base = sanitizeName(req.query.name) || 'upload.bin';
    const ext = path.extname(base), stem = base.slice(0, base.length - ext.length);
    let target = path.join(dir, base);
    for (let i = 1; fs.existsSync(target); i++) target = path.join(dir, `${stem}-${i}${ext}`);
    const out = fs.createWriteStream(target, { flags: 'wx' });
    let received = 0;
    req.on('data', c => { // auch chunked/gelogenes Content-Length hart begrenzen
      received += c.length;
      if (received > MAX_UPLOAD && !req.destroyed) {
        out.destroy();
        fs.unlink(target, () => {});
        if (!res.headersSent) res.status(413).json({ error: `Datei zu gross (Limit ${MAX_UPLOAD} Bytes)` });
        req.destroy();
      }
    });
    req.pipe(out);
    out.on('finish', () => { if (!res.headersSent) res.json({ path: target, size: out.bytesWritten }); });
    out.on('error', e => { if (!res.headersSent) res.status(500).json({ error: e.message }); fs.unlink(target, () => {}); });
    req.on('aborted', () => { out.destroy(); fs.unlink(target, () => {}); });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

app.get('/api/sessions/:name/preview', async (req, res) => {
  if (!NAME_RE.test(req.params.name)) return res.status(400).json({ error: 'bad name' });
  try { res.type('text/plain').send(await tmux(['capture-pane', '-p', '-t', req.params.name, '-S', '-8'])); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Verlauf als Plaintext für den COPY-Dialog: -J verbindet umgebrochene Zeilen (lange Pfade
// bleiben ganz), -S -5000 nimmt Scrollback + sichtbaren Screen. Kein -e → keine Farb-Codes.
app.get('/api/sessions/:name/capture', async (req, res) => {
  if (!NAME_RE.test(req.params.name)) return res.status(400).json({ error: 'bad name' });
  try { res.type('text/plain').send(await tmux(['capture-pane', '-p', '-J', '-S', '-5000', '-t', req.params.name])); }
  catch (e) { res.status(500).json({ error: e.message }); }
});

// Fehler (z.B. kaputtes JSON im Body) als knappes JSON statt HTML-Stacktrace beantworten.
app.use((err, _req, res, _next) => res.status(err.status || 400).json({ error: err.message || 'Bad request' }));

// ---------- WebSocket: Browser-Terminal ↔ tmux attach ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  if (!ipAllowed(req.socket.remoteAddress)) return ws.close(4003, 'VPN only');
  const q = new URL(req.url, 'http://x').searchParams;
  const name = q.get('session');
  if (!NAME_RE.test(name || '')) return ws.close(4000, 'bad session');
  const cols = Math.min(500, parseInt(q.get('cols'), 10) || 120);
  const rows = Math.min(200, parseInt(q.get('rows'), 10) || 30);

  const term = pty.spawn('tmux', ['-L', TMUX_SOCKET, 'attach-session', '-t', name], {
    name: 'xterm-256color', cols, rows,
    env: { ...process.env, TERM: 'xterm-256color' },
  });
  term.onData(d => { if (ws.readyState === ws.OPEN) ws.send(d); });
  term.onExit(() => ws.close(4001, 'session ended')); // Session gekillt oder Server weg

  ws.on('message', raw => { // Protokoll: {t:'i',d:input} | {t:'r',c:cols,r:rows}
    try {
      const m = JSON.parse(raw.toString());
      if (m.t === 'i') term.write(m.d);
      else if (m.t === 'r') term.resize(Math.min(500, m.c | 0) || cols, Math.min(200, m.r | 0) || rows);
    } catch { /* ignore */ }
  });
  ws.on('close', () => { try { term.kill(); } catch { /* schon tot */ } }); // detacht nur, Session läuft weiter
});

server.listen(PORT, '0.0.0.0', () => console.log(`agent-console on :${PORT} (tmux socket: ${TMUX_SOCKET})`));
