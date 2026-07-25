// Uploads land in UPLOAD_DIR on the host. The response carries the path there, and that is
// what makes a pasted screenshot useful: onPath types it into the target session.
import { api } from './api.js';
import { toast } from './toast.js';

// Clipboard images arrive as an unnamed blob — give them a name and an extension.
export function namedFile(file) {
  if (file.name) return file;
  const ext = ((file.type || '').split('/')[1] || 'bin').replace('+xml', '');
  try { return new File([file], `paste-${Date.now()}.${ext}`, { type: file.type }); }
  catch { return file; } // very old browsers without the File constructor
}

// opts: { dir } upload into this subdirectory, { onPath } called with the path on the host.
export function uploadFile(file, opts = {}) {
  file = namedFile(file);
  return new Promise(resolve => {
    const t = toast(`⇪ ${file.name} …`);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', api.uploadUrl(file.name, opts.dir));
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');

    const done = (ok, message, cls) => {
      t.textContent = message;
      t.classList.add(cls);
      setTimeout(() => t.remove(), 8000);
      resolve(ok);
    };

    xhr.upload.onprogress = e => {
      if (e.lengthComputable) t.textContent = `⇪ ${file.name} ${Math.round(e.loaded / e.total * 100)}%`;
    };
    xhr.onload = () => {
      let r = {};
      try { r = JSON.parse(xhr.responseText); } catch { /* non-JSON error page */ }
      if (xhr.status === 200 && r.path) {
        if (opts.onPath) opts.onPath(r.path);
        done(true, `✓ ${r.path}`, 'ok');
      } else {
        done(false, `✗ ${file.name}: ${r.error || 'HTTP ' + xhr.status}`, 'err');
      }
    };
    xhr.onerror = () => done(false, `✗ ${file.name}: network error`, 'err');
    xhr.send(file);
  });
}

// Sequentially, so the toasts and the typed paths stay in order.
export async function uploadFiles(files, opts = {}) {
  for (const file of files) await uploadFile(file, opts);
}
