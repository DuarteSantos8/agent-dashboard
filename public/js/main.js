// Bootstrap: wire the toolbar, poll the session list, keep everything in sync.
import { $, IS_MAC } from './dom.js';
import { api } from './api.js';
import { hydrateIcons } from './icons.js';
import { popover } from './ui.js';
import * as store from './store.js';
import * as settings from './settings.js';
import * as bus from './bus.js';
import * as deck from './deck.js';
import { renderTaskbar } from './taskbar.js';
import { openFileManager } from './file-manager.js';
import { openSettings } from './dialogs/settings.js';
import { openHelp } from './dialogs/help.js';
import { pasteDialogTarget } from './dialogs/paste.js';
import { imagesFromClipboard } from './clipboard.js';
import { uploadFiles } from './uploads.js';
import { toast } from './toast.js';
import { openPalette, PALETTE_HINT } from './palette.js';
import { mountKeybar } from './keybar.js';

const POLL_MS = 4000;
const META_EVERY = 3; // pull shared metadata every third poll (~12s)

let polls = 0;

async function refresh() {
  let sessions;
  try { sessions = await api.sessions(); } catch { return; }

  // Metadata of dead sessions is dropped locally, otherwise the next push would revive it.
  store.pruneTo(sessions.map(s => s.name));
  if (++polls % META_EVERY === 0) await store.pull(); // pick up changes from other devices

  $('session-count').textContent = sessions.length;
  $('es-sub').textContent = sessions.length
    ? `${sessions.length} session${sessions.length > 1 ? 's' : ''} running on ${location.host} — pick one below, or start another.`
    : 'Persistent terminals for your agents — they keep running after you close the tab.';
  renderTaskbar(sessions);
  deck.updateTitles(sessions);
  deck.restoreWindows(sessions); // first poll only — brings back the windows from last time
}

hydrateIcons();
mountKeybar();

$('btn-new-shell').addEventListener('click', () => deck.newSession('shell'));
$('btn-new-claude').addEventListener('click', () => deck.newSession('claude'));
$('btn-files').addEventListener('click', openFileManager);
$('btn-settings').addEventListener('click', openSettings);
$('btn-help').addEventListener('click', openHelp);
$('btn-palette').addEventListener('click', () => openPalette());

$('btn-layout').addEventListener('click', e => popover(e.currentTarget, [
  { glyph: 'tile', label: 'Tile windows', onSelect: deck.tileWindows },
  { glyph: 'cascade', label: 'Cascade windows', onSelect: deck.cascadeWindows },
  { sep: true },
  { glyph: 'snapLeft', label: 'Snap focused left', onSelect: () => deck.snapFocused('left') },
  { glyph: 'snapRight', label: 'Snap focused right', onSelect: () => deck.snapFocused('right') },
  { sep: true },
  { glyph: 'close', label: 'Close all windows', onSelect: deck.closeAllWindows },
]));

for (const btn of document.querySelectorAll('[data-new]'))
  btn.addEventListener('click', () => deck.newSession(btn.dataset.new));

// Keyboard outside a terminal (inside, the terminal's own handler takes these first).
addEventListener('keydown', e => {
  if (e.defaultPrevented) return;

  // Command palette: Cmd+K on macOS, Ctrl+Shift+K / Ctrl+Shift+P everywhere else — plain
  // Ctrl+K has to stay free, it kills the line in every shell.
  const palette = (IS_MAC && e.metaKey && !e.ctrlKey && e.key.toLowerCase() === 'k') ||
    (e.ctrlKey && e.shiftKey && ['k', 'p'].includes(e.key.toLowerCase()));
  if (palette) { e.preventDefault(); openPalette(); return; }

  if (!e.ctrlKey || !e.shiftKey) return;
  const digit = /^Digit([1-9])$/.exec(e.code); // Ctrl+Shift+1…9: switch session
  if (!digit) return;
  e.preventDefault();
  deck.focusSessionByIndex(Number(digit[1]) - 1);
});

// An image copied anywhere and pasted here is uploaded and its path typed into the focused
// session. Plain text is left alone — xterm and smartPaste() insert that directly.
addEventListener('paste', e => {
  if (e.target?.closest?.('#paste-modal')) return; // the paste dialog handles its own
  const images = imagesFromClipboard(e.clipboardData);
  if (!images.length) return;
  const view = pasteDialogTarget() || deck.focusedView();
  if (!view) { toast('No window focused — click a terminal first').classList.add('err'); return; }
  e.preventDefault();
  uploadFiles(images, { onPath: p => view.sendInput(p + ' ') });
});

// Files dropped next to a window must not be opened by the browser.
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

bus.on(bus.EVENTS.REFRESH, refresh);

// Host comes from the address bar — nothing installation-specific in the HTML.
$('host').textContent = location.host;
$('palette-kbd').textContent = PALETTE_HINT;

// The empty state points at whatever actually opens the palette on this device.
const phone = matchMedia('(max-width: 640px)');
const syncHint = () => {
  $('es-hint').innerHTML = phone.matches
    ? 'Tap <b>Search</b> up top to jump to any session'
    : `Press <kbd>${PALETTE_HINT}</kbd> for the command palette`;
};
phone.addEventListener('change', syncHint);
syncHint();

// The software keyboard covers the bottom of the screen without shrinking the layout, which
// would put the dock and the key bar underneath it. The visual viewport knows how much is
// covered; the layout subtracts it (see --kb-inset in the stylesheet).
const vv = visualViewport;
if (vv) {
  const syncInset = () => {
    const covered = Math.max(0, innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb-inset', Math.round(covered) + 'px');
  };
  vv.addEventListener('resize', syncInset);
  vv.addEventListener('scroll', syncInset);
  syncInset();
}

const tick = () => {
  $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
};
setInterval(tick, 15000);
tick();

settings.apply();
setInterval(refresh, POLL_MS);
store.pull().then(refresh); // shared metadata first, then the first render
