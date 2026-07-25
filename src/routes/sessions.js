const { Router } = require('express');
const { SESSION_RE } = require('../config');
const tmux = require('../tmux');
const meta = require('../meta-store');

const router = Router();

// Session names come from the client (URL) — never let anything but agent-N through.
const validName = (req, res, next) =>
  SESSION_RE.test(req.params.name) ? next() : res.status(400).json({ error: 'bad name' });

const fail = (res, e) => res.status(500).json({ error: e.message });

router.get('/', async (_req, res) => {
  try { res.json(await tmux.listSessions()); } catch (e) { fail(res, e); }
});

router.post('/', async (req, res) => {
  try {
    const name = await tmux.createSession({ claude: req.body && req.body.mode === 'claude' });
    meta.forget(name); // a fresh agent inherits no colour or alias from a dead one
    res.json({ name });
  } catch (e) { fail(res, e); }
});

router.delete('/:name', validName, async (req, res) => {
  try {
    await tmux.killSession(req.params.name);
    meta.forget(req.params.name);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
});

router.get('/:name/preview', validName, async (req, res) => {
  try { res.type('text/plain').send(await tmux.preview(req.params.name)); } catch (e) { fail(res, e); }
});

router.get('/:name/capture', validName, async (req, res) => {
  try { res.type('text/plain').send(await tmux.capture(req.params.name)); } catch (e) { fail(res, e); }
});

module.exports = router;
