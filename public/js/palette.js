// Command palette — one keystroke away from every session and every action in the deck.
// It is the reason the toolbar can stay small: anything that is not a daily button lives here.
import { createModal } from './modal.js';
import { icon } from './icons.js';
import { esc, fmtAge, IS_MAC, isPhone, prettyName } from './dom.js';
import { api } from './api.js';
import { askText } from './ui.js';
import * as store from './store.js';
import * as settings from './settings.js';
import * as bus from './bus.js';
import * as deck from './deck.js';
import { openFileManager } from './file-manager.js';
import { openSettings } from './dialogs/settings.js';
import { openHelp } from './dialogs/help.js';

export const PALETTE_HINT = IS_MAC ? '⌘K' : 'Ctrl ⇧ K';

const modal = createModal({
  id: 'palette-modal',
  boxClass: 'palette',
  html: `
    <div class="pal-head">
      <span class="pal-ic">${icon('search', 18)}</span>
      <input id="pal-input" class="pal-input" placeholder="Search sessions or run a command…"
        spellcheck="false" autocomplete="off" autocapitalize="off" data-autofocus>
      <kbd class="pal-esc">esc</kbd>
    </div>
    <div class="pal-list" id="pal-list" role="listbox"></div>
    <div class="pal-foot">
      <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
      <span><kbd>↵</kbd> run</span>
      <span class="pal-foot-right">${esc('AgentDeck')}</span>
    </div>`,
});

const input = modal.$('#pal-input');
const list = modal.$('#pal-list');

let items = [];    // everything that can be matched
let shown = [];    // what the current query left over
let cursor = 0;

// ---------- Fuzzy matching ----------
// Subsequence match with a bonus for hits at word starts and for consecutive runs, so
// "ncl" finds "New Claude agent" and "ag2" finds "Agent 2".
function match(query, text) {
  if (!query) return { score: 0, hits: [] };
  const lower = text.toLowerCase();
  const hits = [];
  let at = 0, score = 0, streak = 0;
  for (const ch of query) {
    const found = lower.indexOf(ch, at);
    if (found < 0) return null;
    const wordStart = found === 0 || /[\s\-_/·.]/.test(lower[found - 1]);
    streak = found === at ? streak + 1 : 0;
    score += 10 + streak * 6 + (wordStart ? 8 : 0) - Math.min(found - at, 12);
    hits.push(found);
    at = found + 1;
  }
  return { score, hits };
}

const highlight = (text, hits) => {
  const set = new Set(hits);
  return [...text].map((ch, i) => (set.has(i) ? `<b>${esc(ch)}</b>` : esc(ch))).join('');
};

// ---------- Item list ----------
function sessionItems(sessions) {
  return sessions.map(session => {
    const meta = store.metaOf(session.name);
    const name = meta.alias || prettyName(session.name);
    const isClaude = /claude|node/.test(session.cmd);
    return {
      group: 'Sessions',
      title: name,
      subtitle: `${session.name} · ${session.cmd} · up ${fmtAge(session.created)}`,
      glyph: isClaude ? 'agent' : 'terminal',
      color: meta.color,
      hint: deck.isOpen(session.name) ? 'open' : '',
      run: () => deck.openWindow(session.name),
    };
  });
}

function actionItems() {
  const focused = deck.focusedName();
  const focusedLabel = focused ? (store.metaOf(focused).alias || prettyName(focused)) : '';
  const out = [
    { group: 'Create', title: 'New Claude agent', subtitle: 'Fresh tmux session with claude started', glyph: 'agent', run: () => deck.newSession('claude') },
    { group: 'Create', title: 'New shell', subtitle: 'Fresh tmux session with a plain shell', glyph: 'terminal', run: () => deck.newSession('shell') },
  ];

  if (focused) out.push(
    { group: 'Window', title: `Rename ${focusedLabel}`, glyph: 'pencil', run: () => renameAgent(focused) },
    { group: 'Window', title: 'Maximise / restore window', glyph: 'maximize', run: () => deck.toggleMaximize(focused) },
    { group: 'Window', title: 'Snap window left', glyph: 'snapLeft', run: () => deck.snapFocused('left') },
    { group: 'Window', title: 'Snap window right', glyph: 'snapRight', run: () => deck.snapFocused('right') },
    { group: 'Window', title: `Close window (${focusedLabel} keeps running)`, glyph: 'close', run: () => deck.closeWindow(focused) },
    { group: 'Window', title: `Kill ${focusedLabel}`, subtitle: 'Ends the session for good', glyph: 'power', danger: true, run: () => deck.killSession(focused) },
  );

  if (deck.openCount() > 1) out.push(
    { group: 'Window', title: 'Tile all windows', glyph: 'tile', run: () => deck.tileWindows() },
    { group: 'Window', title: 'Cascade all windows', glyph: 'cascade', run: () => deck.cascadeWindows() },
  );
  if (deck.openCount()) out.push(
    { group: 'Window', title: 'Close all windows', subtitle: 'Sessions keep running on the host', glyph: 'close', run: () => deck.closeAllWindows() },
  );

  out.push(
    { group: 'Deck', title: 'Files', subtitle: 'Browse, upload and download the shared upload folder', glyph: 'folder', run: openFileManager },
    { group: 'Deck', title: 'Appearance', subtitle: 'Accent, font, cursor, effects', glyph: 'sliders', run: openSettings },
    { group: 'Deck', title: 'Help', subtitle: 'Keyboard, mouse and touch', glyph: 'help', run: openHelp },
  );

  for (const theme of settings.THEME_PRESETS) out.push({
    group: 'Appearance',
    title: `Accent: ${theme.name}`,
    glyph: 'dot',
    color: theme.accent,
    hint: settings.settings.accent.toLowerCase() === theme.accent ? 'active' : '',
    run: () => settings.update({ accent: theme.accent }),
  });

  out.push(
    { group: 'Appearance', title: `Retro CRT effect: ${settings.settings.crt ? 'on' : 'off'}`, glyph: 'bolt', run: () => settings.update({ crt: !settings.settings.crt }) },
    { group: 'Appearance', title: `Terminal glow: ${settings.settings.glow ? 'on' : 'off'}`, glyph: 'bolt', run: () => settings.update({ glow: !settings.settings.glow }) },
    { group: 'Appearance', title: `Reduced motion: ${settings.settings.reduceMotion ? 'on' : 'off'}`, glyph: 'bolt', run: () => settings.update({ reduceMotion: !settings.settings.reduceMotion }) },
  );

  return out;
}

async function renameAgent(name) {
  const meta = store.metaOf(name);
  const alias = await askText({
    title: 'Name this agent',
    message: `Shown on the chip and in the window title instead of ${name}.`,
    value: meta.alias || '', placeholder: prettyName(name), allowEmpty: true, maxLength: 40,
  });
  if (alias === null) return;
  if (alias) meta.alias = alias; else delete meta.alias;
  store.push();
  bus.emit(bus.EVENTS.REFRESH);
}

// ---------- Render ----------
// Stable group-by: groups appear in the order of their best-scoring entry, entries keep
// their relative order within a group.
function regroup(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const key = entry.item.group;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return [...groups.values()].flat();
}

function render() {
  const query = input.value.trim().toLowerCase();
  const scored = [];
  for (const item of items) {
    const haystack = `${item.title} ${item.subtitle || ''} ${item.group}`;
    const hit = match(query, haystack);
    if (!hit) continue;
    const titleHit = match(query, item.title);
    scored.push({ item, score: (titleHit ? titleHit.score + 40 : hit.score), hits: titleHit ? titleHit.hits : [] });
  }
  // Without a query the natural order (sessions first) is the useful one.
  if (query) scored.sort((a, b) => b.score - a.score);
  // Sorting by score interleaves the groups, which would print the same heading two or
  // three times. Keep the groups in the order their best match put them, and pull each
  // group's items together underneath it.
  shown = regroup(scored).slice(0, 60);
  cursor = 0;

  if (!shown.length) {
    list.innerHTML = `<div class="pal-empty">Nothing matches “${esc(input.value)}”.</div>`;
    return;
  }

  let html = '';
  let group = null;
  shown.forEach((entry, i) => {
    const { item } = entry;
    if (item.group !== group) { group = item.group; html += `<div class="pal-group">${esc(group)}</div>`; }
    html += `<div class="pal-item${i === 0 ? ' sel' : ''}${item.danger ? ' danger' : ''}" data-i="${i}" role="option">
      <span class="pal-glyph"${item.color ? ` style="color:${item.color}"` : ''}>${icon(item.glyph || 'dot', 16)}</span>
      <span class="pal-text">
        <span class="pal-title">${highlight(item.title, entry.hits)}</span>
        ${item.subtitle ? `<span class="pal-sub">${esc(item.subtitle)}</span>` : ''}
      </span>
      ${item.hint ? `<span class="pal-hint">${esc(item.hint)}</span>` : ''}
    </div>`;
  });
  list.innerHTML = html;
}

function moveCursor(delta) {
  if (!shown.length) return;
  cursor = (cursor + delta + shown.length) % shown.length;
  for (const el of list.querySelectorAll('.pal-item')) el.classList.toggle('sel', Number(el.dataset.i) === cursor);
  list.querySelector('.pal-item.sel')?.scrollIntoView({ block: 'nearest' });
}

function run(index) {
  const entry = shown[index];
  if (!entry) return;
  modal.close();
  entry.item.run();
}

input.addEventListener('input', render);
input.addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { e.preventDefault(); moveCursor(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveCursor(-1); }
  else if (e.key === 'Enter') { e.preventDefault(); run(cursor); }
  else if (e.key === 'Tab') e.preventDefault(); // the palette is the only focus stop in here
});

list.addEventListener('mousemove', e => {
  const row = e.target.closest('.pal-item');
  if (!row || Number(row.dataset.i) === cursor) return;
  cursor = Number(row.dataset.i);
  for (const el of list.querySelectorAll('.pal-item')) el.classList.toggle('sel', el === row);
});
list.addEventListener('click', e => {
  const row = e.target.closest('.pal-item');
  if (row) run(Number(row.dataset.i));
});

export async function openPalette(prefill = '') {
  input.value = prefill;
  items = actionItems();
  render();
  modal.open();
  // Sessions come from the host — show the actions immediately and fold them in on arrival.
  const sessions = await api.sessions().catch(() => []);
  if (!modal.isOpen) return;
  sessions.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  items = [...sessionItems(sessions), ...actionItems()];
  render();
}

export const isPaletteOpen = () => modal.isOpen;

bus.on(bus.EVENTS.PALETTE, () => { if (!modal.isOpen) openPalette(); });

// Phones have no comfortable keyboard route — the omni button is the way in there.
if (isPhone()) input.placeholder = 'Search sessions or commands…';
