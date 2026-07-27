// The touch route for copying. On a desktop you select in the terminal and it is copied on
// release; on a phone there is no mouse drag, and tmux (mouse on) eats swipes for scrolling.
// So the scrollback is fetched with capture-pane into a read-only textarea, where a part can
// be selected by hand or everything copied with one tap.
import { createModal } from '../modal.js';
import { prettyName } from '../dom.js';
import { icon } from '../icons.js';
import { api } from '../api.js';
import { writeClipboard } from '../clipboard.js';

const modal = createModal({
  id: 'copy-modal',
  boxClass: 'panel copy-box',
  html: `
    <div class="panel-head">
      <h2 class="panel-title">Copy from <span class="panel-target" id="copy-target"></span></h2>
      <button class="icon-btn" data-close aria-label="Close">${icon('close', 16)}</button>
    </div>
    <textarea id="copy-text" class="mono-area" readonly spellcheck="false" data-autofocus></textarea>
    <div class="panel-foot">
      <span class="foot-hint" id="copy-hint">Long press the text to select — or copy all of it.</span>
      <button class="btn btn-primary" id="copy-all">Copy all</button>
    </div>`,
});

const text = modal.$('#copy-text');
const hint = modal.$('#copy-hint');
let target = null;
modal.onClose(() => { target = null; });

export async function openCopyDialog(name) {
  target = name;
  modal.$('#copy-target').textContent = prettyName(name);
  hint.textContent = 'Long press the text to select — or copy all of it.';
  hint.style.color = '';
  text.value = 'Loading…';
  modal.open();

  let captured = '';
  try { captured = await api.capture(name); }
  catch { text.value = 'Could not load the contents.'; return; }
  if (target !== name) return;                   // switched or closed in the meantime
  text.value = captured.replace(/\n+$/, '') + '\n';
  text.scrollTop = text.scrollHeight;            // jump to the most recent line
}

modal.$('#copy-all').addEventListener('click', async () => {
  const ok = await writeClipboard(text.value);
  hint.textContent = ok ? 'Copied to the clipboard.' : 'Copying blocked — select the text by hand.';
  hint.style.color = ok ? 'var(--accent)' : 'var(--danger)';
});
