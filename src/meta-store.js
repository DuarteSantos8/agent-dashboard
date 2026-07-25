// Names, colours and folders of the agents. tmux only knows "agent-N"; everything
// cosmetic lives here so that phone and desktop show the same deck. Writes are atomic
// (tmp + rename), reads are from memory — this is a single-user tool, not a database.
const fs = require('fs');
const path = require('path');
const { DATA_DIR, SESSION_RE } = require('./config');

const META_FILE = path.join(DATA_DIR, 'meta.json');

// Client input is filtered hard: known fields only, bounded lengths, validated values.
// Angle brackets are dropped as defence in depth — the frontend escapes as well.
const cleanStr = (v, max) => typeof v === 'string'
  ? v.replace(/[\x00-\x1f\x7f<>]/g, '').slice(0, max) : '';
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;
const ID_RE = /^[\w-]{1,40}$/;

function sanitize(body) {
  const out = { agents: {}, folders: [] };
  if (!body || typeof body !== 'object') return out;

  const agents = (body.agents && typeof body.agents === 'object') ? body.agents : {};
  for (const [name, value] of Object.entries(agents)) {
    if (!SESSION_RE.test(name) || !value || typeof value !== 'object') continue;
    const agent = {};
    if (COLOR_RE.test(value.color || '')) agent.color = value.color;
    if (ID_RE.test(value.folder || '')) agent.folder = value.folder;
    const alias = cleanStr(value.alias, 40).trim();
    if (alias) agent.alias = alias;
    if (Object.keys(agent).length) out.agents[name] = agent;
  }

  const folders = Array.isArray(body.folders) ? body.folders.slice(0, 100) : [];
  for (const f of folders) {
    if (!f || typeof f !== 'object' || !ID_RE.test(f.id || '')) continue;
    const name = cleanStr(f.name, 40).trim();
    if (!name) continue;
    const folder = { id: f.id, name };
    if (COLOR_RE.test(f.color || '')) folder.color = f.color;
    out.folders.push(folder);
  }
  return out;
}

function read() {
  try {
    const parsed = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
    if (parsed && typeof parsed === 'object')
      return { agents: parsed.agents || {}, folders: parsed.folders || [] };
  } catch { /* missing or corrupt → start fresh */ }
  return { agents: {}, folders: [] };
}

fs.mkdirSync(DATA_DIR, { recursive: true });
let meta = read();

function write() {
  const tmp = META_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2));
  fs.renameSync(tmp, META_FILE);
}

module.exports = {
  all: () => meta,

  // Whole record, last write wins — fine for a handful of devices on one LAN.
  replace(body) {
    meta = sanitize(body);
    write();
  },

  // A killed agent must not bequeath its colour and alias to the next agent-N.
  forget(name) {
    if (!meta.agents[name]) return;
    delete meta.agents[name];
    write();
  },
};
