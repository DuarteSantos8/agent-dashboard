// Path safety for the file manager: a client-supplied relative path is resolved inside
// UPLOAD_DIR and must not escape it (no "..", no absolute paths, no symlink shortcuts).
const fs = require('fs');
const path = require('path');
const { UPLOAD_DIR, MAX_UPLOAD } = require('./config');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function resolveSafe(rel = '') {
  const full = path.resolve(UPLOAD_DIR, '.' + path.sep + String(rel));
  if (full !== UPLOAD_DIR && !full.startsWith(UPLOAD_DIR + path.sep))
    throw new Error('Path outside ' + UPLOAD_DIR);
  return full;
}

// Same check after following symlinks — a link inside the upload dir must not point out.
function realpathInside(target) {
  const real = fs.realpathSync(target);
  const root = fs.realpathSync(UPLOAD_DIR);
  if (real !== root && !real.startsWith(root + path.sep))
    throw new Error('Path outside ' + UPLOAD_DIR);
  return real;
}

// The guard for anything that touches something already on disk (list, download, rename,
// delete). resolveSafe() alone is lexical: it rejects "../etc" but happily follows a symlink
// that was planted inside the upload directory and points somewhere else entirely.
function resolveExisting(rel = '') {
  const full = resolveSafe(rel);
  realpathInside(full);
  return full;
}

// Keep letters and digits from any script (accents, umlauts, Greek, CJK …) and replace the
// rest, so a name stays recognisable instead of turning into a row of underscores.
// Leading dots go too: no writing .bashrc-alikes through the file manager.
const sanitizeName = n => path.basename(String(n || ''))
  .replace(/[^\p{L}\p{N}._\-() ]/gu, '_')
  .replace(/^\.+/, '')
  .slice(0, 120);

// Free file name in dir: "shot.png", then "shot-1.png", "shot-2.png", …
function freeName(dir, base) {
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  let target = path.join(dir, base);
  for (let i = 1; fs.existsSync(target); i++) target = path.join(dir, `${stem}-${i}${ext}`);
  return target;
}

// Stream a raw request body to disk. The express.json limit does not apply to
// octet-stream, so the size cap is enforced here — twice, because Content-Length lies.
function receive(req, res, dirRel, nameHint) {
  const tooLarge = () => ({ error: `File too large (limit ${MAX_UPLOAD} bytes)` });
  const dir = resolveExisting(dirRel);
  if (Number(req.headers['content-length']) > MAX_UPLOAD) return res.status(413).json(tooLarge());

  const target = freeName(dir, sanitizeName(nameHint) || 'upload.bin');
  // 'wx' fails rather than truncating if freeName lost a race with a parallel upload — in
  // that case the file on disk belongs to the other request and must not be cleaned up here.
  const out = fs.createWriteStream(target, { flags: 'wx' });
  let owned = true;
  const discard = () => { out.destroy(); if (owned) fs.unlink(target, () => {}); };

  let received = 0;
  req.on('data', chunk => {
    received += chunk.length;
    if (received <= MAX_UPLOAD || req.destroyed) return;
    discard();
    if (!res.headersSent) res.status(413).json(tooLarge());
    req.destroy();
  });
  req.on('aborted', discard);
  req.pipe(out);

  out.on('finish', () => { if (!res.headersSent) res.json({ path: target, size: out.bytesWritten }); });
  out.on('error', e => {
    if (e.code === 'EEXIST') owned = false; // the file is another request's, leave it alone
    if (!res.headersSent) res.status(500).json({ error: e.message });
    discard();
  });
}

module.exports = { resolveSafe, resolveExisting, realpathInside, sanitizeName, receive };
