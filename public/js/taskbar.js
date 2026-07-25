// The taskbar: one chip per session, optionally grouped into folders. Chips carry the
// activity dot, the hover preview and the menu for alias, colour and folder.
import { $, esc, fmtAge, canHover, placeAbove } from './dom.js';
import { api } from './api.js';
import * as store from './store.js';
import * as bus from './bus.js';
import * as deck from './deck.js';

const sessionList = $('session-list');
const CHIP_COLORS = ['#39ff6e', '#ffb347', '#4db5ff', '#ff6ec7', '#ff4d4d', '#b388ff', '#fff27a', '#7dffa0'];
const AGENT_PREFIX = /^agent-/;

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
      peek.style.left = Math.max(6, Math.min(r.left, innerWidth - peek.offsetWidth - 6)) + 'px';
      peek.style.bottom = (innerHeight - r.top + 8) + 'px';
    }, 350);
  });
  chip.addEventListener('mouseleave', hidePeek);
  chip.addEventListener('mousedown', hidePeek);
}

// ---------- Chips ----------
async function killSession(name) {
  if (!confirm(`Really KILL ${name}? The agent dies with it.`)) return;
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
  if (meta.color) chip.style.setProperty('--chip', meta.color);
  chip.title = `${session.name}${meta.alias ? ` “${meta.alias}”` : ''} · up ${fmtAge(session.created)}` +
    ` · process: ${session.cmd}` + (open ? '' : ' · click to open');
  chip.innerHTML = `<span class="led ${isClaude ? 'claude' : (session.attached ? 'active' : '')}"></span>
    <span class="chip-name">${esc(meta.alias || session.name)}</span><span class="dim">${esc(session.cmd)} · ${fmtAge(session.created)}</span>
    <span class="chip-menu" title="Name / colour / folder">⋯</span>
    <span class="chip-kill" title="Kill the session">✕</span>`;

  chip.addEventListener('click', e => {
    if (e.target.classList.contains('chip-kill')) killSession(session.name);
    else if (e.target.classList.contains('chip-menu')) openChipMenu(session.name, e.target);
    else deck.openWindow(session.name);
  });

  armPeek(chip, session.name);
  return chip;
}

// Only re-render when something actually changed, otherwise hovering flickers.
let signature = '';

export function renderTaskbar(sessions) {
  const sig = JSON.stringify([
    sessions.map(s => [s.name, s.cmd, s.attached, Math.floor((Date.now() - s.created) / 60000)]),
    store.getAgents(), store.getFolders(), deck.openNames(), [...unread],
  ]);
  if (sig === signature) return;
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
  head.innerHTML = `<span class="folder-name" title="Rename">▣ ${esc(folder.name)}</span>
    <span class="folder-menu" title="Colour">⋯</span>
    <span class="folder-del" title="Delete the folder">✕</span>`;
  head.querySelector('.folder-name').addEventListener('click', () => {
    const name = prompt('Rename folder:', folder.name);
    if (!name || !name.trim()) return;
    store.renameFolder(folder, name);
    refresh();
  });
  head.querySelector('.folder-menu').addEventListener('click', e => openFolderMenu(folder, e.target));
  head.querySelector('.folder-del').addEventListener('click', () => {
    if (!confirm(`Delete folder “${folder.name}”? The agents stay, they just become loose again.`)) return;
    store.deleteFolder(folder);
    refresh();
  });
  box.appendChild(head);

  const chips = document.createElement('div');
  chips.className = 'folder-chips';
  if (sessions.length) sessions.forEach(s => chips.appendChild(makeChip(s)));
  else chips.innerHTML = '<span class="folder-empty dim">— empty —</span>';
  box.appendChild(chips);

  return box;
}

// ---------- Chip menu: alias, colour, folder ----------
const menu = document.createElement('div');
menu.id = 'chip-menu';
menu.hidden = true;
document.body.appendChild(menu);

let menuTarget = null; // agent name, or null while the folder menu is showing

const closeMenu = () => { menu.hidden = true; menuTarget = null; };

const swatches = selected => CHIP_COLORS
  .map(c => `<span class="cm-color${selected === c ? ' sel' : ''}" data-c="${c}" style="background:${c}"></span>`)
  .join('') + `<span class="cm-color cm-none${selected ? '' : ' sel'}" data-c="" title="Default colour">✕</span>`;

function openChipMenu(name, anchor) {
  menuTarget = name;
  menu.onclick = null; // drop a folder-menu handler that may still be attached
  const meta = store.metaOf(name);
  menu.innerHTML = `
    <div class="cm-sec">AGENT ${esc(name.replace(AGENT_PREFIX, '#'))}</div>
    <div class="cm-folder cm-rename">✎ ${meta.alias ? esc(meta.alias) + ' — rename' : 'Give it a name'} …</div>
    <div class="cm-sec">COLOUR</div>
    <div class="cm-colors">${swatches(meta.color)}</div>
    <div class="cm-sec">FOLDER</div>
    <div class="cm-folders">
      <div class="cm-folder${meta.folder ? '' : ' sel'}" data-f="">— no folder —</div>
      ${store.getFolders().map(f => `<div class="cm-folder${meta.folder === f.id ? ' sel' : ''}" data-f="${f.id}">▣ ${esc(f.name)}</div>`).join('')}
      <div class="cm-folder cm-new">+ new folder …</div>
    </div>`;
  menu.hidden = false;
  placeAbove(menu, anchor);
}

// Folder colour — same popup element, different mode.
function openFolderMenu(folder, anchor) {
  const live = store.liveFolder(folder);
  if (!live) return;
  menuTarget = null;
  menu.innerHTML = `
    <div class="cm-sec">FOLDER “${esc(live.name)}”</div>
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

menu.addEventListener('click', e => {
  const name = menuTarget;
  if (!name) return;
  const meta = store.metaOf(name);

  if (e.target.closest('.cm-rename')) {
    const alias = prompt(`Display name for ${name} (empty = reset):`, meta.alias || '');
    if (alias !== null) {
      if (alias.trim()) meta.alias = alias.trim().slice(0, 40); else delete meta.alias;
      store.push();
    }
    closeMenu(); refresh(); return;
  }

  const swatch = e.target.closest('.cm-color');
  if (swatch) {
    if (swatch.dataset.c) meta.color = swatch.dataset.c; else delete meta.color;
    store.push();
    closeMenu(); refresh(); return;
  }

  if (e.target.closest('.cm-new')) {
    const name2 = prompt('Name of the new folder:');
    if (name2 && name2.trim()) { meta.folder = store.createFolder(name2).id; store.push(); }
    closeMenu(); refresh(); return;
  }

  const folder = e.target.closest('.cm-folder');
  if (folder) {
    if (folder.dataset.f) meta.folder = folder.dataset.f; else delete meta.folder;
    store.push();
    closeMenu(); refresh();
  }
});

addEventListener('mousedown', e => {
  if (!menu.hidden && !menu.contains(e.target) && !e.target.classList.contains('chip-menu')) closeMenu();
});
addEventListener('keydown', e => { if (!menu.hidden && e.key === 'Escape') closeMenu(); });

$('btn-new-folder').addEventListener('click', () => {
  const name = prompt('Name of the new folder:');
  if (!name || !name.trim()) return;
  store.createFolder(name);
  refresh();
});
