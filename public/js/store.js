// Shared agent metadata: alias, colour and folder per agent, plus the folder list.
// tmux only knows "agent-N", so all of this lives in data/meta.json on the server and every
// device sees the same deck. localStorage is a start-up cache (and the migration source for
// the old per-browser version), never the source of truth.
import { api } from './api.js';
import { loadJSON, saveJSON } from './dom.js';
import { flash } from './toast.js';

const META_KEY = 'ac_agent_meta'; // { "agent-1": { color, folder, alias } }
const FOLD_KEY = 'ac_folders';    // [{ id, name, color }]

let agents = loadJSON(META_KEY, {});
let folders = loadJSON(FOLD_KEY, []);

export const getAgents = () => agents;
export const getFolders = () => folders;
export const metaOf = name => agents[name] || (agents[name] = {});

const cacheLocally = () => { saveJSON(META_KEY, agents); saveJSON(FOLD_KEY, folders); };

// ---------- Sync ----------
// Local edits are pushed debounced; incoming server state must never overwrite an edit
// that is still on its way out.
let dirty = false;
let timer = null;
let pushSeq = 0; // only the newest edit may clear `dirty` or retry

export function push() {
  dirty = true;
  cacheLocally();
  const seq = ++pushSeq;
  clearTimeout(timer);
  timer = setTimeout(async function attempt() {
    try {
      await api.metaPut({ agents, folders });
      if (seq === pushSeq) dirty = false; // no newer edit in the meantime
    } catch {
      if (seq !== pushSeq) return; // a newer edit owns the sync now
      flash('✗ Could not sync colours/folders — retrying', 'err');
      timer = setTimeout(attempt, 5000);
    }
  }, 400);
}

export async function pull() {
  let remote;
  try { remote = await api.metaGet(); } catch { return; } // offline → keep local state
  if (dirty) return; // our own PUT is in flight

  const hasRemote = Object.keys(remote.agents || {}).length || (remote.folders || []).length;
  const hasLocal = Object.keys(agents).some(k => Object.keys(agents[k]).length) || folders.length;
  if (!hasRemote && hasLocal) { push(); return; } // migration: upload the old browser state

  const incoming = { agents: remote.agents || {}, folders: remote.folders || [] };
  // Unchanged? Keep object identity — open menus and listeners would point at orphans.
  if (JSON.stringify(incoming) === JSON.stringify({ agents, folders })) return;
  agents = incoming.agents;
  folders = incoming.folders;
}

// Forget a dead session locally, otherwise the next agent with that number inherits its
// alias and colour — and the next push would revive entries the server already dropped.
export function forget(name) {
  if (!agents[name]) return;
  delete agents[name];
  saveJSON(META_KEY, agents);
}

export function pruneTo(liveNames) {
  const live = new Set(liveNames);
  for (const name of Object.keys(agents)) if (!live.has(name)) delete agents[name];
}

// ---------- Folders ----------
const newFolderId = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);

export function createFolder(name) {
  const folder = { id: newFolderId(), name: name.trim() };
  folders.push(folder);
  push();
  return folder;
}

// Always resolve the LIVE object by id: pull() may have replaced `folders` while taskbar
// listeners still hold closures over the old ones.
export const liveFolder = folder => folders.find(f => f.id === folder.id);

export function renameFolder(folder, name) {
  const live = liveFolder(folder);
  if (!live || !name.trim()) return;
  live.name = name.trim();
  push();
}

export function setFolderColor(folder, color) {
  const live = liveFolder(folder);
  if (!live) return;
  if (color) live.color = color; else delete live.color;
  push();
}

export function deleteFolder(folder) {
  const live = liveFolder(folder);
  if (!live) return;
  folders = folders.filter(f => f.id !== live.id);
  for (const name of Object.keys(agents)) if (agents[name].folder === live.id) delete agents[name].folder;
  push();
}
