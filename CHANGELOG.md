# Changelog

## v2.1.0 — 2026-07-25

Housekeeping release: the same app, laid out so that someone else can read it.

- 🧱 **Split into modules.** The 300-line `server.js` is now a thin entry point plus `src/`
  (config, allowlist, tmux, metadata, uploads, routes, WebSocket bridge), and the 1300-line
  `public/app.js` became `public/js/` — deck, terminal, taskbar, store, settings, dialogs.
  Still no bundler: the frontend is native ES modules, the backend plain CommonJS.
- 🌍 **English throughout.** Every comment, dialog, button and error message. The interface used
  to be German, which made the project needlessly awkward to contribute to.
- 🔀 **The upload endpoint moved** from `POST /api/upload` to `POST /api/files/upload`, next to
  the rest of the file API. The bundled frontend is the only client, but scripts that call it
  directly need the new path.
- 🏷️ Window titles read `C:\DECK\<agent>` instead of the author's own host name.

## v2.0.0 — 2026-07-24

First public release under the name **AgentDeck**. The project started life as *agent-console*
and is genuinely at its second generation, so the version number continues rather than resets.
This is the build that has been running the author's homelab daily, cleaned up and documented
for self-hosting.

- 🖥️ **Persistent sessions.** Every terminal is a tmux session on a dedicated socket. Closing
  the tab detaches, it never kills. Restarting the service replaces only the Node process
  (`KillMode=process`) and reattaches to the running agents.
- 🪟 **A real window manager.** Drag, resize, maximise and cascade terminals; position and size
  are remembered per agent. Sessions can be grouped into folders in the taskbar, and a hover
  preview shows the last lines of output without switching windows.
- 🤖 **Claude agents in one click.** *NEW CLAUDE AGENT* opens a shell and starts the Claude Code
  CLI inside it — when Claude exits, the shell is still yours.
- ⧉ **Terminal-native copy & paste.** Dragging the mouse selects and copies on release;
  `Ctrl+V`, right-click and middle-click paste; `Ctrl+Shift+C` and (on macOS) `Cmd+C` copy.
  `Ctrl+C` is never hijacked — it stays SIGINT even with a selection on screen.
  This takes some doing, because tmux runs with `mouse on`: xterm.js hands every mouse event
  to tmux, and what tmux selects lands in the tmux buffer, not your clipboard. AgentDeck holds
  the `mousedown` back and decides — a drag is replayed as a forced selection, a plain click is
  replayed untouched so tmux still gets its mouse report.
- 📱 **Phones get their own paths.** No shift key, no right-click, and a terminal canvas that
  refuses clipboard content — so touch devices get a copy dialog (scrollback via `capture-pane`)
  and a paste dialog with camera/gallery upload, reachable from the title bar or a long press.
- 📂 **File manager.** Browse, upload, download, rename, create and delete under one root.
  Drag a file onto a terminal and the uploaded path is typed into that session.
- 🖼️ **Clipboard images.** Paste a screenshot and it is uploaded, with the path typed into the
  session — ready for an agent to read.
- 🎨 **One accent colour.** The entire palette is derived from it via `color-mix`; CRT scanlines
  and text glow can be switched off. Settings are per device.
- 🔗 **Shared metadata.** Agent names, colours and folders live on the server in `meta.json`
  (written atomically), so phone and desktop show the same deck.
- 🔒 **Network is the boundary.** No login; an IP allowlist (`ALLOW_PREFIXES`) is the only gate,
  documented loudly in the README. LAN or VPN only — never the open internet.
