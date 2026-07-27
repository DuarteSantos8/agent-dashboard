// Every dialog in AgentDeck is the same thing: a backdrop with one box, closed by the ✕
// button, a click on the backdrop or Escape. This builds that once.
//
// The open dialogs form a stack: Escape closes the topmost one only (a sheet on top of the
// command palette must not close both), and focus returns to whatever was focused before.

const stack = [];

const FOCUSABLE = 'button:not([disabled]), input:not([type="hidden"]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

export function createModal({ id, boxClass, html }) {
  const root = document.createElement('div');
  root.id = id;
  root.className = 'modal';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `<div class="modal-box ${boxClass}">${html}</div>`;
  document.body.appendChild(root);

  const closeHandlers = new Set();
  let returnFocus = null;

  const modal = {
    root,
    box: root.firstElementChild,
    $: sel => root.querySelector(sel),
    get isOpen() { return !root.hidden; },

    open() {
      if (!root.hidden) return;
      returnFocus = document.activeElement;
      root.hidden = false;
      stack.push(modal);
      // Let the box paint once, then hand over the keyboard: the marked field, or the box.
      requestAnimationFrame(() => {
        const first = root.querySelector('[data-autofocus]') || root.querySelector(FOCUSABLE);
        (first || modal.box).focus?.({ preventScroll: true });
      });
    },

    close() {
      if (root.hidden) return;
      root.hidden = true;
      const at = stack.indexOf(modal);
      if (at >= 0) stack.splice(at, 1);
      for (const fn of closeHandlers) fn();
      // Only take focus back if nothing else grabbed it in the meantime (e.g. a follow-up dialog).
      if (returnFocus && (document.activeElement === document.body || document.activeElement === null))
        returnFocus.focus?.({ preventScroll: true });
      returnFocus = null;
    },

    onClose(fn) { closeHandlers.add(fn); },
  };

  modal.box.tabIndex = -1;
  root.addEventListener('mousedown', e => { if (e.target === root) modal.close(); });
  const closeBtn = root.querySelector('[data-close]');
  if (closeBtn) closeBtn.addEventListener('click', () => modal.close());

  return modal;
}

export const topModal = () => stack[stack.length - 1] || null;

addEventListener('keydown', e => {
  const top = topModal();
  if (!top) return;

  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    top.close();
    return;
  }

  // Keep Tab inside the dialog — otherwise focus wanders into the terminal behind it.
  if (e.key !== 'Tab') return;
  const items = [...top.root.querySelectorAll(FOCUSABLE)].filter(el => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
}, true);
