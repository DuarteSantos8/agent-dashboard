// Bootstrap: wire the toolbar, poll the session list, keep everything in sync.
import { $ } from './dom.js';
import { api } from './api.js';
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
  renderTaskbar(sessions);
  deck.updateTitles(sessions);
}

async function newSession(mode) {
  const result = await api.create(mode);
  if (!result.name) { alert(result.error || 'Could not create the session'); return; }
  store.forget(result.name);
  deck.openWindow(result.name);
}

$('btn-new-shell').addEventListener('click', () => newSession('shell'));
$('btn-new-claude').addEventListener('click', () => newSession('claude'));
$('btn-files').addEventListener('click', openFileManager);
$('btn-settings').addEventListener('click', openSettings);
$('btn-help').addEventListener('click', openHelp);

// Ctrl+Shift+1…9 outside a terminal (inside, the terminal key handler takes it).
addEventListener('keydown', e => {
  if (e.defaultPrevented || !e.ctrlKey || !e.shiftKey) return;
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (!digit) return;
  e.preventDefault();
  deck.focusSessionByIndex(Number(digit[1]) - 1);
});

// An image copied anywhere and pasted here is uploaded and its path typed into the focused
// session. Plain text is left alone — xterm and smartPaste() insert that directly.
addEventListener('paste', e => {
  if (e.target.closest('#paste-modal')) return; // the paste dialog handles its own
  const images = imagesFromClipboard(e.clipboardData);
  if (!images.length) return;
  const view = pasteDialogTarget() || deck.focusedView();
  if (!view) { toast('✗ No window focused — click a terminal first').classList.add('err'); return; }
  e.preventDefault();
  uploadFiles(images, { onPath: p => view.sendInput(p + ' ') });
});

// Files dropped next to a window must not be opened by the browser.
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => e.preventDefault());

bus.on(bus.EVENTS.REFRESH, refresh);

// Host comes from the address bar — nothing installation-specific in the HTML.
$('host').textContent = location.host;

const tick = () => { $('clock').textContent = new Date().toLocaleString(); };
setInterval(tick, 1000);
tick();

settings.apply();
setInterval(refresh, POLL_MS);
store.pull().then(refresh); // shared metadata first, then the first render
