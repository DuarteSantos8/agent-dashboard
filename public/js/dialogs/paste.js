// The touch route for pasting. On a desktop this is terminal-native (Ctrl+V, right click,
// middle click); on a phone none of that exists — a raw terminal canvas takes no clipboard
// content there. So a long press (or the ⇪ button) opens this textarea: paste into it, then
// term.paste() sends it on. That respects bracketed paste, so a multi-line prompt arrives in
// Claude as ONE block instead of line-by-line with Enter in between.
import { createModal } from '../modal.js';
import { flash } from '../toast.js';
import { uploadFiles } from '../uploads.js';
import { imagesFromClipboard } from '../clipboard.js';

const modal = createModal({
  id: 'paste-modal',
  boxClass: 'paste-box',
  html: `
    <div class="paste-head">
      <span>⇪ PASTE → <span id="paste-target"></span></span>
      <button class="win-btn" data-close title="Cancel">✕</button>
    </div>
    <textarea id="paste-text" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off"
      placeholder="Paste text here (long press → Paste) or type. 📎 uploads an image or file — the path lands in the session."></textarea>
    <div class="paste-actions">
      <label class="btn paste-attach" title="Attach an image or file (camera/gallery) — it is uploaded and its path typed into the session">📎 IMAGE/FILE<input type="file" id="paste-file" multiple hidden></label>
      <label class="paste-enter"><input type="checkbox" id="paste-enter"> + Enter</label>
      <button class="btn" id="paste-send">[ PASTE ]</button>
    </div>`,
});

const text = modal.$('#paste-text');
const fileInput = modal.$('#paste-file');
const withEnter = modal.$('#paste-enter');

let target = null; // terminal view we are pasting into
modal.onClose(() => { target = null; });

export function openPasteDialog(view) {
  target = view;
  view.focus();
  modal.$('#paste-target').textContent = view.name.toUpperCase();
  text.value = '';
  withEnter.checked = false;
  modal.open();
  // If the browser allows reading the clipboard, pre-fill right away (iOS may ask, or
  // silently refuse — either way the user can still paste by hand).
  if (navigator.clipboard && navigator.clipboard.readText)
    navigator.clipboard.readText().then(t => { if (t && !text.value) text.value = t; }).catch(() => {});
  text.focus();
}

function send() {
  const view = target;
  const value = text.value;
  if (value && (!view || !view.isConnected())) { // do not swallow it — leave the text in place
    flash('✗ Disconnected — nothing was sent', 'err');
    return;
  }
  if (view && value) {
    view.paste(value);                                  // goes out through term.onData
    if (withEnter.checked) view.sendInput('\r');        // bracketed paste does not submit
  }
  modal.close();
  if (view) view.focus();
}

// Attachment from the dialog: upload, then type the path into the target session.
fileInput.addEventListener('change', async () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  if (!files.length || !target) return;
  const view = target;
  modal.close();
  await uploadFiles(files, { onPath: p => view.sendInput(p + ' ') });
});

// An image pasted into the textarea is uploaded instead of inserted; plain text passes through.
text.addEventListener('paste', e => {
  const images = imagesFromClipboard(e.clipboardData);
  if (!images.length || !target) return;
  const view = target;
  e.preventDefault();
  uploadFiles(images, { onPath: p => view.sendInput(p + ' ') });
});

modal.$('#paste-send').addEventListener('click', send);

// The global image-paste handler needs to know whether this dialog owns the target.
export const pasteDialogTarget = () => target;
