const { Router } = require('express');
const meta = require('../meta-store');

const router = Router();

router.get('/', (_req, res) => res.json(meta.all()));

router.put('/', (req, res) => {
  try {
    meta.replace(req.body);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

module.exports = router;
