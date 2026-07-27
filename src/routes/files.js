// File manager. Everything happens under UPLOAD_DIR — see uploads.js for the path guards.
const fs = require('fs');
const path = require('path');
const { Router } = require('express');
const { UPLOAD_DIR } = require('../config');
const { resolveSafe, resolveExisting, sanitizeName, receive } = require('../uploads');

const router = Router();
const bad = (res, e) => res.status(400).json({ error: e.message });

// Directory listing: folders first, then files, each sorted by name.
router.get('/', (req, res) => {
  try {
    const dir = resolveExisting(req.query.path);
    const entries = fs.readdirSync(dir, { withFileTypes: true }).map(d => {
      try {
        const st = fs.statSync(path.join(dir, d.name));
        return { name: d.name, dir: st.isDirectory(), size: st.size, mtime: st.mtimeMs };
      } catch { // broken symlink and friends — show the entry instead of failing the listing
        return { name: d.name, dir: false, size: 0, mtime: 0 };
      }
    }).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
    res.json({ path: path.relative(UPLOAD_DIR, dir), root: UPLOAD_DIR, entries });
  } catch (e) { bad(res, e); }
});

router.post('/mkdir', (req, res) => {
  try {
    const name = sanitizeName(req.body && req.body.name);
    if (!name) return res.status(400).json({ error: 'Name missing' });
    const parent = resolveExisting((req.body && req.body.path) || ''); // the new dir does not exist yet
    fs.mkdirSync(resolveSafe(path.join(path.relative(UPLOAD_DIR, parent), name)));
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.code === 'EEXIST' ? 'Already exists' : e.message });
  }
});

// Rename in place — the entry stays in its directory.
router.post('/rename', (req, res) => {
  try {
    const from = resolveExisting(req.body && req.body.path);
    if (from === UPLOAD_DIR) return res.status(400).json({ error: 'Cannot rename the root' });
    const name = sanitizeName(req.body && req.body.name);
    if (!name) return res.status(400).json({ error: 'Name missing' });
    const to = path.join(path.dirname(from), name);
    if (to !== from && fs.existsSync(to)) return res.status(400).json({ error: 'Already exists' });
    fs.renameSync(from, to);
    res.json({ ok: true, name });
  } catch (e) { bad(res, e); }
});

router.get('/download', (req, res) => {
  try {
    const target = resolveExisting(req.query.path);
    if (fs.statSync(target).isDirectory())
      return res.status(400).json({ error: 'Directories cannot be downloaded' });
    res.download(target);
  } catch (e) { bad(res, e); }
});

// Delete a file, or a directory with everything in it. The root itself is off limits.
router.delete('/', (req, res) => {
  try {
    const target = resolveExisting(req.body && req.body.path);
    if (target === UPLOAD_DIR) return res.status(400).json({ error: 'Cannot delete the root' });
    fs.rmSync(target, { recursive: true, force: true });
    res.json({ ok: true });
  } catch (e) { bad(res, e); }
});

// Raw-body upload. The response carries the path on the host, which the frontend types
// into the target session — that is how a screenshot reaches an agent.
router.post('/upload', (req, res) => {
  try { receive(req, res, req.query.dir, req.query.name); } catch (e) { bad(res, e); }
});

module.exports = router;
