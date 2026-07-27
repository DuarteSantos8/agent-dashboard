// The dock: one chip per session, optionally grouped into folders. Chips carry the activity
// dot, the hover preview and the menu for alias, colour, folder and kill.
import { $, esc, fmtAge, canHover, placeAbove, prettyName } from './dom.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { askText, confirmAction } from './ui.js';
import * as store from './store.js';
import * as bus from './bus.js';
import * as deck from './deck.js';

const sessionList = $('session-list');
const CHIP_COLORS = ['#0a84ff', '#30d158', '#ffd60a', '#ff9f0a', '#ff453a', '#bf5af2', '#ff375f', '#64d2ff'];

const refresh = () => bus.emit(bus.EVENTS.REFRESH);

// ---------- Activity dots ----------
const unread = new Set();

const chipOf = name => sessionList.querySelector(`.task-chip[data-name="${name}"]`);

bus.on(bus.EVENTS.ACTIVITY, name => {
  if (unread.has(name)) return;
  unread.add(name);
  chipOf(name)?.classList.add('unread');
});

bus.on(bus.EVENTS.FOCUS, name => {
  if (!unread.delete(name)) return;
  chipOf(name)?.classList.remove('unread');
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && deck.focusedName()) bus.emit(bus.EVENTS.FOCUS, deck.focusedName());
});

// ---------- Hover preview ----------
const peek = document.createElement('pre');
peek.id = 'peek';
peek.hidden = true;
document.body.appendChild(peek);

let peekTimer = null;
let peekFor = null;

function hidePeek() {
  clearTimeout(peekTimer);
  peek.hidden = true;
  peekFor = null;
}

// After a short pause, show the last terminal lines above the chip.
function armPeek(chip, name) {
  if (!canHover()) return; // touch has no hover
  chip.addEventListener('mouseenter', () => {
    clearTimeout(peekTimer);
    peekFor = name;
    peekTimer = setTimeout(async () => {
      let text = '';
      try { text = await api.preview(name); } catch { return; }
      if (peekFor !== name) return; // the mouse moved on long ago
      peek.textContent = text.replace(/\s+$/, '') || '— empty —';
      peek.hidden = false;
      const r = chip.getBoundingClientRect();
      peek.style.left = Math.max(8, Math.min(r.left, innerWidth - peek.offsetWidth - 8)) + 'px';
      peek.style.bottom = (innerHeight - r.top + 10) + 'px';
    }, 350);
  });
  chip.addEventListener('mouseleave', hidePeek);
  chip.addEventListener('mousedown', hidePeek);
}

// ---------- Chips ----------
async function killSession(name) {
  const alias = store.metaOf(name).alias || prettyName(name);
  const ok = await confirmAction({
    title: `Kill ${alias}?`,
    message: 'The session and everything running in it — including the agent — ends for good. This cannot be undone.',
    confirmLabel: 'Kill session',
    glyph: 'power',
  });
  if (!ok) return;
  await api.kill(name);
  store.forget(name);
  deck.closeWindow(name);
  refresh();
}

function makeChip(session) {
  const meta = store.metaOf(session.name);
  const isClaude = /claude|node/.test(session.cmd);
  const open = deck.isOpen(session.name);

  const chip = document.createElement('div');
  chip.className = 'task-chip' + (open ? ' open' : '') +
    (meta.color ? ' tinted' : '') + (unread.has(session.name) ? ' unread' : '');
  chip.dataset.name = session.name;
  chip.tabIndex = 0;
  if (meta.color) chip.style.setProperty('--chip', meta.color);
  chip.title = `${session.name}${meta.alias ? ` “${meta.alias}”` : ''} · up ${fmtAge(session.created)}` +
    ` · ${session.cmd}` + (open ? '' : ' · click to open');
  chip.innerHTML = `<span class="led ${isClaude ? 'busy' : (session.attached ? 'active' : '')}"></span>
    <span class="chip-text">
      <span class="chip-name">${esc(meta.alias || prettyName(session.name))}</span>
      <span class="chip-meta">${esc(session.cmd)} · ${fmtAge(session.created)}</span>
    </span>
    <button class="chip-btn chip-menu" title="Rename, colour, group, kill" aria-label="Session menu">${icon('sliders', 14)}</button>`;

  chip.addEventListener('click', e => {
    if (e.target.closest('.chip-menu')) openChipMenu(session.name, e.target.closest('.chip-menu'));
    else deck.openWindow(session.name);
  });
  chip.addEventListener('keydown', e => {
    // Only when the chip itself has the keyboard — Enter on the nested menu button already
    // opens the menu, and must not open the window on top of it.
    if (e.target !== chip) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); deck.openWindow(session.name); }
  });

  armPeek(chip, session.name);
  return chip;
}

// Only re-render when something actually changed, otherwise hovering flickers.
let signature = '';
let pendingRender = null; // a render held back while the chip menu is open

export function renderTaskbar(sessions) {
  // A killed session must not keep its activity dot alive in the set forever. Pruning before
  // the signature keeps it out of the comparison, so this does not cause a second render.
  const live = new Set(sessions.map(s => s.name));
  for (const name of unread) if (!live.has(name)) unread.delete(name);

  const sig = JSON.stringify([
    sessions.map(s => [s.name, s.cmd, s.attached, Math.floor((Date.now() - s.created) / 60000)]),
    store.getAgents(), store.getFolders(), deck.openNames(), [...unread],
  ]);
  if (sig === signature) return;
  // Re-rendering pulls the chip the open menu is anchored to out from under it. The dock
  // only ever changes by a minute of uptime here, so it can wait until the menu is gone.
  if (!menu.hidden) { pendingRender = sessions; return; }
  pendingRender = null;
  signature = sig;
  hidePeek();
  sessionList.innerHTML = '';

  const folders = store.getFolders();
  const known = new Set(folders.map(f => f.id));
  const grouped = new Map(); // folder id -> sessions
  const loose = [];
  for (const session of sessions) {
    const folderId = store.metaOf(session.name).folder;
    if (folderId && known.has(folderId)) {
      if (!grouped.has(folderId)) grouped.set(folderId, []);
      grouped.get(folderId).push(session);
    } else {
      loose.push(session);
    }
  }

  if (!sessions.length && !folders.length) {
    sessionList.innerHTML = '<span class="dock-empty">No sessions yet — start one above.</span>';
    return;
  }

  for (const folder of folders) sessionList.appendChild(renderFolder(folder, grouped.get(folder.id) || []));
  loose.forEach(session => sessionList.appendChild(makeChip(session)));
}

// Every folder is shown, empty ones included — that is how you fill or delete them.
function renderFolder(folder, sessions) {
  const box = document.createElement('div');
  box.className = 'folder' + (folder.color ? ' tinted' : '');
  if (folder.color) box.style.setProperty('--chip', folder.color);

  const head = document.createElement('div');
  head.className = 'folder-head';
  head.innerHTML = `<span class="folder-ic">${icon('folder', 14)}</span>
    <span class="folder-name" title="Rename">${esc(folder.name)}</span>
    <button class="chip-btn folder-menu" title="Colour" aria-label="Group colour">${icon('sliders', 13)}</button>
    <button class="chip-btn folder-del" title="Delete the group" aria-label="Delete group">${icon('close', 13)}</button>`;

  head.querySelector('.folder-name').addEventListener('click', async () => {
    const name = await askText({ title: 'Rename group', value: folder.name, placeholder: 'Group name' });
    if (!name) return;
    store.renameFolder(folder, name);
    refresh();
  });
  head.querySelector('.folder-menu').addEventListener('click', e => openFolderMenu(folder, e.currentTarget));
  head.querySelector('.folder-del').addEventListener('click', async () => {
    const ok = await confirmAction({
      title: `Delete group “${folder.name}”?`,
      message: 'The agents keep running — they just become loose chips again.',
      confirmLabel: 'Delete group',
    });
    if (!ok) return;
    store.deleteFolder(folder);
    refresh();
  });
  box.appendChild(head);

  const chips = document.createElement('div');
  chips.className = 'folder-chips';
  if (sessions.length) sessions.forEach(s => chips.appendChild(makeChip(s)));
  else chips.innerHTML = '<span class="folder-empty">empty</span>';
  box.appendChild(chips);

  return box;
}

// ---------- Chip menu: alias, colour, folder, kill ----------
const menu = document.createElement('div');
menu.id = 'chip-menu';
menu.className = 'popover';
menu.hidden = true;
document.body.appendChild(menu);

let menuTarget = null; // agent name, or null while the folder menu is showing

function closeMenu() {
  menu.hidden = true;
  menuTarget = null;
  if (pendingRender) renderTaskbar(pendingRender); // catch up on what was held back
}

const swatches = selected => CHIP_COLORS
  .map(c => `<button class="cm-color${selected === c ? ' sel' : ''}" data-c="${c}" style="background:${c}" aria-label="Colour"></button>`)
  .join('') + `<button class="cm-color cm-none${selected ? '' : ' sel'}" data-c="" title="Default colour" aria-label="Default colour">${icon('close', 12)}</button>`;

function openChipMenu(name, anchor) {
  menuTarget = name;
  menu.onclick = null; // drop a folder-menu handler that may still be attached
  const meta = store.metaOf(name);
  menu.innerHTML = `
    <div class="pop-section">${esc(prettyName(name))}</div>
    <button class="pop-item cm-rename"><span class="pop-ic">${icon('pencil', 16)}</span>
      <span class="pop-label">${meta.alias ? 'Rename' : 'Give it a name'}…</span></button>
    <div class="pop-sep"></div>
    <div class="pop-section">Colour</div>
    <div class="cm-colors">${swatches(meta.color)}</div>
    <div class="pop-sep"></div>
    <div class="pop-section">Group</div>
    <div class="cm-folders">
      <button class="pop-item cm-folder${meta.folder ? '' : ' sel'}" data-f=""><span class="pop-ic"></span><span class="pop-label">No group</span></button>
      ${store.getFolders().map(f => `<button class="pop-item cm-folder${meta.folder === f.id ? ' sel' : ''}" data-f="${f.id}">
        <span class="pop-ic">${icon('folder', 16)}</span><span class="pop-label">${esc(f.name)}</span></button>`).join('')}
      <button class="pop-item cm-new"><span class="pop-ic">${icon('plus', 16)}</span><span class="pop-label">New group…</span></button>
    </div>
    <div class="pop-sep"></div>
    <button class="pop-item danger cm-kill"><span class="pop-ic">${icon('power', 16)}</span>
      <span class="pop-label">Kill session</span></button>`;
  menu.hidden = false;
  placeAbove(menu, anchor);
}

// Folder colour — same popup element, different mode.
function openFolderMenu(folder, anchor) {
  const live = store.liveFolder(folder);
  if (!live) return;
  menuTarget = null;
  menu.innerHTML = `
    <div class="pop-section">${esc(live.name)}</div>
    <div class="cm-colors">${swatches(live.color)}</div>`;
  menu.onclick = e => {
    const swatch = e.target.closest('.cm-color');
    if (!swatch) return;
    store.setFolderColor(live, swatch.dataset.c);
    menu.onclick = null;
    closeMenu();
    refresh();
  };
  menu.hidden = false;
  placeAbove(menu, anchor);
}

menu.addEventListener('click', async e => {
  const name = menuTarget;
  if (!name) return;
  const meta = store.metaOf(name);

  if (e.target.closest('.cm-rename')) {
    closeMenu();
    const alias = await askText({
      title: 'Name this agent',
      message: `Shown on the chip and in the window title instead of ${name}.`,
      value: meta.alias || '',
      placeholder: prettyName(name),
      allowEmpty: true,
      maxLength: 40,
    });
    if (alias !== null) {
      if (alias) meta.alias = alias.slice(0, 40); else delete meta.alias;
      store.push();
    }
    refresh(); return;
  }

  const swatch = e.target.closest('.cm-color');
  if (swatch) {
    if (swatch.dataset.c) meta.color = swatch.dataset.c; else delete meta.color;
    store.push();
    closeMenu(); refresh(); return;
  }

  if (e.target.closest('.cm-kill')) { closeMenu(); killSession(name); return; }

  if (e.target.closest('.cm-new')) {
    closeMenu();
    const folderName = await askText({ title: 'New group', placeholder: 'e.g. Homelab', confirmLabel: 'Create' });
    if (folderName) { meta.folder = store.createFolder(folderName).id; store.push(); }
    refresh(); return;
  }

  const folder = e.target.closest('.cm-folder');
  if (folder) {
    if (folder.dataset.f) meta.folder = folder.dataset.f; else delete meta.folder;
    store.push();
    closeMenu(); refresh();
  }
});

addEventListener('mousedown', e => {
  if (!menu.hidden && !menu.contains(e.target) && !e.target.closest('.chip-menu, .folder-menu')) closeMenu();
});
addEventListener('keydown', e => { if (!menu.hidden && e.key === 'Escape') { e.stopPropagation(); closeMenu(); } }, true);

$('btn-new-folder').addEventListener('click', async () => {
  const name = await askText({ title: 'New group', placeholder: 'e.g. Homelab', confirmLabel: 'Create' });
  if (!name) return;
  store.createFolder(name);
  refresh();
});
