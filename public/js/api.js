// Thin wrapper around the HTTP API. Endpoints that can fail in a way the user should see
// resolve to { error } instead of throwing — callers check for it.

const json = (url, opts) => fetch(url, opts).then(r => r.json());

const send = (url, method, body) => json(url, {
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const q = s => encodeURIComponent(s || '');

export const api = {
  sessions: () => json('/api/sessions'),
  create: mode => send('/api/sessions', 'POST', { mode }),
  kill: name => json('/api/sessions/' + name, { method: 'DELETE' }),
  preview: name => fetch(`/api/sessions/${name}/preview`).then(r => r.text()),
  capture: name => fetch(`/api/sessions/${name}/capture`).then(r => r.text()),

  files: rel => json('/api/files?path=' + q(rel)),
  mkdir: (rel, name) => send('/api/files/mkdir', 'POST', { path: rel, name }),
  rename: (rel, name) => send('/api/files/rename', 'POST', { path: rel, name }),
  remove: rel => send('/api/files', 'DELETE', { path: rel }),
  downloadUrl: rel => '/api/files/download?path=' + q(rel),
  uploadUrl: (name, dir) => '/api/files/upload?name=' + q(name) + (dir != null ? '&dir=' + q(dir) : ''),

  metaGet: () => json('/api/meta'),
  // The only call whose failure matters to the sync logic, so this one throws.
  metaPut: meta => fetch('/api/meta', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(meta),
  }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
};
