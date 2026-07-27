// Minimal event bus. It exists so that the deck, the taskbar and the dialogs can tell
// each other "something changed" without importing each other in a circle.
const listeners = new Map();

export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event).delete(fn);
}

export function emit(event, ...args) {
  for (const fn of listeners.get(event) || []) fn(...args);
}

export const EVENTS = {
  REFRESH: 'refresh',   // session list or metadata changed — re-poll and re-render
  ACTIVITY: 'activity', // (name) new output in a session
  FOCUS: 'focus',       // (name) a window got focus
  PALETTE: 'palette',   // open the command palette (the terminal grabs the keystroke first)
};
