// The deck: a small window manager on top of the terminal views. Windows can be dragged,
// resized, snapped, maximised and closed; closing one is a detach, the session keeps running.
// Position and size are remembered per agent (per device, hence localStorage).
import { $, esc, isPhone, isTouch, loadJSON, saveJSON, prettyName } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { confirmAction } from './ui.js';
import { flash } from './toast.js';
import * as store from './store.js';
import * as settings from './settings.js';
import * as bus from './bus.js';
import { createTerminalView } from './terminal.js';
import { uploadFiles } from './uploads.js';
import { openPasteDialog } from './dialogs/paste.js';
import { openCopyDialog } from './dialogs/copy.js';

const GEO_KEY = 'ac_win_geo'; // { "agent-1": { l, t, w, h, max } }
const OPEN_KEY = 'ac_win_open'; // ["agent-1", …] — which windows to bring back on reload
const SNAP_EDGE = 32;         // how close to a desktop edge a drag has to get to snap

const desktop = $('desktop');
const snapHint = $('snap-hint');
const windows = new Map(); // name -> { el, view, ro }
let geometry = loadJSON(GEO_KEY, {});
let geometryTimer = null;
let zTop = 10;
let cascadeIndex = 0;
let focused = null;

export const isOpen = name => windows.has(name);
export const openNames = () => [...windows.keys()];
export const openCount = () => windows.size;
export const focusedName = () => focused;
export const focusedView = () => (focused && windows.get(focused)) ? windows.get(focused).view : null;
export const viewOf = name => windows.get(name) ? windows.get(name).view : null;

const label = name => store.metaOf(name).alias || prettyName(name);

// ---------- Geometry ----------
function saveGeometry(name, el) {
  if (isPhone()) return; // everything is full screen there, nothing to remember
  const geo = geometry[name] || (geometry[name] = {});
  if (el.classList.contains('maximized')) {
    geo.max = true; // keep the last floating position while maximised
  } else {
    geo.max = false;
    geo.l = el.offsetLeft; geo.t = el.offsetTop;
    geo.w = el.offsetWidth; geo.h = el.offsetHeight;
  }
  clearTimeout(geometryTimer);
  geometryTimer = setTimeout(() => saveJSON(GEO_KEY, geometry), 300);
}

// Keep a window inside the visible desktop (browser resize, stale stored positions).
function clamp(el) {
  if (isPhone() || el.classList.contains('maximized')) return;
  const dw = desktop.clientWidth, dh = desktop.clientHeight;
  if (!dw || !dh) return;
  if (el.offsetWidth > dw) el.style.width = dw + 'px';
  if (el.offsetHeight > dh) el.style.height = dh + 'px';
  el.style.left = Math.max(0, Math.min(el.offsetLeft, dw - el.offsetWidth)) + 'px';
  el.style.top = Math.max(0, Math.min(el.offsetTop, dh - el.offsetHeight)) + 'px';
}

function applyStoredGeometry(el, name) {
  const geo = geometry[name];
  if (geo && !isPhone() && geo.w) {
    el.style.left = geo.l + 'px'; el.style.top = geo.t + 'px';
    el.style.width = geo.w + 'px'; el.style.height = geo.h + 'px';
    if (geo.max) el.classList.add('maximized');
    return;
  }
  // A fresh window opens in the middle-ish, stepped so a second one does not hide the first.
  const w = Math.min(880, Math.max(520, Math.round(desktop.clientWidth * 0.62)));
  const h = Math.min(560, Math.max(320, Math.round(desktop.clientHeight * 0.72)));
  const step = (cascadeIndex++ % 6) * 34;
  el.style.width = w + 'px'; el.style.height = h + 'px';
  el.style.left = Math.max(0, Math.round((desktop.clientWidth - w) / 2) - 60 + step) + 'px';
  el.style.top = Math.max(0, Math.round((desktop.clientHeight - h) / 2) - 40 + step) + 'px';
}

// Move/resize with a transition instead of a jump — used by snapping and the layout actions.
function animateTo(el, rect) {
  el.classList.add('animating');
  el.classList.toggle('maximized', !!rect.max);
  if (!rect.max) {
    el.style.left = rect.l + 'px'; el.style.top = rect.t + 'px';
    el.style.width = rect.w + 'px'; el.style.height = rect.h + 'px';
  }
  setTimeout(() => el.classList.remove('animating'), 260);
}

// ---------- Snapping ----------
function snapZoneAt(clientX, clientY) {
  const r = desktop.getBoundingClientRect();
  if (clientY - r.top < SNAP_EDGE) return 'max';
  if (clientX - r.left < SNAP_EDGE) return 'left';
  if (r.right - clientX < SNAP_EDGE) return 'right';
  return null;
}

function zoneRect(zone) {
  const w = desktop.clientWidth, h = desktop.clientHeight;
  const half = Math.round(w / 2);
  if (zone === 'max') return { l: 0, t: 0, w, h, max: true };
  if (zone === 'left') return { l: 0, t: 0, w: half, h };
  if (zone === 'right') return { l: w - half, t: 0, w: half, h };
  return null;
}

function showSnapHint(zone) {
  const rect = zone && zoneRect(zone);
  if (!rect) { snapHint.hidden = true; return; }
  snapHint.style.left = rect.l + 'px';
  snapHint.style.top = rect.t + 'px';
  snapHint.style.width = rect.w + 'px';
  snapHint.style.height = rect.h + 'px';
  snapHint.hidden = false;
}

// ---------- Window chrome ----------
function chrome(name) {
  const touchButtons = isTouch() ? `
      <button class="win-btn" data-act="copy" title="Copy the terminal contents" aria-label="Copy">${icon('copy', 15)}</button>
      <button class="win-btn" data-act="paste" title="Paste text, image or file — also: long press the terminal" aria-label="Paste">${icon('paste', 15)}</button>` : '';
  return `
    <div class="win-title">
      <span class="led" aria-hidden="true"></span>
      <span class="t-name">${esc(label(name))}</span>
      <span class="t-cmd"></span>
      <span class="win-tools">${touchButtons}
        <button class="win-btn danger" data-act="kill" title="Kill the session — the agent dies" aria-label="Kill session">${icon('power', 15)}</button>
        <button class="win-btn" data-act="max" title="Maximise / restore (also: double-click the title bar)" aria-label="Maximise">${icon('maximize', 15)}</button>
        <button class="win-btn" data-act="detach" title="Close the window — the session keeps running" aria-label="Close window">${icon('close', 15)}</button>
      </span>
    </div>
    <div class="win-term"></div>
    <span class="win-grip" aria-hidden="true"></span>`;
}

function makeDraggable(el, handle, name) {
  // Pointer events, so this works with a mouse and with a finger on a tablet.
  handle.addEventListener('pointerdown', e => {
    if (e.target.closest('.win-btn') || isPhone()) return;

    // Dragging a maximised window restores it and picks it up under the cursor, the way
    // every desktop does it.
    if (el.classList.contains('maximized')) {
      const ratio = el.offsetWidth ? (e.clientX - desktop.getBoundingClientRect().left - el.offsetLeft) / el.offsetWidth : 0.5;
      const geo = geometry[name] || {};
      const w = Math.min(geo.w || 780, desktop.clientWidth);
      const h = Math.min(geo.h || 480, desktop.clientHeight);
      el.classList.remove('maximized');
      el.style.width = w + 'px'; el.style.height = h + 'px';
      el.style.left = Math.max(0, Math.min(e.clientX - desktop.getBoundingClientRect().left - w * ratio, desktop.clientWidth - w)) + 'px';
      el.style.top = '0px';
    }

    const offsetX = e.clientX - el.offsetLeft;
    const offsetY = e.clientY - el.offsetTop;
    let zone = null;

    const move = ev => { // stay inside the desktop, the title bar must stay reachable
      const maxLeft = Math.max(0, desktop.clientWidth - el.offsetWidth);
      const maxTop = Math.max(0, desktop.clientHeight - 30);
      el.style.left = Math.min(Math.max(0, ev.clientX - offsetX), maxLeft) + 'px';
      el.style.top = Math.min(Math.max(0, ev.clientY - offsetY), maxTop) + 'px';
      el.classList.add('dragging');
      zone = snapZoneAt(ev.clientX, ev.clientY);
      showSnapHint(zone);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      snapHint.hidden = true;
      if (zone) animateTo(el, zoneRect(zone));
      saveGeometry(name, el);
    };

    try { handle.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

// ---------- Open / close / focus ----------
export function openWindow(name) {
  if (windows.has(name)) { focusWindow(name); return; }

  const el = document.createElement('div');
  el.className = 'win opening';
  applyStoredGeometry(el, name);
  el.innerHTML = chrome(name);
  desktop.appendChild(el);
  clamp(el);
  setTimeout(() => el.classList.remove('opening'), 240);

  const view = createTerminalView(name, el.querySelector('.win-term'), {
    onActivity: () => {
      if (focused !== name || document.hidden) bus.emit(bus.EVENTS.ACTIVITY, name);
    },
    onClosed: () => handleDisconnect(name),
    onFocusRequest: () => focusWindow(name),
    onPasteDialog: () => openPasteDialog(view),
    onSelectIndex: focusSessionByIndex,
  });

  // Resize: CSS resize on .win, maximise, browser resize → observer → fit → tmux.
  const ro = new ResizeObserver(() => {
    view.fit();
    view.sendResize();
    saveGeometry(name, el);
  });
  ro.observe(el);

  // Drag & drop: a file dropped on the window is uploaded, its path typed into the session.
  el.addEventListener('dragover', e => { e.preventDefault(); el.classList.add('dropping'); });
  el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('dropping'); });
  el.addEventListener('drop', e => {
    e.preventDefault();
    el.classList.remove('dropping');
    if (e.dataTransfer.files.length)
      uploadFiles([...e.dataTransfer.files], { onPath: p => view.sendInput(p + ' ') });
  });

  el.addEventListener('mousedown', () => focusWindow(name));
  makeDraggable(el, el.querySelector('.win-title'), name);
  el.querySelector('.win-title').addEventListener('dblclick', e => {
    if (!e.target.closest('.win-btn')) toggleMaximize(name);
  });

  const actions = {
    max: () => toggleMaximize(name),
    detach: () => closeWindow(name),
    paste: () => openPasteDialog(view),  // touch only
    copy: () => openCopyDialog(name),    // touch only
    kill: () => killSession(name),
  };
  el.querySelector('.win-tools').addEventListener('click', e => {
    const btn = e.target.closest('.win-btn');
    if (!btn) return;
    e.stopPropagation();
    actions[btn.dataset.act]?.();
  });

  windows.set(name, { el, view, ro });
  focusWindow(name);
  view.focus();
  syncEmptyState();
  rememberOpen();
  bus.emit(bus.EVENTS.REFRESH);
}

export function focusWindow(name) {
  const win = windows.get(name);
  if (!win) return;
  for (const other of windows.values()) other.el.classList.remove('focused');
  win.el.classList.add('focused');
  win.el.style.zIndex = ++zTop;
  focused = name;
  bus.emit(bus.EVENTS.FOCUS, name);
}

// Closes the view only — the tmux session keeps running.
export function closeWindow(name) {
  const win = windows.get(name);
  if (!win) return;
  win.ro.disconnect();
  win.view.dispose();
  win.el.classList.add('closing');
  const el = win.el;
  setTimeout(() => el.remove(), 140);
  windows.delete(name);
  // Hand focus to whatever is now on top, otherwise the keyboard has nowhere to go — on a
  // phone that is the window this one was covering, and it would look frozen.
  if (focused === name) {
    focused = null;
    const next = topmostWindow();
    if (next) { focusWindow(next); windows.get(next).view.focus(); }
  }
  syncEmptyState();
  rememberOpen();
  bus.emit(bus.EVENTS.REFRESH);
}

// The open window with the highest z-index — the one the user last looked at.
function topmostWindow() {
  let top = null, z = -Infinity;
  for (const [name, win] of windows) {
    const value = Number(win.el.style.zIndex) || 0;
    if (value >= z) { z = value; top = name; }
  }
  return top;
}

export function toggleMaximize(name) {
  const win = windows.get(name);
  if (!win || isPhone()) return; // phones are full screen anyway
  win.el.classList.add('animating');
  setTimeout(() => win.el.classList.remove('animating'), 260);
  win.el.classList.toggle('maximized');
  clamp(win.el);                  // when restoring: the old position may be off screen
  saveGeometry(name, win.el);     // the ResizeObserver refits the terminal right after
  focusWindow(name);
}

// Start a session on the host and bring its window up right away.
export async function newSession(mode) {
  const result = await api.create(mode).catch(() => ({}));
  if (!result.name) { flash(result.error || 'Could not start the session', 'err', 4000); return null; }
  store.forget(result.name); // a fresh agent inherits no colour or alias from a dead one
  openWindow(result.name);
  return result.name;
}

export async function killSession(name) {
  const ok = await confirmAction({
    title: `Kill ${label(name)}?`,
    message: 'The session and everything running in it — including the agent — ends for good. This cannot be undone.',
    confirmLabel: 'Kill session',
    glyph: 'power',
  });
  if (!ok) return;
  await api.kill(name);
  store.forget(name);
  closeWindow(name);
  bus.emit(bus.EVENTS.REFRESH);
}

// ---------- Layout actions ----------
export function tileWindows() {
  const open = [...windows.entries()];
  if (!open.length || isPhone()) return;
  const cols = Math.ceil(Math.sqrt(open.length));
  const rows = Math.ceil(open.length / cols);
  const w = Math.floor(desktop.clientWidth / cols);
  const h = Math.floor(desktop.clientHeight / rows);
  open.forEach(([name, win], i) => {
    animateTo(win.el, { l: (i % cols) * w, t: Math.floor(i / cols) * h, w, h });
    saveGeometry(name, win.el);
  });
}

export function cascadeWindows() {
  const open = [...windows.entries()];
  if (!open.length || isPhone()) return;
  const w = Math.min(880, Math.round(desktop.clientWidth * 0.7));
  const h = Math.min(560, Math.round(desktop.clientHeight * 0.75));
  open.forEach(([name, win], i) => {
    const step = i * 32;
    animateTo(win.el, {
      l: Math.min(step, Math.max(0, desktop.clientWidth - w)),
      t: Math.min(step, Math.max(0, desktop.clientHeight - h)),
      w, h,
    });
    win.el.style.zIndex = ++zTop;
    saveGeometry(name, win.el);
  });
}

export function snapFocused(zone) {
  const win = focused && windows.get(focused);
  if (!win || isPhone()) return;
  animateTo(win.el, zoneRect(zone));
  saveGeometry(focused, win.el);
}

export function closeAllWindows() {
  for (const name of [...windows.keys()]) closeWindow(name);
}

// ---------- Restoring the deck ----------
// Reloading the page, or coming back to it tomorrow, should not cost you the layout you
// arranged. Geometry was already remembered per agent; this remembers which windows were
// open, so the deck comes back the way you left it. Sessions that died meanwhile are
// skipped — they are gone, and the dock shows what is actually running.
const rememberOpen = () => saveJSON(OPEN_KEY, [...windows.keys()]);

let restored = false;

export function restoreWindows(sessions) {
  if (restored) return;
  restored = true;
  const live = new Set(sessions.map(s => s.name));
  for (const name of loadJSON(OPEN_KEY, []))
    if (live.has(name) && !windows.has(name)) openWindow(name);
}

// ---------- Empty state ----------
// No window open → the desktop shows what to do instead of a black rectangle.
function syncEmptyState() {
  document.body.classList.toggle('has-windows', windows.size > 0);
}
syncEmptyState();

// The socket closed: either the session is gone (then so is the window), or we lost the
// connection while it keeps running on the host (then offer a reconnect).
async function handleDisconnect(name) {
  const win = windows.get(name);
  if (!win || win.el.querySelector('.win-overlay')) return;

  const sessions = await api.sessions().catch(() => null);
  // The window may have been closed or reopened while that request was in flight — anything
  // we do to `win` now would land on an element that is no longer on screen.
  if (windows.get(name) !== win) return;
  if (sessions && !sessions.some(s => s.name === name)) { closeWindow(name); return; }

  const overlay = document.createElement('div');
  overlay.className = 'win-overlay';
  overlay.innerHTML = `<div class="ov-title">Disconnected</div>
    <div class="ov-sub">The session keeps running on the host.</div>
    <button class="btn btn-primary">Reconnect</button>`;
  overlay.querySelector('button').addEventListener('click', () => reconnect(name));
  win.el.appendChild(overlay);
}

// Re-attach in place: same window, same position, fresh socket.
export function reconnect(name) {
  if (!windows.has(name)) return;
  closeWindow(name);
  openWindow(name);
}

// Waking a phone, switching back to the tab or regaining Wi-Fi all drop the sockets without
// the user doing anything wrong. Reattach the dead ones by themselves instead of leaving a
// row of "Disconnected" overlays to tap through.
function reconnectDeadWindows() {
  if (document.hidden) return;
  for (const [name, win] of [...windows])
    if (win.view.isDead()) reconnect(name);
}

document.addEventListener('visibilitychange', reconnectDeadWindows);
addEventListener('online', reconnectDeadWindows);
addEventListener('focus', reconnectDeadWindows);

// Ctrl+Shift+1…9 — sessions in name order, so the numbers match the taskbar.
export function focusSessionByIndex(index) {
  api.sessions().then(sessions => {
    sessions.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (sessions[index]) openWindow(sessions[index].name);
  }).catch(() => {});
}

// Keep open title bars in sync with the process that is actually running in the session.
export function updateTitles(sessions) {
  for (const session of sessions) {
    const win = windows.get(session.name);
    if (!win) continue;
    const isClaude = /claude|node/.test(session.cmd);
    win.el.querySelector('.t-name').textContent = label(session.name);
    win.el.querySelector('.t-cmd').textContent = session.cmd;
    win.el.querySelector('.win-title .led').className = 'led' + (isClaude ? ' busy' : '');
    const color = store.metaOf(session.name).color;
    win.el.classList.toggle('tinted', !!color);
    if (color) win.el.style.setProperty('--chip', color);
  }
}

settings.onChange(() => { for (const win of windows.values()) win.view.restyle(); });

// The browser window or a wrapping taskbar changes the desktop size → catch every window.
new ResizeObserver(() => { for (const win of windows.values()) clamp(win.el); }).observe(desktop);
