# Contributing

Thanks for taking a look. AgentDeck is a small, deliberately dependency-light project — five
runtime dependencies, no bundler, no framework, no build step. The easiest contributions to
merge are the ones that keep it that way.

## Getting a dev instance running

Never develop against the instance you actually use — you will restart it a lot. Start an
isolated one instead: its own port, its own tmux socket, its own directories.

```bash
PORT=7799 \
TMUX_SOCKET=devdeck \
UPLOAD_DIR=/tmp/agentdeck-dev/uploads \
DATA_DIR=/tmp/agentdeck-dev/data \
ALLOW_PREFIXES=127. \
node server.js
```

Then create a session to play with. Note the naming: the server only lists sessions matching
`agent-<number>`, so a session called `test` will not show up.

```bash
tmux -L devdeck new-session -d -s agent-1
```

## Where things live

The backend is CommonJS under `src/`, with `server.js` as a thin entry point; the frontend is
plain ES modules under `public/js/`, loaded directly by the browser. There is no build step, so
a page reload is the entire edit cycle. The README has the full file map.

Roughly: `src/tmux.js` is the only place that shells out to tmux, `src/attach.js` is the
WebSocket-to-PTY bridge, `public/js/terminal.js` owns everything that happens inside a terminal,
and `public/js/deck.js` owns the windows around them.

## Things worth knowing before you change the terminal code

- **tmux owns the mouse.** Sessions run with `mouse on`, so xterm.js forwards mouse events to
  tmux instead of selecting. Only `shouldForceSelection()` gets through — `shiftKey`, or on
  macOS `altKey` together with the `macOptionClickForcesSelection` option. The click/drag
  interception in `attachMouseSelection()` (`public/js/terminal.js`) exists for exactly this
  reason; if you touch it, verify both that dragging selects **and** that a plain click still
  reaches tmux.
- **`Ctrl+C` must stay SIGINT.** Do not make it copy-when-a-selection-exists. A swallowed
  interrupt on a runaway agent is much worse than one extra keystroke.
- **Touch is a different world.** No shift, no right-click, no middle-click, and a bare terminal
  canvas will not take clipboard content on a phone. That is why the copy/paste dialogs exist.
  Test with a real phone or a touch-emulating browser profile.
- **Do not break detach.** Anything that makes a closing browser tab kill a session is a bug,
  not a feature.

## Style

- Comments explain *why*, not *what* — especially where the code works around a browser or tmux
  quirk. Those comments are the reason the next person does not reintroduce the bug.
- Keep the CSS driven by the `--accent` variable; hard-coded colours break theming.
- No new runtime dependencies unless there is a real reason.

## Pull requests

Say what you changed and how you verified it. If it touches input handling, mention which
browsers and which devices you tried — that is where the bodies are buried.
