#!/usr/bin/env node
// AgentDeck — persistent browser terminals for shells and Claude Code agents.
// Each session is a tmux session on its own socket, so it outlives the browser tab,
// the network and a restart of this process. See src/ for the parts.
//
// Access control is an IP allowlist and nothing else: whoever can reach this port gets a
// shell on the host. LAN or VPN only — never expose it to the internet.
const http = require('http');
const { PORT, TMUX_SOCKET } = require('./src/config');
const { createApp } = require('./src/app');
const { attachWebSocket } = require('./src/attach');

const server = http.createServer(createApp());
attachWebSocket(server);

server.listen(PORT, '0.0.0.0', () =>
  console.log(`AgentDeck on :${PORT} (tmux socket: ${TMUX_SOCKET})`));
