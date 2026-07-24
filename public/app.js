/* AgentDeck Frontend — Fenster-Manager + xterm.js ↔ WebSocket ↔ tmux */
'use strict';

const desktop = document.getElementById('desktop');
const sessionList = document.getElementById('session-list');
const windows = new Map(); // name -> {el, term, fit, ws, ro}
let zTop = 10;
let cascade = 0;
let focusedName = null;

// ---------- Agent-Metadaten: Farbe + Name + Ordner (serverseitig geteilt) ----------
// tmux kennt nur "agent-N"; Farbe/Alias/Ordner liegen in data/meta.json auf dem Server,
// damit alle Geräte dieselbe Ansicht sehen. localStorage dient nur noch als Start-Cache
// und Migrationsquelle für Bestände aus der alten Pro-Browser-Version.
const META_KEY = 'ac_agent_meta'; // { "agent-1": { color, folder, alias } }
const FOLD_KEY = 'ac_folders';    // [{ id, name, color }]
const loadJSON = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
let agentMeta = loadJSON(META_KEY, {});
let folders = loadJSON(FOLD_KEY, []);

// Fenster-Geometrie pro Agent (Position/Groesse/Maximiert) — pro Gerät, darum localStorage.
const GEO_KEY = 'ac_win_geo';     // { "agent-1": { l, t, w, h, max } }
let winGeo = loadJSON(GEO_KEY, {});
let geoTimer = null;
const isPhone = () => matchMedia('(max-width: 640px)').matches;
// Reines Touch-Gerät (Handy/Tablet): kein Hover, kein Rechts-/Mittelklick, keine
// Strg-Taste — dort braucht Einfügen den Dialog statt der Terminal-Gesten.
const isTouch = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
// Gleiche Erkennung wie xterm intern (Common/Platform) — davon hängt ab, welcher Modifier
// dort die Auswahl erzwingt: Mac alt, sonst Shift.
const IS_MAC = ['Macintosh', 'MacIntel', 'MacPPC', 'Mac68K'].includes(navigator.platform);

function saveWinGeo(name, el) {
  if (isPhone()) return; // am Handy ist alles Vollbild — nichts zu merken
  const g = winGeo[name] || (winGeo[name] = {});
  if (el.classList.contains('maximized')) g.max = true;
  else { // letzte Fenster-Position behalten, solange maximiert ist
    g.max = false;
    g.l = el.offsetLeft; g.t = el.offsetTop; g.w = el.offsetWidth; g.h = el.offsetHeight;
  }
  clearTimeout(geoTimer);
  geoTimer = setTimeout(() => localStorage.setItem(GEO_KEY, JSON.stringify(winGeo)), 300);
}

// Fenster in den sichtbaren Desktop zwingen (Browser-Resize, alte gespeicherte Positionen).
function clampWindow(el) {
  if (isPhone() || el.classList.contains('maximized')) return;
  const dw = desktop.clientWidth, dh = desktop.clientHeight;
  if (!dw || !dh) return;
  if (el.offsetWidth > dw) el.style.width = dw + 'px';
  if (el.offsetHeight > dh) el.style.height = dh + 'px';
  el.style.left = Math.max(0, Math.min(el.offsetLeft, dw - el.offsetWidth)) + 'px';
  el.style.top = Math.max(0, Math.min(el.offsetTop, dh - el.offsetHeight)) + 'px';
}
// Änderungen debounced zum Server schieben; localStorage als Cache mitschreiben.
let metaDirty = false;  // lokale Änderung unterwegs → eingehende Server-Stände nicht drüberbügeln
let metaTimer = null;
let metaPushSeq = 0;    // nur der jeweils neueste Edit darf dirty zurücksetzen / erneut versuchen
function pushMeta() {
  metaDirty = true;
  localStorage.setItem(META_KEY, JSON.stringify(agentMeta));
  localStorage.setItem(FOLD_KEY, JSON.stringify(folders));
  const seq = ++metaPushSeq;
  clearTimeout(metaTimer);
  metaTimer = setTimeout(async function attempt() {
    try {
      await api.metaPut({ agents: agentMeta, folders });
      if (seq === metaPushSeq) metaDirty = false; // kein neuerer Edit inzwischen
    } catch {
      if (seq !== metaPushSeq) return; // ein neuerer Edit übernimmt den Sync
      flash('✗ Sync der Farben/Ordner fehlgeschlagen — neuer Versuch folgt', 'err');
      metaTimer = setTimeout(attempt, 5000);
    }
  }, 400);
}

async function loadServerMeta() {
  let m;
  try { m = await api.metaGet(); } catch { return; } // offline o.ä. → lokaler Stand bleibt
  if (metaDirty) return; // eigener PUT ist unterwegs
  const hasServer = Object.keys(m.agents || {}).length || (m.folders || []).length;
  const hasLocal = Object.keys(agentMeta).some(k => Object.keys(agentMeta[k]).length) || folders.length;
  if (!hasServer && hasLocal) { pushMeta(); return; } // Migration: alten Browser-Stand hochladen
  const incoming = { agents: m.agents || {}, folders: m.folders || [] };
  // Unverändert? Dann Objekt-Identität behalten — offene Menüs/Listener zeigen sonst auf Waisen.
  if (JSON.stringify(incoming) === JSON.stringify({ agents: agentMeta, folders })) return;
  agentMeta = incoming.agents;
  folders = incoming.folders;
}
const metaOf = name => agentMeta[name] || (agentMeta[name] = {});
// Meta einer beendeten/ersetzten Session lokal vergessen — sonst erbt der nächste
// „agent-N" mit derselben Nummer Alias/Farbe des toten Agents (und ein späterer
// pushMeta würde die vom Server bereits gelöschten Einträge wiederbeleben).
function forgetMeta(name) {
  if (!agentMeta[name]) return;
  delete agentMeta[name];
  localStorage.setItem(META_KEY, JSON.stringify(agentMeta));
}
const newFolderId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CHIP_COLORS = ['#39ff6e', '#ffb347', '#4db5ff', '#ff6ec7', '#ff4d4d', '#b388ff', '#fff27a', '#7dffa0'];

// ---------- API ----------
const api = {
  list: () => fetch('/api/sessions').then(r => r.json()),
  create: mode => fetch('/api/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) }).then(r => r.json()),
  kill: name => fetch('/api/sessions/' + name, { method: 'DELETE' }).then(r => r.json()),
  capture: name => fetch('/api/sessions/' + name + '/capture').then(r => r.text()),
  files: rel => fetch('/api/files?path=' + encodeURIComponent(rel || '')).then(r => r.json()),
  mkdir: (rel, name) => fetch('/api/files/mkdir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: rel, name }) }).then(r => r.json()),
  rm: rel => fetch('/api/files', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: rel }) }).then(r => r.json()),
  rename: (rel, name) => fetch('/api/files/rename', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path: rel, name }) }).then(r => r.json()),
  metaGet: () => fetch('/api/meta').then(r => r.json()),
  metaPut: m => fetch('/api/meta', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
};

// ---------- Einstellungen: Farbschema, Schrift, Cursor, Effekte (pro Gerät) ----------
const SET_KEY = 'ac_settings';
const DEFAULT_SETTINGS = {
  accent: '#39ff6e', font: 'cascadia', fontSize: 14,
  cursorStyle: 'block', cursorBlink: true,
  crt: true, glow: true,
};
let settings = { ...DEFAULT_SETTINGS, ...loadJSON(SET_KEY, {}) };

const THEME_PRESETS = [
  { name: 'GREEN', accent: '#39ff6e' },
  { name: 'AMBER', accent: '#ffb347' },
  { name: 'ICE', accent: '#4db5ff' },
  { name: 'PLASMA', accent: '#b388ff' },
  { name: 'ALERT', accent: '#ff5555' },
  { name: 'PAPER', accent: '#e0e0e0' },
];
const FONTS = {
  cascadia: { label: 'Cascadia Mono', stack: '"Cascadia Mono", "Cascadia Code", Consolas, Menlo, "DejaVu Sans Mono", monospace' },
  consolas: { label: 'Consolas', stack: 'Consolas, "Liberation Mono", Menlo, monospace' },
  menlo:    { label: 'Menlo / SF Mono', stack: 'Menlo, "SF Mono", Monaco, Consolas, monospace' },
  dejavu:   { label: 'DejaVu Sans Mono', stack: '"DejaVu Sans Mono", "Liberation Mono", Consolas, monospace' },
  courier:  { label: 'Courier New', stack: '"Courier New", Courier, monospace' },
  system:   { label: 'System-Monospace', stack: 'monospace' },
};
const fontStack = () => (FONTS[settings.font] || FONTS.cascadia).stack;

// Farb-Mathe fürs Terminal-Theme (CSS macht das per color-mix, xterm braucht fertige Werte)
function hex2rgb(h) {
  h = String(h).replace('#', '');
  if (h.length < 6) h = [...h].map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}
const mix = (a, b, t) => {
  const A = hex2rgb(a), B = hex2rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

// Zu dunkle Akzentfarben machen die ganze UI unlesbar (alles wird aus --accent abgeleitet)
// → sanft auf eine Mindest-Helligkeit anheben statt sie zu verbieten.
function safeAccent(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return DEFAULT_SETTINGS.accent;
  const [r, g, b] = hex2rgb(hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const MIN = 60;
  if (lum >= MIN) return hex;
  if (!lum) return '#3c3c3c';
  const k = MIN / lum;
  return '#' + [r, g, b].map(v => Math.min(255, Math.round(v * k)).toString(16).padStart(2, '0')).join('');
}
settings.accent = safeAccent(settings.accent); // auch alte gespeicherte Werte reparieren

function xtermTheme() {
  const ac = settings.accent;
  const [r, g, b] = hex2rgb(ac);
  return {
    background: mix(ac, '#000000', 0.97), foreground: mix(ac, '#f4f4f4', 0.65),
    cursor: ac, cursorAccent: mix(ac, '#000000', 0.97),
    selectionBackground: `rgba(${r},${g},${b},0.3)`,
  };
}

// Einstellungen anwenden: CSS-Variablen + Body-Klassen + offene Terminals live umstellen.
function applySettings() {
  document.documentElement.style.setProperty('--accent', settings.accent);
  document.documentElement.style.setProperty('--font', fontStack());
  document.body.classList.toggle('no-crt', !settings.crt);
  document.body.classList.toggle('no-glow', !settings.glow);
  for (const w of windows.values()) {
    Object.assign(w.term.options, {
      fontSize: settings.fontSize, fontFamily: fontStack(),
      cursorStyle: settings.cursorStyle, cursorBlink: settings.cursorBlink,
      theme: xtermTheme(),
    });
    w.fit.fit(); // Zellmasse ändern sich mit der Schrift
    w.sendResize();
  }
  localStorage.setItem(SET_KEY, JSON.stringify(settings));
}

// ---------- Fenster ----------

function openWindow(name) {
  if (windows.has(name)) { focusWindow(name); return; }

  const el = document.createElement('div');
  el.className = 'win';
  const geo = winGeo[name];
  if (geo && !isPhone() && geo.w) { // gemerkte Position/Groesse wiederherstellen
    el.style.left = geo.l + 'px'; el.style.top = geo.t + 'px';
    el.style.width = geo.w + 'px'; el.style.height = geo.h + 'px';
    if (geo.max) el.classList.add('maximized');
  } else {
    el.style.left = (30 + (cascade % 8) * 42) + 'px';
    el.style.top = (20 + (cascade % 8) * 34) + 'px';
    cascade++;
  }
  el.innerHTML = `
    <div class="win-title">
      <span class="led"></span>
      <span class="t-name">${esc(winTitle(name))}</span>
      <span class="t-cmd"></span>
      ${isTouch() ? '<button class="win-btn copy" title="Terminal-Inhalt kopieren">⧉</button>' : ''}
      ${isTouch() ? '<button class="win-btn paste" title="Einfügen / Bild / Datei — auch: lange auf das Terminal drücken">⇪</button>' : ''}
      <button class="win-btn max" title="Maximieren / Wiederherstellen (auch: Doppelklick auf die Titelleiste)">▢</button>
      <button class="win-btn kill" title="Session BEENDEN (Agent wird gekillt)">KILL</button>
      <button class="win-btn detach" title="Fenster schliessen — Session läuft weiter">✕</button>
    </div>
    <div class="win-term"></div>`;
  desktop.appendChild(el);
  clampWindow(el);

  const term = new Terminal({
    fontFamily: fontStack(), fontSize: settings.fontSize, theme: xtermTheme(),
    cursorStyle: settings.cursorStyle, cursorBlink: settings.cursorBlink,
    scrollback: 0, // Scrollback macht tmux (Maus-Wheel)
    // Auf dem Mac lässt xterm die Auswahl nur mit alt+Klick durch — und NUR wenn diese
    // Option an ist (Default false). Ohne sie greift das Zug-Abfangen unten dort nicht.
    macOptionClickForcesSelection: true,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(el.querySelector('.win-term'));
  fit.fit();

  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?session=${name}&cols=${term.cols}&rows=${term.rows}`);
  // tmux malt nach Attach/Resize den ganzen Screen neu — das ist keine „neue Ausgabe".
  let quietUntil = Date.now() + 1500;
  const sendResize = () => {
    quietUntil = Date.now() + 600;
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'r', c: term.cols, r: term.rows }));
  };
  ws.onmessage = e => {
    term.write(e.data);
    if ((focusedName !== name || document.hidden) && Date.now() > quietUntil)
      markUnread(name); // Aktivitäts-Punkt am Chip
  };
  ws.onclose = ev => onDisconnect(name, ev);
  term.onData(d => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'i', d })); });

  // Copy/Paste wie ein echtes Terminal. Strg+C bleibt IMMER SIGINT (nie abgefangen) —
  // Cmd+C auf dem Mac ist dagegen frei und kopiert, wie man es dort gewohnt ist.
  term.attachCustomKeyEventHandler(ev => {
    if (ev.type !== 'keydown') return true;
    const k = ev.key.toLowerCase();
    if (ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      // Cmd+C: nur mit Auswahl abfangen — ohne Auswahl soll die Taste normal durchlaufen.
      // Cmd+V lassen wir nativ: xterm hängt selbst am paste-Event (respektiert Bracketed-Paste).
      if (k === 'c' && term.hasSelection()) { ev.preventDefault(); copySelection(name); return false; }
      return true;
    }
    if (ev.ctrlKey && ev.shiftKey) {
      const d = /^Digit([1-9])$/.exec(ev.code); // Strg+Umsch+1…9: Session wechseln
      if (d) { ev.preventDefault(); focusSessionByIndex(Number(d[1]) - 1); return false; }
      if (k === 'c') { ev.preventDefault(); copySelection(name); return false; } // Auswahl kopieren
      if (k === 'v') return true; // nativer Browser-Paste (funktioniert auch über http) → xterm fügt ein
    }
    // Strg+V: einfügen wie erwartet. Ohne Abfangen wäre es nur ^V (quoted-insert).
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey && k === 'v') {
      ev.preventDefault(); smartPaste(name); return false;
    }
    return true;
  });

  // Resize: CSS-resize am .win / Maximieren / Browser-Resize → Observer → fit → tmux
  const ro = new ResizeObserver(() => {
    fit.fit();
    sendResize();
    saveWinGeo(name, el);
  });
  ro.observe(el);

  // Touch-Scrolling: Wischen → tmux-Maus-Wheel (copy-mode). xterm hat kein
  // eigenes Scrollback (tmux nutzt den Alt-Screen), darum simulieren wir
  // SGR-Wheel-Events, die tmux per "mouse on" wie ein echtes Terminal versteht.
  const termEl = el.querySelector('.win-term');
  let touchY = null, accum = 0;
  const wheel = up => { if (ws.readyState === 1) ws.send(JSON.stringify({ t: 'i', d: `\x1b[<${up ? 64 : 65};1;1M` })); };
  // Langes Drücken (ohne zu wischen) öffnet den Paste-Dialog — das Touch-Pendant zum Rechtsklick.
  let lpTimer = null, lpX = 0, lpY = 0;
  const cancelLongPress = () => { clearTimeout(lpTimer); lpTimer = null; };
  termEl.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { cancelLongPress(); return; }
    touchY = e.touches[0].clientY; accum = 0;
    lpX = e.touches[0].clientX; lpY = e.touches[0].clientY;
    cancelLongPress();
    lpTimer = setTimeout(() => { lpTimer = null; openPaste(name); }, 550);
  }, { passive: true });
  termEl.addEventListener('touchmove', e => {
    if (touchY === null || e.touches.length !== 1) return;
    const t0 = e.touches[0];
    if (lpTimer && (Math.abs(t0.clientX - lpX) > 10 || Math.abs(t0.clientY - lpY) > 10))
      cancelLongPress();                                // gewischt statt gedrückt → kein Dialog
    const y = t0.clientY, cell = (termEl.clientHeight / term.rows) || 18;
    accum += y - touchY; touchY = y;                    // Finger runter = positiv
    while (Math.abs(accum) >= cell) {                   // pro Zellenhöhe ein Wheel-Tick
      const up = accum > 0; accum += up ? -cell : cell; // runter wischen = zurück (wheel up)
      wheel(up);
    }
  }, { passive: true });
  termEl.addEventListener('touchend', () => { touchY = null; cancelLongPress(); }, { passive: true });
  termEl.addEventListener('touchcancel', () => { touchY = null; cancelLongPress(); }, { passive: true });

  // Drag&Drop: Datei aufs Fenster → Upload nach /root/uploads, Pfad in die Session tippen
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dropping'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('dropping'); });
  el.addEventListener('drop', e => {
    e.preventDefault();
    el.classList.remove('dropping');
    if (e.dataTransfer.files.length) uploadFiles([...e.dataTransfer.files], { sessionName: name });
  });

  // Fokus + Drag + Maximieren
  el.addEventListener('mousedown', () => focusWindow(name));
  makeDraggable(el, el.querySelector('.win-title'), name);
  el.querySelector('.win-title').addEventListener('dblclick', e => {
    if (!e.target.closest('.win-btn')) toggleMaximize(name);
  });
  el.querySelector('.max').addEventListener('click', e => { e.stopPropagation(); toggleMaximize(name); });
  el.querySelector('.detach').addEventListener('click', e => { e.stopPropagation(); closeWindow(name); });
  el.querySelector('.paste')?.addEventListener('click', e => { e.stopPropagation(); openPaste(name); }); // nur Touch
  el.querySelector('.copy')?.addEventListener('click', e => { e.stopPropagation(); openCopy(name); });   // nur Touch

  // Rechtsklick UND Mittelklick fügen ein — wie in einem echten Terminal (kein Menü).
  termEl.addEventListener('contextmenu', e => { e.preventDefault(); focusWindow(name); smartPaste(name); });
  termEl.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // Auto-Scroll unterdrücken
  termEl.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); focusWindow(name); smartPaste(name); } });

  // ---- Markieren mit der Maus ----
  // tmux läuft mit "mouse on", darum reicht xterm Mausereignisse an tmux weiter statt selbst
  // zu markieren — und tmux' eigene Auswahl landet nur im tmux-Puffer, nie in der
  // Zwischenablage. Also unterscheiden wir hier selbst: ein ZUG (Maus bewegt sich bei
  // gedrückter linker Taste) wird xterm als Shift-Zug nachgereicht, denn nur der erzwingt
  // dessen eigene Auswahl (shouldForceSelection). Ein reiner KLICK ohne Bewegung geht
  // unverändert an tmux — Pane wählen und Klicks in TUIs bleiben also erhalten.
  const forceMod = IS_MAC ? { altKey: true } : { shiftKey: true };
  const replay = (src, type, extra = {}) => {
    const ev = new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window,
      clientX: src.clientX, clientY: src.clientY, screenX: src.screenX, screenY: src.screenY,
      button: 0, buttons: type === 'mouseup' ? 0 : 1, detail: src.detail, ...extra,
    });
    ev.replayed = true; // damit unser eigener Handler ihn durchlässt
    src.target.dispatchEvent(ev);
  };
  let pendDown = null, dragging = false;
  const onMoveSel = e => {
    if (!pendDown || dragging) return;
    if (Math.abs(e.clientX - pendDown.clientX) < 4 && Math.abs(e.clientY - pendDown.clientY) < 4) return;
    dragging = true;
    replay(pendDown, 'mousedown', forceMod); // ab hier markiert xterm selbst und hört dafür
    term.focus();                            // am Document auf die echten Maus-Events
  };
  // Kopiert wird immer erst im nächsten Tick: beim Ziehen läuft dieser Handler (Capture am
  // window) noch VOR dem Document-Handler von xterm, der die Auswahl abschliesst.
  const copyAfterUp = () => setTimeout(() => { if (term.hasSelection()) copySelection(name); }, 0);
  const onUpSel = () => {
    removeEventListener('mousemove', onMoveSel, true);
    removeEventListener('mouseup', onUpSel, true);
    const down = pendDown;
    pendDown = null;
    if (!down) { copyAfterUp(); return; }         // Shift-Zug: xterm hat selbst markiert
    if (dragging) { dragging = false; copyAfterUp(); return; }
    replay(down, 'mousedown');                    // Klick ohne Bewegung → unverändert an tmux
    replay(down, 'mouseup');
    term.focus();
  };
  termEl.addEventListener('mousedown', e => {
    if (e.replayed || e.button !== 0) return;
    dragging = false;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) { // xterm markiert selbst — nur zuschauen
      pendDown = null;
      addEventListener('mouseup', onUpSel, true);
      return;
    }
    e.preventDefault(); e.stopPropagation(); // zurückhalten, bis klar ist: Klick oder Zug?
    focusWindow(name);                       // macht sonst der Bubble-Handler am Fenster
    pendDown = e;
    addEventListener('mousemove', onMoveSel, true);
    addEventListener('mouseup', onUpSel, true);
  }, true);
  el.querySelector('.kill').addEventListener('click', e => {
    e.stopPropagation();
    if (confirm(`${name} wirklich BEENDEN? Der Agent wird gekillt.`))
      api.kill(name).then(() => { forgetMeta(name); refresh(); });
  });

  windows.set(name, { el, term, fit, ws, ro, sendResize });
  focusWindow(name);
  term.focus();
  refresh();
}

function focusWindow(name) {
  const w = windows.get(name);
  if (!w) return;
  document.querySelectorAll('.win').forEach(x => x.classList.remove('focused'));
  w.el.classList.add('focused');
  w.el.style.zIndex = ++zTop;
  focusedName = name;
  clearUnread(name);
}

function closeWindow(name) { // nur Ansicht — tmux-Session läuft weiter
  const w = windows.get(name);
  if (!w) return;
  w.ro.disconnect();
  try { w.ws.close(); } catch {}
  w.term.dispose();
  w.el.remove();
  windows.delete(name);
  if (focusedName === name) focusedName = null;
  refresh();
}

async function onDisconnect(name, ev) {
  const w = windows.get(name);
  if (!w || w.el.querySelector('.win-overlay')) return;
  const sessions = await api.list().catch(() => []);
  const alive = sessions.some(s => s.name === name);
  if (!alive) { closeWindow(name); refresh(); return; } // Session beendet → Fenster weg
  const ov = document.createElement('div');
  ov.className = 'win-overlay';
  ov.innerHTML = `<div class="big">── VERBINDUNG GETRENNT ──</div>
    <div class="dim">Die Session läuft auf pve weiter.</div>
    <button class="btn">[ RECONNECT ]</button>`;
  ov.querySelector('button').addEventListener('click', () => { closeWindow(name); openWindow(name); });
  w.el.appendChild(ov);
}

function makeDraggable(el, handle, name) { // Pointer-Events: funktioniert mit Maus UND Finger (Tablet)
  handle.addEventListener('pointerdown', e => {
    if (e.target.closest('.win-btn') || el.classList.contains('maximized') || isPhone()) return;
    const sx = e.clientX - el.offsetLeft, sy = e.clientY - el.offsetTop;
    const move = ev => { // beim Ziehen im Desktop bleiben (Titelleiste immer erreichbar)
      const maxL = Math.max(0, desktop.clientWidth - el.offsetWidth);
      const maxT = Math.max(0, desktop.clientHeight - 30);
      el.style.left = Math.min(Math.max(0, ev.clientX - sx), maxL) + 'px';
      el.style.top = Math.min(Math.max(0, ev.clientY - sy), maxT) + 'px';
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      saveWinGeo(name, el);
    };
    try { handle.setPointerCapture(e.pointerId); } catch { /* z.B. Pointer schon weg */ }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

function toggleMaximize(name) {
  const w = windows.get(name);
  if (!w || isPhone()) return; // am Handy ist ohnehin alles Vollbild
  w.el.classList.toggle('maximized');
  clampWindow(w.el); // beim Wiederherstellen einfangen — die alte Position kann off-screen liegen
  saveWinGeo(name, w.el); // der ResizeObserver fittet das Terminal gleich nach
  focusWindow(name);
}

// Browser-Fenster oder Taskbar aendern die Desktop-Groesse → alle Fenster einfangen.
new ResizeObserver(() => windows.forEach(w => clampWindow(w.el))).observe(desktop);

// ---------- Aktivität + Hover-Vorschau ----------
const unread = new Set(); // Sessions mit neuer Ausgabe, deren Fenster gerade nicht im Fokus ist
function markUnread(name) {
  if (unread.has(name)) return;
  unread.add(name);
  const c = sessionList.querySelector(`.task-chip[data-name="${name}"]`);
  if (c) c.classList.add('unread');
}
function clearUnread(name) {
  if (!unread.delete(name)) return;
  const c = sessionList.querySelector(`.task-chip[data-name="${name}"]`);
  if (c) c.classList.remove('unread');
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && focusedName) clearUnread(focusedName);
});

// Chip-Hover: nach kurzer Pause die letzten Terminal-Zeilen als Live-Vorschau einblenden.
const peek = document.createElement('pre');
peek.id = 'peek';
peek.hidden = true;
document.body.appendChild(peek);
let peekTimer = null, peekFor = null;
function hidePeek() { clearTimeout(peekTimer); peek.hidden = true; peekFor = null; }
function armPeek(chip, name) {
  if (!matchMedia('(hover: hover)').matches) return; // Touch hat kein Hover
  chip.addEventListener('mouseenter', () => {
    clearTimeout(peekTimer);
    peekFor = name;
    peekTimer = setTimeout(async () => {
      let txt = '';
      try { txt = await fetch('/api/sessions/' + name + '/preview').then(r => r.text()); } catch { return; }
      if (peekFor !== name) return; // Maus ist längst woanders
      peek.textContent = txt.replace(/\s+$/, '') || '— leer —';
      peek.hidden = false;
      const r = chip.getBoundingClientRect();
      peek.style.left = Math.max(6, Math.min(r.left, innerWidth - peek.offsetWidth - 6)) + 'px';
      peek.style.bottom = (innerHeight - r.top + 8) + 'px';
    }, 350);
  });
  chip.addEventListener('mouseleave', hidePeek);
  chip.addEventListener('mousedown', hidePeek);
}

// ---------- Taskbar / Session-Liste ----------
function fmtAge(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return 'neu';
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  return h < 24 ? h + 'h' + (m % 60) + 'm' : Math.floor(h / 24) + 'd' + (h % 24) + 'h';
}

function makeChip(s) {
  const m = metaOf(s.name);
  const isClaude = /claude|node/.test(s.cmd);
  const chip = document.createElement('div');
  chip.className = 'task-chip' + (windows.has(s.name) ? ' open' : '') +
    (m.color ? ' tinted' : '') + (unread.has(s.name) ? ' unread' : '');
  chip.dataset.name = s.name;
  if (m.color) chip.style.setProperty('--chip', m.color);
  chip.title = `${s.name}${m.alias ? ' „' + m.alias + '"' : ''} · läuft seit ${fmtAge(s.created)} · Prozess: ${s.cmd}` + (windows.has(s.name) ? '' : ' · klicken zum Öffnen');
  chip.innerHTML = `<span class="led ${isClaude ? 'claude' : (s.attached ? 'active' : '')}"></span>
    <span class="chip-name">${esc(m.alias || s.name)}</span><span class="dim">${esc(s.cmd)} · ${fmtAge(s.created)}</span>
    <span class="chip-menu" title="Name / Farbe / Ordner">⋯</span>
    <span class="chip-kill" title="Session beenden">✕</span>`;
  chip.addEventListener('click', e => {
    if (e.target.classList.contains('chip-kill')) {
      if (confirm(`${s.name} wirklich BEENDEN? Der Agent wird gekillt.`))
        api.kill(s.name).then(() => { forgetMeta(s.name); closeWindow(s.name); refresh(); });
    } else if (e.target.classList.contains('chip-menu')) {
      openChipMenu(s.name, e.target);
    } else openWindow(s.name);
  });
  armPeek(chip, s.name);
  return chip;
}

let taskbarSig = ''; // nur neu rendern, wenn sich wirklich etwas geändert hat (kein Hover-Flackern)
function renderTaskbar(sessions) {
  const sig = JSON.stringify([
    sessions.map(s => [s.name, s.cmd, s.attached, Math.floor((Date.now() - s.created) / 60000)]),
    agentMeta, folders, [...windows.keys()], [...unread],
  ]);
  if (sig === taskbarSig) return;
  taskbarSig = sig;
  hidePeek();
  sessionList.innerHTML = '';
  const valid = new Set(folders.map(f => f.id));
  const grouped = new Map();  // folderId -> [session]
  const loose = [];
  for (const s of sessions) {
    const fid = metaOf(s.name).folder;
    if (fid && valid.has(fid)) (grouped.get(fid) || grouped.set(fid, []).get(fid)).push(s);
    else loose.push(s);
  }

  for (const f of folders) {                       // alle Ordner zeigen — auch leere (zum Befüllen/Löschen)
    const box = document.createElement('div');
    box.className = 'folder' + (f.color ? ' tinted' : '');
    if (f.color) box.style.setProperty('--chip', f.color);
    const head = document.createElement('div');
    head.className = 'folder-head';
    head.innerHTML = `<span class="folder-name" title="Umbenennen">▣ ${esc(f.name)}</span><span class="folder-menu" title="Farbe">⋯</span><span class="folder-del" title="Ordner löschen">✕</span>`;
    head.querySelector('.folder-name').addEventListener('click', () => renameFolder(f));
    head.querySelector('.folder-menu').addEventListener('click', e => openFolderMenu(f, e.target));
    head.querySelector('.folder-del').addEventListener('click', () => deleteFolder(f));
    box.appendChild(head);
    const chips = document.createElement('div');
    chips.className = 'folder-chips';
    const list = grouped.get(f.id) || [];
    if (list.length) list.forEach(s => chips.appendChild(makeChip(s)));
    else chips.innerHTML = '<span class="folder-empty dim">— leer —</span>';
    box.appendChild(chips);
    sessionList.appendChild(box);
  }
  loose.forEach(s => sessionList.appendChild(makeChip(s)));
}

const winTitle = name => 'C:\\PVE\\' + (metaOf(name).alias || name).toUpperCase();

let metaPoll = 0;
async function refresh() {
  let sessions = [];
  try { sessions = await api.list(); } catch { return; }
  // Meta toter Sessions lokal vergessen — sonst würde der nächste pushMeta sie wiederbeleben.
  for (const k in agentMeta) if (!sessions.some(s => s.name === k)) delete agentMeta[k];
  if (++metaPoll % 3 === 0) await loadServerMeta(); // ~12s: Änderungen anderer Geräte übernehmen
  document.getElementById('session-count').textContent = sessions.length;
  renderTaskbar(sessions);

  for (const s of sessions) { // offene Fenster-Titel mit laufendem Prozess aktualisieren
    const w = windows.get(s.name);
    if (!w) continue;
    const isClaude = /claude|node/.test(s.cmd);
    w.el.querySelector('.t-name').textContent = winTitle(s.name);
    w.el.querySelector('.t-cmd').textContent = '[' + s.cmd + ']';
    w.el.querySelector('.win-title .led').className = 'led' + (isClaude ? '' : ' idle');
  }
}

// ---------- Ordner anlegen / umbenennen / löschen ----------
function createFolder(name) {
  const f = { id: newFolderId(), name: name.trim() };
  folders.push(f); pushMeta();
  return f;
}
// Immer das LIVE-Objekt per id auflösen: loadServerMeta kann `folders` ausgetauscht haben,
// während die Taskbar-Listener noch Closures auf die alten Objekte halten.
const liveFolder = f => folders.find(x => x.id === f.id);

function renameFolder(f) {
  const cur = liveFolder(f);
  if (!cur) return;
  const nm = prompt('Ordner umbenennen:', cur.name);
  if (nm && nm.trim()) { cur.name = nm.trim(); pushMeta(); refresh(); }
}
function deleteFolder(f) {
  const cur = liveFolder(f);
  if (!cur) return;
  if (!confirm(`Ordner "${cur.name}" löschen? Die Agents bleiben bestehen und werden wieder lose.`)) return;
  folders = folders.filter(x => x.id !== cur.id);
  for (const k in agentMeta) if (agentMeta[k].folder === cur.id) delete agentMeta[k].folder;
  pushMeta(); refresh();
}
document.getElementById('btn-new-folder').addEventListener('click', () => {
  const nm = prompt('Name des neuen Ordners:');
  if (nm && nm.trim()) { createFolder(nm); refresh(); }
});

// ---------- Chip-Menü: Farbe wählen + in Ordner einsortieren ----------
const chipMenu = document.createElement('div');
chipMenu.id = 'chip-menu';
chipMenu.hidden = true;
document.body.appendChild(chipMenu);
let chipMenuTarget = null;

function placeMenu(anchor) { // über dem Anker aufklappen (Taskbar ist unten)
  chipMenu.hidden = false;
  const r = anchor.getBoundingClientRect();
  chipMenu.style.maxHeight = Math.max(120, r.top - 12) + 'px'; // nie über den oberen Rand hinaus
  chipMenu.style.left = Math.max(6, Math.min(r.left, innerWidth - chipMenu.offsetWidth - 6)) + 'px';
  chipMenu.style.bottom = (innerHeight - r.top + 6) + 'px';
}

function openChipMenu(name, anchor) {
  chipMenuTarget = name;
  chipMenu.onclick = null; // evtl. aktiver Ordner-Modus
  const m = metaOf(name);
  chipMenu.innerHTML = `
    <div class="cm-sec">AGENT ${esc(name.replace(PREFIX_RE, '#'))}</div>
    <div class="cm-folder cm-rename">✎ ${m.alias ? esc(m.alias) + ' — umbenennen' : 'Namen vergeben'} …</div>
    <div class="cm-sec">FARBE</div>
    <div class="cm-colors">
      ${CHIP_COLORS.map(c => `<span class="cm-color${m.color === c ? ' sel' : ''}" data-c="${c}" style="background:${c}"></span>`).join('')}
      <span class="cm-color cm-none${m.color ? '' : ' sel'}" data-c="" title="Standardfarbe">✕</span>
    </div>
    <div class="cm-sec">ORDNER</div>
    <div class="cm-folders">
      <div class="cm-folder${m.folder ? '' : ' sel'}" data-f="">— kein Ordner —</div>
      ${folders.map(f => `<div class="cm-folder${m.folder === f.id ? ' sel' : ''}" data-f="${f.id}">▣ ${esc(f.name)}</div>`).join('')}
      <div class="cm-folder cm-new">+ neuer Ordner …</div>
    </div>`;
  placeMenu(anchor);
}
const PREFIX_RE = /^agent-/;
function closeChipMenu() { chipMenu.hidden = true; chipMenuTarget = null; }

// Ordner-Menü (Farbe) — nutzt dasselbe Popup-Element im „Ordner-Modus"
function openFolderMenu(f, anchor) {
  const cur = liveFolder(f);
  if (!cur) return;
  chipMenuTarget = null;
  chipMenu.innerHTML = `
    <div class="cm-sec">ORDNER „${esc(cur.name)}"</div>
    <div class="cm-colors">
      ${CHIP_COLORS.map(c => `<span class="cm-color${cur.color === c ? ' sel' : ''}" data-c="${c}" style="background:${c}"></span>`).join('')}
      <span class="cm-color cm-none${cur.color ? '' : ' sel'}" data-c="" title="Standardfarbe">✕</span>
    </div>`;
  chipMenu.onclick = e => {
    const col = e.target.closest('.cm-color');
    if (!col) return;
    const live = liveFolder(cur);
    if (live) { if (col.dataset.c) live.color = col.dataset.c; else delete live.color; }
    chipMenu.onclick = null;
    pushMeta(); closeChipMenu(); refresh();
  };
  placeMenu(anchor);
}

chipMenu.addEventListener('click', e => {
  const name = chipMenuTarget;
  if (!name) return;
  const m = metaOf(name);
  if (e.target.closest('.cm-rename')) {
    const nm = prompt(`Anzeigename für ${name} (leer = zurücksetzen):`, m.alias || '');
    if (nm !== null) {
      if (nm.trim()) m.alias = nm.trim().slice(0, 40); else delete m.alias;
      pushMeta();
    }
    closeChipMenu(); refresh(); return;
  }
  const col = e.target.closest('.cm-color');
  if (col) {
    if (col.dataset.c) m.color = col.dataset.c; else delete m.color;
    pushMeta(); closeChipMenu(); refresh(); return;
  }
  if (e.target.closest('.cm-new')) {
    const nm = prompt('Name des neuen Ordners:');
    if (nm && nm.trim()) { m.folder = createFolder(nm).id; pushMeta(); }
    closeChipMenu(); refresh(); return;
  }
  const fol = e.target.closest('.cm-folder');
  if (fol) {
    if (fol.dataset.f) m.folder = fol.dataset.f; else delete m.folder;
    pushMeta(); closeChipMenu(); refresh();
  }
});
addEventListener('mousedown', e => {
  if (!chipMenu.hidden && !chipMenu.contains(e.target) && !e.target.classList.contains('chip-menu')) closeChipMenu();
});
addEventListener('keydown', e => { if (!chipMenu.hidden && e.key === 'Escape') closeChipMenu(); });

// ---------- File-Upload (Button oder Drag&Drop) ----------
const toasts = document.createElement('div');
toasts.id = 'toasts';
document.body.appendChild(toasts);

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  toasts.appendChild(t);
  return t;
}

// Zwischenablage-Bilder kommen oft als namenloser Blob → sinnvollen Namen + Endung geben.
function namedFile(file) {
  if (file.name) return file;
  const ext = ((file.type || '').split('/')[1] || 'bin').replace('+xml', '');
  try { return new File([file], `paste-${Date.now()}.${ext}`, { type: file.type }); }
  catch { return file; } // sehr alte Browser ohne File-Konstruktor
}

// opts: { sessionName } → Pfad in die Session tippen (Drag&Drop aufs Fenster);
//       { dir }         → in diesen /uploads-Unterordner laden (Datei-Manager).
function uploadFile(file, opts = {}) {
  file = namedFile(file);
  return new Promise(resolve => {
    const t = toast(`⇪ ${file.name} …`);
    const xhr = new XMLHttpRequest();
    let url = '/api/upload?name=' + encodeURIComponent(file.name);
    if (opts.dir != null) url += '&dir=' + encodeURIComponent(opts.dir);
    xhr.open('POST', url);
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = e => {
      if (e.lengthComputable) t.textContent = `⇪ ${file.name} ${Math.round(e.loaded / e.total * 100)}%`;
    };
    xhr.onload = () => {
      let r = {}; try { r = JSON.parse(xhr.responseText); } catch {}
      if (xhr.status === 200 && r.path) {
        t.textContent = `✓ ${r.path}`;
        t.classList.add('ok');
        const w = windows.get(opts.sessionName); // Pfad in die Session tippen (ohne Enter)
        if (w && w.ws.readyState === 1) w.ws.send(JSON.stringify({ t: 'i', d: r.path + ' ' }));
      } else {
        t.textContent = `✗ ${file.name}: ${r.error || 'HTTP ' + xhr.status}`;
        t.classList.add('err');
      }
      setTimeout(() => t.remove(), 8000);
      resolve(xhr.status === 200 && r.path);
    };
    xhr.onerror = () => { t.textContent = `✗ ${file.name}: Netzwerkfehler`; t.classList.add('err'); setTimeout(() => t.remove(), 8000); resolve(false); };
    xhr.send(file);
  });
}

async function uploadFiles(files, opts = {}) {
  for (const f of files) await uploadFile(f, opts); // sequentiell, der Reihe nach
}

document.getElementById('btn-files').addEventListener('click', () => openFileManager());

// ---------- Datei-Manager (alles unter /root/uploads) ----------
const fileInput = document.getElementById('file-input');
let fmPath = '';        // aktueller Pfad relativ zu /root/uploads
let fmSeq = 0;          // letzter Klick gewinnt — langsame Antworten dürfen nicht zurückspringen

const fmModal = document.createElement('div');
fmModal.id = 'fm-modal';
fmModal.hidden = true;
fmModal.innerHTML = `
  <div class="fm-box">
    <div class="fm-head">
      <span class="fm-title">▣ FILE MANAGER <span class="dim">/root/uploads</span></span>
      <button class="win-btn" id="fm-close" title="Schliessen">✕</button>
    </div>
    <div class="fm-bar">
      <div class="fm-crumbs" id="fm-crumbs"></div>
      <button class="btn fm-act" id="fm-mkdir">[ + ORDNER ]</button>
      <button class="btn fm-act" id="fm-upload">[ ⇪ HOCHLADEN ]</button>
    </div>
    <div class="fm-list" id="fm-list"></div>
    <div class="fm-foot dim" id="fm-foot">Tipp: Dateien hierher ziehen lädt sie in den aktuellen Ordner.</div>
  </div>`;
document.body.appendChild(fmModal);
const fmList = fmModal.querySelector('#fm-list');
const fmCrumbs = fmModal.querySelector('#fm-crumbs');

function fmFmtSize(n) {
  if (n < 1024) return n + ' B';
  const u = ['KB', 'MB', 'GB', 'TB']; let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
}

async function fmReload() {
  const seq = ++fmSeq;
  let data;
  try { data = await api.files(fmPath); } catch { data = { error: 'Netzwerkfehler' }; }
  if (seq !== fmSeq) return; // eine neuere Navigation ist unterwegs — deren Ergebnis gewinnt
  if (data.error) { fmList.innerHTML = `<div class="fm-empty err">✗ ${esc(data.error)}</div>`; return; }
  fmPath = data.path || '';

  // Breadcrumb: uploads / ordner / unterordner
  const parts = fmPath ? fmPath.split('/') : [];
  fmCrumbs.innerHTML = '';
  const mkCrumb = (label, rel) => {
    const a = document.createElement('span');
    a.className = 'fm-crumb';
    a.textContent = label;
    a.addEventListener('click', () => { fmPath = rel; fmReload(); });
    fmCrumbs.appendChild(a);
  };
  mkCrumb('uploads', '');
  parts.forEach((p, i) => {
    const sep = document.createElement('span'); sep.className = 'fm-sep'; sep.textContent = '/';
    fmCrumbs.appendChild(sep);
    mkCrumb(p, parts.slice(0, i + 1).join('/'));
  });

  // Fusszeile: Zähler statt statischem Tipp
  const nd = data.entries.filter(x => x.dir).length;
  fmModal.querySelector('#fm-foot').textContent =
    `${nd} Ordner · ${data.entries.length - nd} Dateien — Dateien hierher ziehen lädt sie in den aktuellen Ordner.`;

  // Liste
  fmList.innerHTML = '';
  if (!data.entries.length) { fmList.innerHTML = '<div class="fm-empty dim">— leer —</div>'; return; }
  for (const e of data.entries) {
    const rel = (fmPath ? fmPath + '/' : '') + e.name;
    const row = document.createElement('div');
    row.className = 'fm-row' + (e.dir ? ' is-dir' : '');
    row.innerHTML = `
      <span class="fm-icon">${e.dir ? '▣' : '·'}</span>
      <span class="fm-name">${esc(e.name)}</span>
      <span class="fm-meta dim">${e.dir ? '' : fmFmtSize(e.size)} · ${fmtAge(e.mtime)}</span>
      ${e.dir ? '' : '<button class="fm-btn fm-dl" title="Herunterladen">↓</button>'}
      <button class="fm-btn fm-ren" title="Umbenennen">✎</button>
      <button class="fm-del" title="Löschen">✕</button>`;
    if (e.dir) row.querySelector('.fm-name').addEventListener('click', () => { fmPath = rel; fmReload(); });
    const dl = row.querySelector('.fm-dl');
    if (dl) dl.addEventListener('click', ev => {
      ev.stopPropagation();
      const a = document.createElement('a');
      a.href = '/api/files/download?path=' + encodeURIComponent(rel);
      a.download = e.name;
      a.click();
    });
    row.querySelector('.fm-ren').addEventListener('click', async ev => {
      ev.stopPropagation();
      const nm = prompt('Neuer Name:', e.name);
      if (!nm || nm === e.name) return;
      const r = await api.rename(rel, nm);
      if (r.error) toast(`✗ ${r.error}`).classList.add('err'); else fmReload();
    });
    row.querySelector('.fm-del').addEventListener('click', async ev => {
      ev.stopPropagation();
      if (!confirm(`${e.name}${e.dir ? ' (Ordner samt Inhalt)' : ''} wirklich löschen?`)) return;
      const r = await api.rm(rel);
      if (r.error) toast(`✗ ${r.error}`).classList.add('err'); else fmReload();
    });
    fmList.appendChild(row);
  }
}

function openFileManager() { fmModal.hidden = false; fmReload(); }
function closeFileManager() { fmModal.hidden = true; }

fmModal.querySelector('#fm-close').addEventListener('click', closeFileManager);
fmModal.addEventListener('mousedown', e => { if (e.target === fmModal) closeFileManager(); });
addEventListener('keydown', e => { if (!fmModal.hidden && e.key === 'Escape') closeFileManager(); });

fmModal.querySelector('#fm-mkdir').addEventListener('click', async () => {
  const name = prompt('Name des neuen Ordners:');
  if (!name) return;
  const r = await api.mkdir(fmPath, name);
  if (r.error) toast(`✗ ${r.error}`).classList.add('err'); else fmReload();
});

fmModal.querySelector('#fm-upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  await uploadFiles(files, { dir: fmPath }); // in den offenen Ordner laden
  if (!fmModal.hidden) fmReload();
});

// Drag&Drop direkt in den Manager → in den aktuellen Ordner laden
fmModal.querySelector('.fm-box').addEventListener('dragover', e => { e.preventDefault(); fmModal.classList.add('dropping'); });
fmModal.querySelector('.fm-box').addEventListener('dragleave', e => { if (!fmModal.querySelector('.fm-box').contains(e.relatedTarget)) fmModal.classList.remove('dropping'); });
fmModal.querySelector('.fm-box').addEventListener('drop', async e => {
  e.preventDefault();
  fmModal.classList.remove('dropping');
  if (!e.dataTransfer.files.length) return;
  await uploadFiles([...e.dataTransfer.files], { dir: fmPath });
  if (!fmModal.hidden) fmReload();
});

// Browser soll gedroppte Dateien ausserhalb der Fenster nicht selbst öffnen
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

// ---------- Paste-Dialog — der Touch-Weg (Handy/Tablet) ----------
// Am Desktop ist Einfügen terminal-nativ (Strg+V / Rechtsklick / Mittelklick). Auf Touch
// gibt es davon nichts: ein rohes Terminal-Canvas nimmt dort keinen Zwischenablage-Inhalt
// an. Darum öffnet langes Drücken (oder der ⇪-Knopf) dieses <textarea> — dort einfügen
// (lange drücken → Einfügen) und per term.paste() in die Session schicken. Das respektiert
// den Bracketed-Paste-Modus, d.h. mehrzeilige Prompts landen in Claude als EIN Block statt
// Zeile-für-Zeile-Enter. 📎 hängt Kamera/Galerie/Datei an — hochladen, Pfad in die Session.
let pasteTarget = null;
const pasteModal = document.createElement('div');
pasteModal.id = 'paste-modal';
pasteModal.hidden = true;
pasteModal.innerHTML = `
  <div class="paste-box">
    <div class="paste-head">
      <span>⇪ EINFÜGEN → <span id="paste-target"></span></span>
      <button class="win-btn" id="paste-close" title="Abbrechen">✕</button>
    </div>
    <textarea id="paste-text" placeholder="Hier Text einfügen (lange drücken → Einfügen) oder tippen. Über 📎 lädst du ein Bild oder eine Datei hoch — der Pfad landet in der Session."
      spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"></textarea>
    <div class="paste-actions">
      <label class="btn paste-attach" title="Bild oder Datei anhängen (Kamera/Galerie) — wird hochgeladen, Pfad landet in der Session">📎 BILD/DATEI<input type="file" id="paste-file" multiple hidden></label>
      <label class="paste-enter"><input type="checkbox" id="paste-enter"> + Enter</label>
      <button class="btn" id="paste-send">[ EINFÜGEN ]</button>
    </div>
  </div>`;
document.body.appendChild(pasteModal);
const pasteText = pasteModal.querySelector('#paste-text');
const pasteFile = pasteModal.querySelector('#paste-file');

// Datei-Anhang aus dem Dialog: hochladen → Pfad in die Ziel-Session tippen.
pasteFile.addEventListener('change', async () => {
  const files = [...pasteFile.files];
  pasteFile.value = '';
  if (files.length && pasteTarget) {
    const target = pasteTarget;
    closePaste();
    await uploadFiles(files, { sessionName: target });
  }
});

// Bild direkt ins Textfeld einfügen → hochladen statt als Text; reiner Text läuft normal weiter.
pasteText.addEventListener('paste', e => {
  const imgs = imagesFromClipboard(e.clipboardData);
  if (imgs.length && pasteTarget) { e.preventDefault(); uploadFiles(imgs, { sessionName: pasteTarget }); }
});

function openPaste(name) {
  pasteTarget = name;
  focusWindow(name);
  pasteModal.querySelector('#paste-target').textContent = name.toUpperCase();
  pasteText.value = '';
  pasteModal.querySelector('#paste-enter').checked = false;
  pasteModal.hidden = false;
  // Wenn der Browser Clipboard-Lesen erlaubt: gleich vorbefüllen (iOS fragt ggf. nach / verweigert still).
  if (navigator.clipboard && navigator.clipboard.readText)
    navigator.clipboard.readText().then(t => { if (t && !pasteText.value) pasteText.value = t; }).catch(() => {});
  pasteText.focus();
}

function closePaste() { pasteModal.hidden = true; pasteTarget = null; }

function sendPaste() {
  const name = pasteTarget;
  const w = windows.get(name);
  const txt = pasteText.value;
  if (txt && (!w || w.ws.readyState !== 1)) { // nicht still schlucken — Text bleibt im Dialog
    flash('✗ Verbindung getrennt — Text nicht gesendet', 'err');
    return;
  }
  if (w && w.ws.readyState === 1 && txt) {
    w.term.paste(txt);                                                   // löst term.onData aus → geht über die WS
    if (pasteModal.querySelector('#paste-enter').checked)
      w.ws.send(JSON.stringify({ t: 'i', d: '\r' }));                    // Bracketed-Paste schickt nicht selbst ab
  }
  closePaste();
  if (w) { focusWindow(name); w.term.focus(); }
}

pasteModal.querySelector('#paste-send').addEventListener('click', sendPaste);
pasteModal.querySelector('#paste-close').addEventListener('click', closePaste);
pasteModal.addEventListener('mousedown', e => { if (e.target === pasteModal) closePaste(); }); // Klick auf Backdrop
addEventListener('keydown', e => { if (!pasteModal.hidden && e.key === 'Escape') closePaste(); });

// ---------- Copy-Dialog — der Touch-Weg (Handy/Tablet) ----------
// Am Desktop markiert man direkt im Terminal (Ziehen) und es wird sofort kopiert. Auf Touch
// geht das nicht: es gibt keinen Maus-Zug, und tmux (mouse on) frisst Wischgesten fürs
// Scrollen. Darum holen wir den Verlauf per capture-pane in ein readonly-<textarea> — dort
// markiert man Teile von Hand oder kopiert mit einem Tipp alles.
let copyTarget = null;
const copyModal = document.createElement('div');
copyModal.id = 'copy-modal';
copyModal.hidden = true;
copyModal.innerHTML = `
  <div class="copy-box">
    <div class="copy-head">
      <span>⧉ KOPIEREN ← <span id="copy-target"></span></span>
      <button class="win-btn" id="copy-close" title="Schliessen">✕</button>
    </div>
    <textarea id="copy-text" readonly spellcheck="false"></textarea>
    <div class="copy-actions">
      <span class="dim" id="copy-hint">Text lange drücken zum Markieren — oder unten alles kopieren.</span>
      <button class="btn" id="copy-all">[ ALLES KOPIEREN ]</button>
    </div>
  </div>`;
document.body.appendChild(copyModal);
const copyText = copyModal.querySelector('#copy-text');

async function openCopy(name) {
  copyTarget = name;
  focusWindow(name);
  copyModal.querySelector('#copy-target').textContent = name.toUpperCase();
  copyText.value = '… wird geladen …';
  copyModal.hidden = false;
  let txt = '';
  try { txt = await api.capture(name); } catch { copyText.value = '✗ Konnte Inhalt nicht laden.'; return; }
  if (copyTarget !== name) return;                   // inzwischen umgeschaltet/geschlossen
  copyText.value = txt.replace(/\n+$/, '') + '\n';   // trailing Leerzeilen weg
  copyText.scrollTop = copyText.scrollHeight;        // ans Ende (aktuellste Zeile)
}
function closeCopy() { copyModal.hidden = true; copyTarget = null; }

copyModal.querySelector('#copy-all').addEventListener('click', async () => {
  const ok = await writeClipboard(copyText.value);
  const hint = copyModal.querySelector('#copy-hint');
  hint.textContent = ok ? '✓ In die Zwischenablage kopiert.' : '✗ Kopieren blockiert — Text von Hand markieren.';
  hint.style.color = ok ? 'var(--green)' : 'var(--red)';
});
copyModal.querySelector('#copy-close').addEventListener('click', closeCopy);
copyModal.addEventListener('mousedown', e => { if (e.target === copyModal) closeCopy(); });
addEventListener('keydown', e => { if (!copyModal.hidden && e.key === 'Escape') closeCopy(); });

// ---------- Bild aus der Zwischenablage einfügen (global) ----------
// Kopiert man am Computer ein Bild und drückt Strg+V (oder Strg+Umsch+V), wird es in die
// fokussierte Session hochgeladen und der Pfad getippt. Reiner Text bleibt unangetastet —
// den fügt xterm bzw. smartPaste() direkt ein.
function imagesFromClipboard(dt) {
  const out = [];
  if (dt && dt.items) for (const it of dt.items) if (it.kind === 'file') { const f = it.getAsFile(); if (f) out.push(f); }
  return out;
}
addEventListener('paste', e => {
  if (e.target === pasteText) return; // im Paste-Textfeld erledigt das dessen eigener Handler
  const imgs = imagesFromClipboard(e.clipboardData);
  if (!imgs.length) return;
  const target = (!pasteModal.hidden && pasteTarget) || focusedName;
  if (!target) { toast('✗ Kein Fenster im Fokus — erst Terminal anklicken').classList.add('err'); return; }
  e.preventDefault();
  uploadFiles(imgs, { sessionName: target });
});

// In die Zwischenablage schreiben: Clipboard-API (https/localhost), sonst execCommand-Fallback
// über ein Wegwerf-Textarea (funktioniert auch bei Zugriff über die rohe LAN-IP per http).
async function writeClipboard(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } }
  catch { /* http (kein Secure-Context) oder verweigert → Fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.focus(); ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  return ok;
}

// ---------- Copy/Paste — terminal-nativ, ohne Buttons/Dialoge ----------
// Kopieren: Shift+Maus ziehen markiert (tmux hat sonst die Maus) → mouseup kopiert sofort,
// zusätzlich Strg+Umsch+C. Einfügen: Strg+V / Rechtsklick / Mittelklick lesen die
// Zwischenablage (Text UND Bilder) direkt; Strg+Umsch+V nutzt den nativen Browser-Paste.
function flash(msg, cls = 'ok', ms = 2500) {
  const t = toast(msg);
  if (cls) t.classList.add(cls);
  setTimeout(() => t.remove(), ms);
  return t;
}

async function copySelection(name) {
  const w = windows.get(name);
  if (!w || !w.term.hasSelection()) return false;
  const ok = await writeClipboard(w.term.getSelection());
  if (ok) flash('⧉ Auswahl kopiert');
  else flash('✗ Kopieren blockiert (http?) — https://agents… nutzen', 'err');
  return ok;
}

async function smartPaste(name) {
  const w = windows.get(name);
  if (!w) return;
  if (w.ws.readyState !== 1) { flash('✗ Verbindung getrennt — erst [ RECONNECT ] klicken', 'err'); return; }
  focusWindow(name); w.term.focus();
  try {
    if (navigator.clipboard && navigator.clipboard.read) { // Text und Bilder (https/localhost)
      const items = await navigator.clipboard.read();
      for (const it of items) { // Bild in der Zwischenablage → hochladen, Pfad in die Session
        const img = it.types.find(t => t.startsWith('image/'));
        if (img) { uploadFiles([namedFile(await it.getType(img))], { sessionName: name }); return; }
      }
      for (const it of items) {
        if (it.types.includes('text/plain')) {
          const txt = await (await it.getType('text/plain')).text();
          if (txt) w.term.paste(txt);
          return;
        }
      }
      return; // Zwischenablage leer oder nur unbekannte Typen
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      const txt = await navigator.clipboard.readText();
      if (txt) w.term.paste(txt);
      return;
    }
  } catch { /* http (kein Secure-Context) oder verweigert */ }
  if (isTouch()) { openPaste(name); return; } // Touch hat kein Strg+Umsch+V → Dialog
  flash('✗ Zwischenablage blockiert — Strg+Umsch+V nutzen', 'err');
}

// ---------- Session-Shortcuts: Strg+Umsch+1…9 ----------
function focusSessionByIndex(i) {
  api.list().then(sessions => {
    sessions.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sessions[i]) openWindow(sessions[i].name);
  }).catch(() => {});
}
addEventListener('keydown', e => { // ausserhalb der Terminals (dort macht es der Key-Handler)
  if (e.defaultPrevented || !e.ctrlKey || !e.shiftKey) return;
  const d = /^Digit([1-9])$/.exec(e.code);
  if (d) { e.preventDefault(); focusSessionByIndex(Number(d[1]) - 1); }
});

// ---------- Hilfe-Dialog ----------
const helpModal = document.createElement('div');
helpModal.id = 'help-modal';
helpModal.hidden = true;
helpModal.innerHTML = `
  <div class="set-box help-box">
    <div class="set-head">
      <span>? HILFE — BEDIENUNG</span>
      <button class="win-btn" id="help-close" title="Schliessen">✕</button>
    </div>
    <div class="set-body">
      <div class="cm-sec">FENSTER</div>
      <div class="help-grid">
        <span>Titel ziehen</span><span>Fenster verschieben (Ecke: Grösse ändern)</span>
        <span>Doppelklick / ▢</span><span>Maximieren ↔ Wiederherstellen</span>
        <span>✕</span><span>Fenster schliessen — die Session läuft weiter</span>
        <span>KILL</span><span>Session wirklich beenden</span>
        <span class="dim" style="grid-column:1/-1">Position &amp; Grösse werden pro Agent gemerkt.</span>
      </div>
      <div class="cm-sec">KOPIEREN &amp; EINFÜGEN — wie ein echtes Terminal</div>
      <div class="help-grid">
        <span>Maus ziehen</span><span>Text markieren → wird sofort kopiert</span>
        <span>Klick (ohne Ziehen)</span><span>geht an tmux — Pane wählen, Klicks in TUIs</span>
        <span>Strg+Umsch+C</span><span>Markierte Auswahl kopieren (Mac: auch Cmd+C)</span>
        <span>Strg+C</span><span>bleibt SIGINT — bricht den Befehl ab, kopiert nie</span>
        <span>Strg+V / Rechtsklick</span><span>Einfügen (Text oder Bild)</span>
        <span>Mittelklick</span><span>Einfügen</span>
        <span>Strg+Umsch+V</span><span>Einfügen (nativ — auch über http)</span>
        <span>Handy: ⧉ / ⇪</span><span>Kopier-Dialog (Verlauf) / Einfügen-Dialog</span>
        <span>Handy: lange drücken</span><span>Einfügen-Dialog (Text, Bild, Datei)</span>
        <span class="dim" style="grid-column:1/-1">Bild in der Zwischenablage wird hochgeladen, der Pfad landet in der Session.</span>
      </div>
      <div class="cm-sec">TASTATUR</div>
      <div class="help-grid">
        <span>Strg+Umsch+1…9</span><span>Session 1…9 öffnen/fokussieren</span>
        <span>Esc</span><span>Menü/Dialog schliessen</span>
      </div>
      <div class="cm-sec">TASKBAR &amp; DATEIEN</div>
      <div class="help-grid">
        <span>⋯ am Chip</span><span>Agent umbenennen, Farbe, Ordner zuweisen</span>
        <span>Chip-Hover</span><span>Live-Vorschau der letzten Terminal-Zeilen</span>
        <span>● am Chip</span><span>neue Ausgabe in nicht fokussiertem Fenster</span>
        <span>Drag &amp; Drop</span><span>Datei aufs Fenster ziehen = Upload + Pfad tippen</span>
      </div>
    </div>
  </div>`;
document.body.appendChild(helpModal);
helpModal.querySelector('#help-close').addEventListener('click', () => { helpModal.hidden = true; });
helpModal.addEventListener('mousedown', e => { if (e.target === helpModal) helpModal.hidden = true; });
addEventListener('keydown', e => { if (!helpModal.hidden && e.key === 'Escape') helpModal.hidden = true; });
document.getElementById('btn-help').addEventListener('click', () => { helpModal.hidden = false; });

// ---------- Einstellungs-Dialog ----------
const setModal = document.createElement('div');
setModal.id = 'set-modal';
setModal.hidden = true;
setModal.innerHTML = `
  <div class="set-box">
    <div class="set-head">
      <span>⚙ EINSTELLUNGEN</span>
      <button class="win-btn" id="set-close" title="Schliessen">✕</button>
    </div>
    <div class="set-body">
      <div class="cm-sec">FARBSCHEMA</div>
      <div class="set-themes" id="set-themes"></div>
      <label class="set-row">EIGENE FARBE
        <input type="color" id="set-accent"></label>
      <div class="cm-sec">TERMINAL</div>
      <label class="set-row">SCHRIFT
        <select id="set-font">${Object.entries(FONTS).map(([id, f]) =>
          `<option value="${id}">${f.label}</option>`).join('')}</select></label>
      <label class="set-row">SCHRIFTGRÖSSE <span class="dim" id="set-fs-val"></span>
        <input type="range" id="set-fs" min="10" max="22" step="1"></label>
      <label class="set-row">CURSOR
        <select id="set-cursor">
          <option value="block">Block</option>
          <option value="bar">Strich</option>
          <option value="underline">Unterstrich</option>
        </select></label>
      <label class="set-row set-check"><input type="checkbox" id="set-blink"> Cursor blinkt</label>
      <div class="cm-sec">EFFEKTE</div>
      <label class="set-row set-check"><input type="checkbox" id="set-crt"> CRT-Scanlines</label>
      <label class="set-row set-check"><input type="checkbox" id="set-glow"> Text-Glow</label>
    </div>
    <div class="set-foot">
      <span class="dim">Gilt für dieses Gerät (Browser).</span>
      <button class="btn" id="set-reset">[ ZURÜCKSETZEN ]</button>
    </div>
  </div>`;
document.body.appendChild(setModal);

function syncSettingsUI() {
  const themes = setModal.querySelector('#set-themes');
  themes.innerHTML = THEME_PRESETS.map(t =>
    `<button class="set-theme${settings.accent.toLowerCase() === t.accent ? ' sel' : ''}"
       data-accent="${t.accent}" style="--accent:${t.accent}">${t.name}</button>`).join('');
  themes.querySelectorAll('.set-theme').forEach(b =>
    b.addEventListener('click', () => { settings.accent = b.dataset.accent; applySettings(); syncSettingsUI(); }));
  setModal.querySelector('#set-accent').value = /^#[0-9a-fA-F]{6}$/.test(settings.accent) ? settings.accent : '#39ff6e';
  setModal.querySelector('#set-font').value = FONTS[settings.font] ? settings.font : 'cascadia';
  setModal.querySelector('#set-fs').value = settings.fontSize;
  setModal.querySelector('#set-fs-val').textContent = settings.fontSize + 'px';
  setModal.querySelector('#set-cursor').value = settings.cursorStyle;
  setModal.querySelector('#set-blink').checked = settings.cursorBlink;
  setModal.querySelector('#set-crt').checked = settings.crt;
  setModal.querySelector('#set-glow').checked = settings.glow;
}

setModal.querySelector('#set-accent').addEventListener('input', e => {
  settings.accent = safeAccent(e.target.value); applySettings(); syncSettingsUI();
});
setModal.querySelector('#set-font').addEventListener('change', e => {
  settings.font = e.target.value; applySettings();
});
setModal.querySelector('#set-fs').addEventListener('input', e => {
  settings.fontSize = Number(e.target.value) || 14;
  setModal.querySelector('#set-fs-val').textContent = settings.fontSize + 'px';
  applySettings();
});
setModal.querySelector('#set-cursor').addEventListener('change', e => {
  settings.cursorStyle = e.target.value; applySettings();
});
for (const [id, key] of [['set-blink', 'cursorBlink'], ['set-crt', 'crt'], ['set-glow', 'glow']])
  setModal.querySelector('#' + id).addEventListener('change', e => { settings[key] = e.target.checked; applySettings(); });
setModal.querySelector('#set-reset').addEventListener('click', () => {
  settings = { ...DEFAULT_SETTINGS }; applySettings(); syncSettingsUI();
});
setModal.querySelector('#set-close').addEventListener('click', () => { setModal.hidden = true; });
setModal.addEventListener('mousedown', e => { if (e.target === setModal) setModal.hidden = true; });
addEventListener('keydown', e => { if (!setModal.hidden && e.key === 'Escape') setModal.hidden = true; });
document.getElementById('btn-settings').addEventListener('click', () => {
  syncSettingsUI(); setModal.hidden = false;
});

// ---------- Aktionen + Uhr ----------
document.getElementById('btn-new-shell').addEventListener('click', async () => {
  const r = await api.create('shell');
  if (r.name) { forgetMeta(r.name); openWindow(r.name); } else alert(r.error || 'Fehler');
});
document.getElementById('btn-new-claude').addEventListener('click', async () => {
  const r = await api.create('claude');
  if (r.name) { forgetMeta(r.name); openWindow(r.name); } else alert(r.error || 'Fehler');
});

// Host kommt aus der Adresszeile — nichts Installationsspezifisches im HTML.
document.getElementById('host').textContent = location.host;

const tick = () => { document.getElementById('clock').textContent = new Date().toLocaleString('de-CH'); };
setInterval(tick, 1000);
tick();
applySettings();
setInterval(refresh, 4000);
loadServerMeta().then(refresh); // erst geteilte Meta laden, dann rendern
