// The deck: a small window manager on top of the terminal views. Windows can be dragged,
// resized, maximised and closed; closing one is a detach, the session keeps running.
// Position and size are remembered per agent (per device, hence localStorage).
import { $, esc, isPhone, isTouch, loadJSON, saveJSON } from './dom.js';
import { api } from './api.js';
import * as store from './store.js';
import * as settings from './settings.js';
import * as bus from './bus.js';
import { createTerminalView } from './terminal.js';
import { uploadFiles } from './uploads.js';
import { openPasteDialog } from './dialogs/paste.js';
import { openCopyDialog } from './dialogs/copy.js';

const GEO_KEY = 'ac_win_geo'; // { "agent-1": { l, t, w, h, max } }

const desktop = $('desktop');
const windows = new Map(); // name -> { el, view, ro }
let geometry = loadJSON(GEO_KEY, {});
let geometryTimer = null;
let zTop = 10;
let cascade = 0;
let focused = null;

export const isOpen = name => windows.has(name);
export const openNames = () => [...windows.keys()];
export const focusedName = () => focused;
export const focusedView = () => (focused && windows.get(focused)) ? windows.get(focused).view : null;
export const viewOf = name => windows.get(name) ? windows.get(name).view : null;

const title = name => 'C:\\DECK\\' + (store.metaOf(name).alias || name).toUpperCase();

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
  el.style.left = (30 + (cascade % 8) * 42) + 'px';
  el.style.top = (20 + (cascade % 8) * 34) + 'px';
  cascade++;
}

// ---------- Window chrome ----------
function chrome(name) {
  const touchButtons = isTouch() ? `
      <button class="win-btn copy" title="Copy the terminal contents">⧉</button>
      <button class="win-btn paste" title="Paste text, image or file — also: long press the terminal">⇪</button>` : '';
  return `
    <div class="win-title">
      <span class="led"></span>
      <span class="t-name">${esc(title(name))}</span>
      <span class="t-cmd"></span>${touchButtons}
      <button class="win-btn max" title="Maximise / restore (also: double-click the title bar)">▢</button>
      <button class="win-btn kill" title="KILL the session (the agent dies)">KILL</button>
      <button class="win-btn detach" title="Close the window — the session keeps running">✕</button>
    </div>
    <div class="win-term"></div>`;
}

function makeDraggable(el, handle, name) {
  // Pointer events, so this works with a mouse and with a finger on a tablet.
  handle.addEventListener('pointerdown', e => {
    if (e.target.closest('.win-btn') || el.classList.contains('maximized') || isPhone()) return;
    const offsetX = e.clientX - el.offsetLeft;
    const offsetY = e.clientY - el.offsetTop;

    const move = ev => { // stay inside the desktop, the title bar must stay reachable
      const maxLeft = Math.max(0, desktop.clientWidth - el.offsetWidth);
      const maxTop = Math.max(0, desktop.clientHeight - 30);
      el.style.left = Math.min(Math.max(0, ev.clientX - offsetX), maxLeft) + 'px';
      el.style.top = Math.min(Math.max(0, ev.clientY - offsetY), maxTop) + 'px';
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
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
  el.className = 'win';
  applyStoredGeometry(el, name);
  el.innerHTML = chrome(name);
  desktop.appendChild(el);
  clamp(el);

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

  const onButton = (sel, fn) => el.querySelector(sel)?.addEventListener('click', e => { e.stopPropagation(); fn(); });
  onButton('.max', () => toggleMaximize(name));
  onButton('.detach', () => closeWindow(name));
  onButton('.paste', () => openPasteDialog(view));   // touch only
  onButton('.copy', () => openCopyDialog(name));     // touch only
  onButton('.kill', () => killSession(name));

  windows.set(name, { el, view, ro });
  focusWindow(name);
  view.focus();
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
  win.el.remove();
  windows.delete(name);
  if (focused === name) focused = null;
  bus.emit(bus.EVENTS.REFRESH);
}

export function toggleMaximize(name) {
  const win = windows.get(name);
  if (!win || isPhone()) return; // phones are full screen anyway
  win.el.classList.toggle('maximized');
  clamp(win.el);                  // when restoring: the old position may be off screen
  saveGeometry(name, win.el);     // the ResizeObserver refits the terminal right after
  focusWindow(name);
}

async function killSession(name) {
  if (!confirm(`Really KILL ${name}? The agent dies with it.`)) return;
  await api.kill(name);
  store.forget(name);
  closeWindow(name);
  bus.emit(bus.EVENTS.REFRESH);
}

// The socket closed: either the session is gone (then so is the window), or we lost the
// connection while it keeps running on the host (then offer a reconnect).
async function handleDisconnect(name) {
  const win = windows.get(name);
  if (!win || win.el.querySelector('.win-overlay')) return;

  const sessions = await api.sessions().catch(() => []);
  if (!sessions.some(s => s.name === name)) { closeWindow(name); return; }

  const overlay = document.createElement('div');
  overlay.className = 'win-overlay';
  overlay.innerHTML = `<div class="big">── DISCONNECTED ──</div>
    <div class="dim">The session keeps running on the host.</div>
    <button class="btn">[ RECONNECT ]</button>`;
  overlay.querySelector('button').addEventListener('click', () => { closeWindow(name); openWindow(name); });
  win.el.appendChild(overlay);
}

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
    win.el.querySelector('.t-name').textContent = title(session.name);
    win.el.querySelector('.t-cmd').textContent = '[' + session.cmd + ']';
    win.el.querySelector('.win-title .led').className = 'led' + (isClaude ? '' : ' idle');
  }
}

settings.onChange(() => { for (const win of windows.values()) win.view.restyle(); });

// The browser window or a wrapping taskbar changes the desktop size → catch every window.
new ResizeObserver(() => { for (const win of windows.values()) clamp(win.el); }).observe(desktop);
