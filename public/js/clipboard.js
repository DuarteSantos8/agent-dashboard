// Copy and paste that behaves like a real terminal. Everything here takes a terminal view
// (see terminal.js) instead of looking sessions up, so it stays independent of the deck.
import { flash } from './toast.js';
import { namedFile, uploadFiles } from './uploads.js';
import { isTouch } from './dom.js';

export function imagesFromClipboard(dt) {
  const out = [];
  if (dt && dt.items) for (const item of dt.items) {
    if (item.kind !== 'file') continue;
    const file = item.getAsFile();
    if (file) out.push(file);
  }
  return out;
}

// Clipboard API where available (https/localhost), execCommand fallback otherwise — the
// latter is what makes copying work when the deck is reached over plain http on a LAN IP.
export async function writeClipboard(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* insecure context or denied → fall through */ }

  // execCommand only copies from a focused, selected field, so this borrows the focus for a
  // moment — and hands it straight back, or every drag-copy over plain http would knock the
  // keyboard out of the terminal.
  const previous = document.activeElement;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('aria-hidden', 'true');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  previous?.focus?.({ preventScroll: true });
  return ok;
}

export async function copySelection(view) {
  if (!view || !view.hasSelection()) return false;
  const ok = await writeClipboard(view.getSelection());
  flash(ok ? 'Selection copied' : 'Copying blocked (plain http?) — use Ctrl+Shift+C', ok ? 'ok' : 'err');
  return ok;
}

// Paste text, or upload an image from the clipboard and type its path instead.
// onNeedDialog is the touch escape hatch: no clipboard read there, so a dialog takes over.
export async function smartPaste(view, { onNeedDialog } = {}) {
  if (!view) return;
  if (!view.isConnected()) { flash('Disconnected — reconnect the window first', 'err'); return; }
  view.focus();

  try {
    if (navigator.clipboard && navigator.clipboard.read) { // text and images
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const type = item.types.find(t => t.startsWith('image/'));
        if (!type) continue;
        uploadFiles([namedFile(await item.getType(type))], { onPath: p => view.sendInput(p + ' ') });
        return;
      }
      for (const item of items) {
        if (!item.types.includes('text/plain')) continue;
        const text = await (await item.getType('text/plain')).text();
        if (text) view.paste(text);
        return;
      }
      return; // clipboard empty, or only types we do not handle
    }
    if (navigator.clipboard && navigator.clipboard.readText) {
      const text = await navigator.clipboard.readText();
      if (text) view.paste(text);
      return;
    }
  } catch { /* insecure context or permission denied */ }

  if (isTouch() && onNeedDialog) { onNeedDialog(); return; }
  flash('Clipboard blocked — use Ctrl+Shift+V', 'err');
}
