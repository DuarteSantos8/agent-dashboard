const path = require('path');
const express = require('express');
const { ROOT } = require('./config');
const { guard } = require('./allowlist');

function createApp() {
  const app = express();

  app.use(guard); // IP allowlist before anything else
  app.use(express.json({ limit: '256kb' }));
  app.use(express.static(path.join(ROOT, 'public')));

  // xterm.js straight from node_modules — that is the whole "no build step" story.
  app.use('/vendor/xterm', express.static(path.join(ROOT, 'node_modules/@xterm/xterm')));
  app.use('/vendor/addon-fit', express.static(path.join(ROOT, 'node_modules/@xterm/addon-fit')));

  app.use('/api/sessions', require('./routes/sessions'));
  app.use('/api/meta', require('./routes/meta'));
  app.use('/api/files', require('./routes/files'));

  // Answer broken requests (malformed JSON body, …) with terse JSON instead of an HTML stack.
  app.use((err, _req, res, _next) => res.status(err.status || 400).json({ error: err.message || 'Bad request' }));

  return app;
}

module.exports = { createApp };
