// Toasts in the bottom right corner. Upload progress keeps its own handle and updates it;
// flash() is the fire-and-forget variant for short messages.
const container = document.createElement('div');
container.id = 'toasts';
document.body.appendChild(container);

export function toast(message) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  return el;
}

export function flash(message, cls = 'ok', ms = 2500) {
  const el = toast(message);
  if (cls) el.classList.add(cls);
  setTimeout(() => el.remove(), ms);
  return el;
}
