// Every dialog in AgentDeck is the same thing: a backdrop with one box, closed by the ✕
// button, a click on the backdrop or Escape. This builds that once.

export function createModal({ id, boxClass, html }) {
  const root = document.createElement('div');
  root.id = id;
  root.hidden = true;
  root.innerHTML = `<div class="${boxClass}">${html}</div>`;
  document.body.appendChild(root);

  const closeHandlers = new Set();

  const modal = {
    root,
    box: root.firstElementChild,
    $: sel => root.querySelector(sel),
    get isOpen() { return !root.hidden; },
    open() { root.hidden = false; },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      for (const fn of closeHandlers) fn();
    },
    onClose(fn) { closeHandlers.add(fn); },
  };

  root.addEventListener('mousedown', e => { if (e.target === root) modal.close(); });
  addEventListener('keydown', e => { if (modal.isOpen && e.key === 'Escape') modal.close(); });
  const closeBtn = root.querySelector('[data-close]');
  if (closeBtn) closeBtn.addEventListener('click', () => modal.close());

  return modal;
}
