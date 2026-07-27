// Small DOM and formatting helpers shared by every module.

export const $ = id => document.getElementById(id);

// tmux only knows agent-N — everywhere a human reads it, it is "Agent N".
export const prettyName = name => String(name).replace(/^agent-/, 'Agent ');

export const esc = s => String(s).replace(/[&<>"]/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Phone layout: one full-screen terminal, switched from the taskbar.
export const isPhone = () => matchMedia('(max-width: 640px)').matches;
// Pure touch device: no hover, no right/middle click, no Ctrl key — pasting needs a dialog.
export const isTouch = () => matchMedia('(hover: none) and (pointer: coarse)').matches;
export const canHover = () => matchMedia('(hover: hover)').matches;
// Same detection xterm.js uses internally; it decides which modifier forces a selection.
export const IS_MAC = ['Macintosh', 'MacIntel', 'MacPPC', 'Mac68K'].includes(navigator.platform);

export function loadJSON(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
export const saveJSON = (key, value) => localStorage.setItem(key, JSON.stringify(value));

export function fmtAge(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return 'new';
  if (m < 60) return m + 'm';
  const h = Math.floor(m / 60);
  return h < 24 ? h + 'h' + (m % 60) + 'm' : Math.floor(h / 24) + 'd' + (h % 24) + 'h';
}

export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let i = -1;
  do { n /= 1024; i++; } while (n >= 1024 && i < units.length - 1);
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + units[i];
}

// Place a popup above its anchor (the taskbar sits at the bottom) and keep it on screen.
export function placeAbove(el, anchor, gap = 6) {
  const r = anchor.getBoundingClientRect();
  el.style.maxHeight = Math.max(120, r.top - 12) + 'px';
  el.style.left = Math.max(6, Math.min(r.left, innerWidth - el.offsetWidth - 6)) + 'px';
  el.style.bottom = (innerHeight - r.top + gap) + 'px';
}
