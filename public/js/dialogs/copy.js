// The touch route for copying. On a desktop you select in the terminal and it is copied on
// release; on a phone there is no mouse drag, and tmux (mouse on) eats swipes for scrolling.
// So the scrollback is fetched with capture-pane into a read-only textarea, where a part can
// be selected by hand or everything copied with one tap.
import { createModal } from '../modal.js';
import { api } from '../api.js';
import { writeClipboard } from '../clipboard.js';

const modal = createModal({
  id: 'copy-modal',
  boxClass: 'copy-box',
  html: `
    <div class="copy-head">
      <span>⧉ COPY ← <span id="copy-target"></span></span>
      <button class="win-btn" data-close title="Close">✕</button>
    </div>
    <textarea id="copy-text" readonly spellcheck="false"></textarea>
    <div class="copy-actions">
      <span class="dim" id="copy-hint">Long press the text to select — or copy all of it below.</span>
      <button class="btn" id="copy-all">[ COPY ALL ]</button>
    </div>`,
});

const text = modal.$('#copy-text');
const hint = modal.$('#copy-hint');
let target = null;
modal.onClose(() => { target = null; });

export async function openCopyDialog(name) {
  target = name;
  modal.$('#copy-target').textContent = name.toUpperCase();
  hint.textContent = 'Long press the text to select — or copy all of it below.';
  hint.style.color = '';
  text.value = '… loading …';
  modal.open();

  let captured = '';
  try { captured = await api.capture(name); }
  catch { text.value = '✗ Could not load the contents.'; return; }
  if (target !== name) return;                   // switched or closed in the meantime
  text.value = captured.replace(/\n+$/, '') + '\n';
  text.scrollTop = text.scrollHeight;            // jump to the most recent line
}

modal.$('#copy-all').addEventListener('click', async () => {
  const ok = await writeClipboard(text.value);
  hint.textContent = ok ? '✓ Copied to the clipboard.' : '✗ Copying blocked — select the text by hand.';
  hint.style.color = ok ? 'var(--green)' : 'var(--red)';
});
