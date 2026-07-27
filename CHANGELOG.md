# Changelog

## v2.2.0 — 2026-07-27

A new interface, a phone that can actually be typed on, and a handful of real bugs gone.

### The deck

- 🎛️ **Redesigned interface.** The green CRT look has been replaced by a quiet, near-black
  surface stack driven by a single accent colour. The scanlines and the glow are still there
  under *Appearance → Effects* if you liked them — they are just no longer the default.
- ⌘ **Command palette.** `Ctrl+Shift+K` (`⌘K` on macOS) fuzzy-searches every session and
  every action — open, rename, snap, tile, kill, accent, files, help. It is why the toolbar
  could stay small.
- 🪟 **The deck comes back.** Which windows were open is remembered along with their size and
  position, so a reload — or tomorrow morning — puts the layout back the way you left it.
- 🧭 **In-app dialogs.** `prompt()` and `confirm()` are gone; renaming, confirming and picking
  a colour now happen in the deck's own sheets, which matters most on a phone, where the
  browser dialogs were the ugliest thing on screen.
- ↩️ **Automatic reconnect.** Waking a laptop, switching back to the tab or regaining Wi-Fi
  reattaches the dead sockets by itself instead of leaving a row of overlays to click through.

### Phones

- ⌨️ **A key bar.** Esc, Tab, Shift+Tab, Ctrl, the four arrows, `^C` and `^D` — the keys a
  software keyboard has not got, and without which Claude Code cannot really be driven. Ctrl
  is sticky: tap it, then the key it applies to.
- 📐 **The layout stays put.** Safe-area insets for the notch and the home indicator, dynamic
  viewport height, and a dock and key bar that lift above the software keyboard instead of
  hiding underneath it.
- 👆 **Tapping the terminal focuses it** and brings the keyboard up; the browser's own pan,
  zoom and long-press callout no longer fight the swipe-to-scroll and long-press-to-paste
  gestures. Every control is at least a 34 px target.

### Fixes

- 🐛 **A session started on the desktop no longer opens blank on a phone.** The size was
  agreed with tmux before the socket was up, so the resize was dropped; tmux then painted for
  a taller screen than xterm had, and its trailing clear-and-newline run scrolled the contents
  away — irrecoverably, because tmux owns the scrollback.
- 🐛 **Splitting a pane inside tmux no longer doubles the session** in the dock, the palette
  and the counter.
- 🐛 **The right-most terminal column is no longer clipped.** The column count is recomputed
  once the real font has resolved, instead of being fixed to the fallback's cell width.
- 🐛 **Closing a window hands focus to the one underneath**, so the keyboard has somewhere to
  go — on a phone the deck simply looked frozen before.
- 🐛 **A destructive confirmation no longer opens on the destructive button**, so Enter cannot
  kill an agent by reflex.
- 🐛 **The paste dialog focuses its text box** instead of the ✕ behind it.
- 🐛 **Copying over plain http keeps the keyboard in the terminal** — the `execCommand`
  fallback now hands focus back.
- 🐛 The chip menu no longer floats loose when the dock re-renders under it, the palette no
  longer prints the same group heading twice, and `Enter` on a chip's menu button no longer
  opens the window as well.

### Server

- 🔌 **WebSocket heartbeat.** An idle agent sends nothing for minutes, which reverse proxies
  and mobile networks read as a dead connection; a ping every 25 s keeps it up, and a client
  that stops answering is dropped rather than leaking a PTY.
- 🔒 **Symlink escapes out of `UPLOAD_DIR` are blocked** on listing, rename, delete and
  upload, not only on download. `SECURITY.md` promised this; now the code does it.
- 🔒 A name collision during a parallel upload no longer deletes the other request's file.
- 🌍 Uploaded file names keep letters from any script (accents, umlauts, CJK) instead of
  turning into underscores; leading dots are still stripped.
- 🧵 Two browsers pressing *New agent* at the same instant no longer race for the same number.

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
