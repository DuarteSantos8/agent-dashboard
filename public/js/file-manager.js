// File manager for everything under UPLOAD_DIR: browse, upload, download, rename, delete.
// It is the counterpart to dropping a file on a terminal window — same directory, same paths.
import { createModal } from './modal.js';
import { api } from './api.js';
import { toast } from './toast.js';
import { uploadFiles } from './uploads.js';
import { esc, fmtAge, fmtSize } from './dom.js';

const modal = createModal({
  id: 'fm-modal',
  boxClass: 'fm-box',
  html: `
    <div class="fm-head">
      <span class="fm-title">▣ FILE MANAGER <span class="dim" id="fm-root"></span></span>
      <button class="win-btn" data-close title="Close">✕</button>
    </div>
    <div class="fm-bar">
      <div class="fm-crumbs" id="fm-crumbs"></div>
      <button class="btn fm-act" id="fm-mkdir">[ + FOLDER ]</button>
      <button class="btn fm-act" id="fm-upload">[ ⇪ UPLOAD ]</button>
    </div>
    <div class="fm-list" id="fm-list"></div>
    <div class="fm-foot dim" id="fm-foot">Tip: drop files here to upload them into the current folder.</div>`,
});

const list = modal.$('#fm-list');
const crumbs = modal.$('#fm-crumbs');
const foot = modal.$('#fm-foot');

const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.multiple = true;
fileInput.hidden = true;
document.body.appendChild(fileInput);

let path = '';  // current directory, relative to the upload root
let seq = 0;    // the last click wins — a slow response must not jump back

const fail = message => toast(`✗ ${message}`).classList.add('err');

export function openFileManager() {
  modal.open();
  reload();
}

async function reload() {
  const mySeq = ++seq;
  let data;
  try { data = await api.files(path); } catch { data = { error: 'network error' }; }
  if (mySeq !== seq) return; // a newer navigation is in flight — its result wins
  if (data.error) { list.innerHTML = `<div class="fm-empty err">✗ ${esc(data.error)}</div>`; return; }

  path = data.path || '';
  modal.$('#fm-root').textContent = data.root;
  renderCrumbs();

  const dirs = data.entries.filter(e => e.dir).length;
  foot.textContent = `${dirs} folders · ${data.entries.length - dirs} files — drop files here to upload them into this folder.`;

  list.innerHTML = '';
  if (!data.entries.length) { list.innerHTML = '<div class="fm-empty dim">— empty —</div>'; return; }
  for (const entry of data.entries) list.appendChild(renderRow(entry));
}

function renderCrumbs() {
  const parts = path ? path.split('/') : [];
  crumbs.innerHTML = '';

  const crumb = (label, rel) => {
    const el = document.createElement('span');
    el.className = 'fm-crumb';
    el.textContent = label;
    el.addEventListener('click', () => { path = rel; reload(); });
    crumbs.appendChild(el);
  };

  crumb('uploads', '');
  parts.forEach((part, i) => {
    const sep = document.createElement('span');
    sep.className = 'fm-sep';
    sep.textContent = '/';
    crumbs.appendChild(sep);
    crumb(part, parts.slice(0, i + 1).join('/'));
  });
}

function renderRow(entry) {
  const rel = (path ? path + '/' : '') + entry.name;
  const row = document.createElement('div');
  row.className = 'fm-row' + (entry.dir ? ' is-dir' : '');
  row.innerHTML = `
    <span class="fm-icon">${entry.dir ? '▣' : '·'}</span>
    <span class="fm-name">${esc(entry.name)}</span>
    <span class="fm-meta dim">${entry.dir ? '' : fmtSize(entry.size)} · ${fmtAge(entry.mtime)}</span>
    ${entry.dir ? '' : '<button class="fm-btn fm-dl" title="Download">↓</button>'}
    <button class="fm-btn fm-ren" title="Rename">✎</button>
    <button class="fm-del" title="Delete">✕</button>`;

  if (entry.dir) row.querySelector('.fm-name').addEventListener('click', () => { path = rel; reload(); });

  row.querySelector('.fm-dl')?.addEventListener('click', e => {
    e.stopPropagation();
    const a = document.createElement('a');
    a.href = api.downloadUrl(rel);
    a.download = entry.name;
    a.click();
  });

  row.querySelector('.fm-ren').addEventListener('click', async e => {
    e.stopPropagation();
    const name = prompt('New name:', entry.name);
    if (!name || name === entry.name) return;
    const result = await api.rename(rel, name);
    if (result.error) fail(result.error); else reload();
  });

  row.querySelector('.fm-del').addEventListener('click', async e => {
    e.stopPropagation();
    if (!confirm(`Really delete ${entry.name}${entry.dir ? ' and everything in it' : ''}?`)) return;
    const result = await api.remove(rel);
    if (result.error) fail(result.error); else reload();
  });

  return row;
}

modal.$('#fm-mkdir').addEventListener('click', async () => {
  const name = prompt('Name of the new folder:');
  if (!name) return;
  const result = await api.mkdir(path, name);
  if (result.error) fail(result.error); else reload();
});

modal.$('#fm-upload').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const files = [...fileInput.files];
  fileInput.value = '';
  await uploadFiles(files, { dir: path });
  if (modal.isOpen) reload();
});

// Drop straight into the manager → upload into the folder that is open.
modal.box.addEventListener('dragover', e => { e.preventDefault(); modal.root.classList.add('dropping'); });
modal.box.addEventListener('dragleave', e => { if (!modal.box.contains(e.relatedTarget)) modal.root.classList.remove('dropping'); });
modal.box.addEventListener('drop', async e => {
  e.preventDefault();
  modal.root.classList.remove('dropping');
  if (!e.dataTransfer.files.length) return;
  await uploadFiles([...e.dataTransfer.files], { dir: path });
  if (modal.isOpen) reload();
});
