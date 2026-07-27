// In-app replacements for prompt() / confirm(), plus the small popover menu.
// The browser dialogs block the whole page, look nothing like the deck and cannot be styled —
// and on a phone they are the ugliest thing on screen. Everything here is promise-based, so
// call sites read the same as before: `if (!await confirmAction({...})) return;`
import { createModal } from './modal.js';
import { icon } from './icons.js';

// ---------- Ask / confirm ----------
const sheet = createModal({
  id: 'ask-modal',
  boxClass: 'sheet',
  html: `
    <div class="sheet-body">
      <div class="sheet-icon" id="ask-icon"></div>
      <h2 class="sheet-title" id="ask-title"></h2>
      <p class="sheet-msg" id="ask-msg"></p>
      <input class="field" id="ask-input" spellcheck="false" autocomplete="off" autocapitalize="off" data-autofocus>
    </div>
    <div class="sheet-actions">
      <button class="btn" id="ask-cancel">Cancel</button>
      <button class="btn btn-primary" id="ask-ok">OK</button>
    </div>`,
});

const askInput = sheet.$('#ask-input');
const askOk = sheet.$('#ask-ok');
const askCancel = sheet.$('#ask-cancel');
let resolver = null;

function settle(value) {
  const done = resolver;
  resolver = null;
  sheet.close();
  if (done) done(value);
}

sheet.onClose(() => { if (resolver) settle(null); });
askCancel.addEventListener('click', () => settle(null));
askOk.addEventListener('click', () => settle(askInput.hidden ? true : askInput.value.trim()));
askInput.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); askOk.click(); } });

function openSheet({ title, message = '', glyph = 'pencil', confirmLabel = 'OK', danger = false, input = null }) {
  sheet.$('#ask-icon').innerHTML = icon(glyph, 20);
  sheet.$('#ask-icon').className = 'sheet-icon' + (danger ? ' danger' : '');
  sheet.$('#ask-title').textContent = title;
  const msg = sheet.$('#ask-msg');
  msg.textContent = message;
  msg.hidden = !message;

  // Where the keyboard lands: the text field if there is one, Cancel when the confirm button
  // is destructive (a stray Enter must not kill an agent), otherwise the confirm button.
  askInput.hidden = !input;
  delete askInput.dataset.autofocus;
  delete askOk.dataset.autofocus;
  delete askCancel.dataset.autofocus;
  if (input) {
    askInput.value = input.value || '';
    askInput.placeholder = input.placeholder || '';
    askInput.maxLength = input.maxLength || 60;
    askInput.dataset.autofocus = '';
  } else if (danger) {
    askCancel.dataset.autofocus = '';
  } else {
    askOk.dataset.autofocus = '';
  }

  askOk.textContent = confirmLabel;
  askOk.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');

  return new Promise(resolve => {
    resolver = resolve;
    sheet.open();
    if (input) requestAnimationFrame(() => askInput.select());
  });
}

// Resolves with the trimmed text, or null when cancelled. Empty input counts as cancelled
// unless allowEmpty is set (that is how "reset the alias" works).
export async function askText({ title, message, value = '', placeholder = '', confirmLabel = 'Save', maxLength = 60, allowEmpty = false }) {
  const answer = await openSheet({
    title, message, glyph: 'pencil', confirmLabel,
    input: { value, placeholder, maxLength },
  });
  if (answer === null) return null;
  return answer || (allowEmpty ? '' : null);
}

export async function confirmAction({ title, message, confirmLabel = 'Delete', danger = true, glyph = 'trash' }) {
  return (await openSheet({ title, message, glyph, confirmLabel, danger })) === true;
}

// ---------- Popover menu ----------
// items: { glyph, label, hint, danger, checked, onSelect } — or { sep: true } / { section: 'TEXT' }.
const pop = document.createElement('div');
pop.className = 'popover';
pop.hidden = true;
document.body.appendChild(pop);

let popAnchor = null;

export const closePopover = () => { pop.hidden = true; pop.onclick = null; popAnchor = null; };

export function popover(anchor, items, { align = 'end' } = {}) {
  if (!pop.hidden && popAnchor === anchor) { closePopover(); return null; } // same button = toggle
  popAnchor = anchor;
  pop.innerHTML = items.map((item, i) => {
    if (item.sep) return '<div class="pop-sep"></div>';
    if (item.section) return `<div class="pop-section">${item.section}</div>`;
    return `<button class="pop-item${item.danger ? ' danger' : ''}" data-i="${i}">
      <span class="pop-ic">${item.glyph ? icon(item.glyph, 16) : ''}</span>
      <span class="pop-label">${item.label}</span>
      ${item.checked ? `<span class="pop-check">${icon('check', 14)}</span>` : ''}
      ${item.hint ? `<kbd class="pop-hint">${item.hint}</kbd>` : ''}
    </button>`;
  }).join('');

  pop.hidden = false;
  place(pop, anchor, align);

  pop.onclick = e => {
    const hit = e.target.closest('.pop-item');
    if (!hit) return;
    const item = items[Number(hit.dataset.i)];
    closePopover();
    item.onSelect?.();
  };
  return pop;
}

// Popovers hang off toolbar buttons (drop down) or taskbar chips (drop up) — pick by space.
function place(el, anchor, align) {
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const below = innerHeight - r.bottom;
  const left = align === 'end' ? r.right - w : r.left;
  el.style.left = Math.max(8, Math.min(left, innerWidth - w - 8)) + 'px';
  if (below > h + 16 || below > r.top) {
    el.style.top = (r.bottom + 8) + 'px';
    el.style.bottom = 'auto';
    el.style.maxHeight = Math.max(140, below - 20) + 'px';
  } else {
    el.style.top = 'auto';
    el.style.bottom = (innerHeight - r.top + 8) + 'px';
    el.style.maxHeight = Math.max(140, r.top - 20) + 'px';
  }
}

addEventListener('mousedown', e => {
  if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-popover-anchor]')) closePopover();
}, true);
addEventListener('keydown', e => { if (!pop.hidden && e.key === 'Escape') { e.stopPropagation(); closePopover(); } }, true);
addEventListener('resize', closePopover);
