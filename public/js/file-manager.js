// File manager for everything under UPLOAD_DIR: browse, upload, download, rename, delete.
// It is the counterpart to dropping a file on a terminal window — same directory, same paths.
import { createModal } from './modal.js';
import { api } from './api.js';
import { icon } from './icons.js';
import { askText, confirmAction } from './ui.js';
import { flash } from './toast.js';
import { uploadFiles } from './uploads.js';
import { esc, fmtAge, fmtSize } from './dom.js';

const modal = createModal({
  id: 'fm-modal',
  boxClass: 'panel fm-box',
  html: `
    <div class="panel-head">
      <h2 class="panel-title">Files <span class="panel-target" id="fm-root"></span></h2>
      <button class="icon-btn" data-close aria-label="Close">${icon('close', 16)}</button>
    </div>
    <div class="fm-bar">
      <div class="fm-crumbs" id="fm-crumbs"></div>
      <button class="btn btn-quiet" id="fm-mkdir">${icon('folderPlus', 15)}<span class="btn-label">New folder</span></button>
      <button class="btn btn-primary" id="fm-upload">${icon('upload', 15)}<span class="btn-label">Upload</span></button>
    </div>
    <div class="fm-list" id="fm-list"></div>
    <div class="panel-foot">
      <span class="foot-hint" id="fm-foot">Drop files here to upload them into the current folder.</span>
    </div>`,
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

const fail = message => flash(message, 'err', 4000);

export function openFileManager() {
  modal.open();
  reload();
}

async function reload() {
  const mySeq = ++seq;
  let data;
  try { data = await api.files(path); } catch { data = { error: 'network error' }; }
  if (mySeq !== seq) return; // a newer navigation is in flight — its result wins
  if (data.error) { list.innerHTML = `<div class="fm-empty err">${esc(data.error)}</div>`; return; }

  path = data.path || '';
  modal.$('#fm-root').textContent = data.root;
  renderCrumbs();

  const dirs = data.entries.filter(e => e.dir).length;
  const files = data.entries.length - dirs;
  foot.textContent = `${dirs} folder${dirs === 1 ? '' : 's'} · ${files} file${files === 1 ? '' : 's'}` +
    ' — drop files here to upload them into this folder.';

  list.innerHTML = '';
  if (!data.entries.length) { list.innerHTML = '<div class="fm-empty">This folder is empty.</div>'; return; }
  for (const entry of data.entries) list.appendChild(renderRow(entry));
}

function renderCrumbs() {
  const parts = path ? path.split('/') : [];
  crumbs.innerHTML = '';

  const crumb = (label, rel, last) => {
    const el = document.createElement('button');
    el.className = 'fm-crumb' + (last ? ' last' : '');
    el.textContent = label;
    el.addEventListener('click', () => { path = rel; reload(); });
    crumbs.appendChild(el);
  };

  crumb('uploads', '', !parts.length);
  parts.forEach((part, i) => {
    crumbs.insertAdjacentHTML('beforeend', `<span class="fm-sep">${icon('chevron', 12)}</span>`);
    crumb(part, parts.slice(0, i + 1).join('/'), i === parts.length - 1);
  });
}

function renderRow(entry) {
  const rel = (path ? path + '/' : '') + entry.name;
  const row = document.createElement('div');
  row.className = 'fm-row' + (entry.dir ? ' is-dir' : '');
  row.innerHTML = `
    <span class="fm-icon">${icon(entry.dir ? 'folder' : 'file', 16)}</span>
    <span class="fm-name">${esc(entry.name)}</span>
    <span class="fm-meta">${entry.dir ? '' : fmtSize(entry.size) + ' · '}${fmtAge(entry.mtime)}</span>
    <span class="fm-tools">
      ${entry.dir ? '' : `<button class="icon-btn sm fm-dl" title="Download" aria-label="Download">${icon('download', 15)}</button>`}
      <button class="icon-btn sm fm-ren" title="Rename" aria-label="Rename">${icon('pencil', 15)}</button>
      <button class="icon-btn sm danger fm-del" title="Delete" aria-label="Delete">${icon('trash', 15)}</button>
    </span>`;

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
    const name = await askText({ title: 'Rename', value: entry.name, placeholder: entry.name, maxLength: 120 });
    if (!name || name === entry.name) return;
    const result = await api.rename(rel, name);
    if (result.error) fail(result.error); else reload();
  });

  row.querySelector('.fm-del').addEventListener('click', async e => {
    e.stopPropagation();
    const ok = await confirmAction({
      title: `Delete ${entry.name}?`,
      message: entry.dir
        ? 'The folder and everything inside it is removed from the host.'
        : 'The file is removed from the host.',
      confirmLabel: 'Delete',
    });
    if (!ok) return;
    const result = await api.remove(rel);
    if (result.error) fail(result.error); else reload();
  });

  return row;
}

modal.$('#fm-mkdir').addEventListener('click', async () => {
  const name = await askText({ title: 'New folder', placeholder: 'Folder name', confirmLabel: 'Create', maxLength: 120 });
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
