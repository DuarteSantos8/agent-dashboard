// The keys a phone keyboard does not have. A terminal needs Esc, Tab, Ctrl and arrows, and
// a software keyboard offers none of them — without this bar, Claude Code on a phone cannot
// be dismissed out of a prompt, cycled with Shift+Tab or interrupted.
//
// Only touch devices get it, and only while a terminal window is actually open. Every key
// goes to the focused view as the byte sequence a real terminal would send.
import { $, isTouch } from './dom.js';
import * as bus from './bus.js';
import * as deck from './deck.js';

// Ctrl+letter is the letter with the top three bits cleared; the arrows are CSI sequences,
// and their Ctrl variants use the xterm "modifyOtherKeys" form (modifier 5 = control).
const ctrl = letter => String.fromCharCode(letter.toUpperCase().charCodeAt(0) & 0x1f);

const KEYS = [
  { label: 'esc', send: '\x1b', title: 'Escape' },
  { label: '⇥', send: '\t', title: 'Tab' },
  { label: '⇧⇥', send: '\x1b[Z', title: 'Shift+Tab — cycles modes in Claude Code' },
  { label: 'ctrl', mod: true, title: 'Ctrl — tap, then a key' },
  { label: '←', send: '\x1b[D', ctrlSend: '\x1b[1;5D', title: 'Left' },
  { label: '↓', send: '\x1b[B', ctrlSend: '\x1b[1;5B', title: 'Down' },
  { label: '↑', send: '\x1b[A', ctrlSend: '\x1b[1;5A', title: 'Up' },
  { label: '→', send: '\x1b[C', ctrlSend: '\x1b[1;5C', title: 'Right' },
  { label: '^C', send: ctrl('c'), title: 'Ctrl+C — interrupt' },
  { label: '^D', send: ctrl('d'), title: 'Ctrl+D — end of input' },
];

const bar = document.createElement('div');
bar.id = 'keybar';
bar.setAttribute('role', 'toolbar');
bar.setAttribute('aria-label', 'Terminal keys');

let ctrlArmed = false;

function setCtrl(on) {
  ctrlArmed = on;
  bar.querySelector('[data-mod]')?.classList.toggle('armed', on);
}

function press(key) {
  const view = deck.focusedView();
  if (!view) return;

  if (key.mod) { setCtrl(!ctrlArmed); return; }

  // Ctrl is a one-shot: it applies to the next key and disarms itself, the way the shift
  // key on a phone keyboard behaves.
  if (ctrlArmed) {
    setCtrl(false);
    if (key.ctrlSend) { view.sendInput(key.ctrlSend); return; }
    if (/^[a-z]$/i.test(key.label)) { view.sendInput(ctrl(key.label)); return; }
  }
  view.sendInput(key.send);
}

bar.innerHTML = KEYS.map((key, i) =>
  `<button class="kb-key${key.mod ? ' kb-mod' : ''}"${key.mod ? ' data-mod' : ''}
     data-i="${i}" title="${key.title}" aria-label="${key.title}">${key.label}</button>`).join('');

// pointerdown, not click: acting on press feels immediate, and preventDefault keeps the
// software keyboard up — a button stealing focus would close it on every tap.
bar.addEventListener('pointerdown', e => {
  const btn = e.target.closest('.kb-key');
  if (!btn) return;
  e.preventDefault();
  press(KEYS[Number(btn.dataset.i)]);
  btn.classList.add('hit');
  setTimeout(() => btn.classList.remove('hit'), 120);
});

// Show it only when there is somewhere for the keys to go.
function sync() {
  const on = isTouch() && deck.openCount() > 0;
  document.body.classList.toggle('keybar-on', on);
  if (!on) setCtrl(false);
}

export function mountKeybar() {
  if (!isTouch()) return; // a desktop has the real keys
  $('taskbar').before(bar);
  bus.on(bus.EVENTS.REFRESH, sync);
  bus.on(bus.EVENTS.FOCUS, sync);
  sync();
}
