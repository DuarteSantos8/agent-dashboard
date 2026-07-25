// One terminal view: xterm.js on one side, a WebSocket into "tmux attach" on the other,
// plus the input handling that makes it feel like a terminal rather than a web widget.
// xterm.js and the fit addon come from /vendor as globals (no bundler in this project).
import { settings, fontStack, terminalTheme } from './settings.js';
import { copySelection, smartPaste } from './clipboard.js';
import { IS_MAC } from './dom.js';

const OPEN = 1; // WebSocket.OPEN

export function createTerminalView(name, mount, hooks = {}) {
  const term = new Terminal({
    fontFamily: fontStack(),
    fontSize: settings.fontSize,
    theme: terminalTheme(),
    cursorStyle: settings.cursorStyle,
    cursorBlink: settings.cursorBlink,
    scrollback: 0, // tmux owns the scrollback (mouse wheel scrolls in copy-mode)
    // On macOS xterm only lets alt+click through to its own selection when this is on
    // (default false) — without it the drag interception below does nothing there.
    macOptionClickForcesSelection: true,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  term.open(mount);
  fit.fit();

  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?session=${name}&cols=${term.cols}&rows=${term.rows}`);

  // tmux repaints the whole screen after attach and after a resize. That is not new output,
  // so activity reporting stays quiet for a moment.
  let quietUntil = Date.now() + 1500;

  const send = msg => { if (ws.readyState === OPEN) ws.send(JSON.stringify(msg)); };
  const sendInput = data => send({ t: 'i', d: data });

  const sendResize = () => {
    quietUntil = Date.now() + 600;
    send({ t: 'r', c: term.cols, r: term.rows });
  };

  ws.onmessage = e => {
    term.write(e.data);
    if (Date.now() > quietUntil && hooks.onActivity) hooks.onActivity();
  };
  ws.onclose = ev => hooks.onClosed && hooks.onClosed(ev);
  term.onData(d => sendInput(d));

  const view = {
    name, term, fit: () => fit.fit(), sendResize, sendInput,
    paste: text => term.paste(text),
    focus: () => term.focus(),
    hasSelection: () => term.hasSelection(),
    getSelection: () => term.getSelection(),
    isConnected: () => ws.readyState === OPEN,
    restyle() {
      Object.assign(term.options, {
        fontSize: settings.fontSize,
        fontFamily: fontStack(),
        cursorStyle: settings.cursorStyle,
        cursorBlink: settings.cursorBlink,
        theme: terminalTheme(),
      });
      fit.fit(); // cell metrics change with the font
      sendResize();
    },
    dispose() {
      try { ws.close(); } catch { /* already closing */ }
      term.dispose();
    },
  };

  const paste = () => smartPaste(view, { onNeedDialog: hooks.onPasteDialog });

  // ---------- Keyboard ----------
  // Ctrl+C is NEVER intercepted: it stays SIGINT. Cmd+C on macOS is free and copies, the
  // way it does everywhere else on that platform.
  term.attachCustomKeyEventHandler(ev => {
    if (ev.type !== 'keydown') return true;
    const key = ev.key.toLowerCase();

    if (ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      // Cmd+C only with a selection — without one the key should pass through untouched.
      // Cmd+V stays native: xterm listens for the paste event and respects bracketed paste.
      if (key === 'c' && term.hasSelection()) { ev.preventDefault(); copySelection(view); return false; }
      return true;
    }

    if (ev.ctrlKey && ev.shiftKey) {
      const digit = /^Digit([1-9])$/.exec(ev.code); // Ctrl+Shift+1…9: switch session
      if (digit && hooks.onSelectIndex) { ev.preventDefault(); hooks.onSelectIndex(Number(digit[1]) - 1); return false; }
      if (key === 'c') { ev.preventDefault(); copySelection(view); return false; }
      if (key === 'v') return true; // native browser paste — works over plain http too
    }

    // Ctrl+V: paste as expected. Left alone it would only insert ^V (quoted-insert).
    if (ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey && key === 'v') {
      ev.preventDefault();
      paste();
      return false;
    }
    return true;
  });

  // ---------- Right and middle click paste, like a real terminal (no context menu) ----------
  mount.addEventListener('contextmenu', e => {
    e.preventDefault();
    if (hooks.onFocusRequest) hooks.onFocusRequest();
    paste();
  });
  mount.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); }); // no auto-scroll
  mount.addEventListener('auxclick', e => {
    if (e.button !== 1) return;
    e.preventDefault();
    if (hooks.onFocusRequest) hooks.onFocusRequest();
    paste();
  });

  attachMouseSelection(view, mount, hooks);
  attachTouchGestures(view, mount, hooks);

  return view;
}

// ---------- Selecting with the mouse ----------
// tmux runs with "mouse on", so xterm forwards mouse events to tmux instead of selecting
// itself — and a tmux selection only ever reaches the tmux buffer, never the clipboard.
// So we tell the two apart here: a DRAG (movement with the left button down) is replayed to
// xterm as a shift-drag, because only that forces its own selection (shouldForceSelection).
// A plain CLICK without movement goes to tmux untouched, keeping pane selection and clicks
// inside TUIs intact.
function attachMouseSelection(view, mount, hooks) {
  const { term } = view;
  const forceMod = IS_MAC ? { altKey: true } : { shiftKey: true };

  const replay = (src, type, extra = {}) => {
    const ev = new MouseEvent(type, {
      bubbles: true, cancelable: true, view: window,
      clientX: src.clientX, clientY: src.clientY, screenX: src.screenX, screenY: src.screenY,
      button: 0, buttons: type === 'mouseup' ? 0 : 1, detail: src.detail, ...extra,
    });
    ev.replayed = true; // so our own handler lets it through
    src.target.dispatchEvent(ev);
  };

  let pendingDown = null;
  let dragging = false;

  const onMove = e => {
    if (!pendingDown || dragging) return;
    if (Math.abs(e.clientX - pendingDown.clientX) < 4 && Math.abs(e.clientY - pendingDown.clientY) < 4) return;
    dragging = true;
    replay(pendingDown, 'mousedown', forceMod); // from here on xterm selects by itself,
    term.focus();                               // listening to the real events on document
  };

  // Copy one tick later: while dragging, this handler (capture on window) still runs BEFORE
  // xterm's document handler, which is what finishes the selection.
  const copyAfterUp = () => setTimeout(() => { if (term.hasSelection()) copySelection(view); }, 0);

  const onUp = () => {
    removeEventListener('mousemove', onMove, true);
    removeEventListener('mouseup', onUp, true);
    const down = pendingDown;
    pendingDown = null;
    if (!down) { copyAfterUp(); return; }        // shift-drag: xterm selected on its own
    if (dragging) { dragging = false; copyAfterUp(); return; }
    replay(down, 'mousedown');                   // click without movement → straight to tmux
    replay(down, 'mouseup');
    term.focus();
  };

  mount.addEventListener('mousedown', e => {
    if (e.replayed || e.button !== 0) return;
    dragging = false;
    if (e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) { // xterm selects itself — just watch
      pendingDown = null;
      addEventListener('mouseup', onUp, true);
      return;
    }
    e.preventDefault();
    e.stopPropagation();                         // hold back until we know: click or drag?
    if (hooks.onFocusRequest) hooks.onFocusRequest();
    pendingDown = e;
    addEventListener('mousemove', onMove, true);
    addEventListener('mouseup', onUp, true);
  }, true);
}

// ---------- Touch: swipe to scroll, long press to paste ----------
// xterm has no scrollback of its own here (tmux uses the alternate screen), so swipes are
// translated into SGR wheel events, which tmux reads like a real terminal would.
function attachTouchGestures(view, mount, hooks) {
  const LONG_PRESS_MS = 550;
  const MOVE_TOLERANCE = 10;

  let startY = null;
  let accumulated = 0;
  let timer = null;
  let pressX = 0;
  let pressY = 0;

  const wheel = up => view.sendInput(`\x1b[<${up ? 64 : 65};1;1M`);
  const cancelLongPress = () => { clearTimeout(timer); timer = null; };

  mount.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { cancelLongPress(); return; }
    const touch = e.touches[0];
    startY = touch.clientY;
    accumulated = 0;
    pressX = touch.clientX;
    pressY = touch.clientY;
    cancelLongPress();
    // A long press without swiping opens the paste dialog — the touch equivalent of a
    // right click.
    timer = setTimeout(() => { timer = null; if (hooks.onPasteDialog) hooks.onPasteDialog(); }, LONG_PRESS_MS);
  }, { passive: true });

  mount.addEventListener('touchmove', e => {
    if (startY === null || e.touches.length !== 1) return;
    const touch = e.touches[0];
    if (timer && (Math.abs(touch.clientX - pressX) > MOVE_TOLERANCE || Math.abs(touch.clientY - pressY) > MOVE_TOLERANCE))
      cancelLongPress();                                     // swiped, not pressed → no dialog

    const cell = (mount.clientHeight / view.term.rows) || 18;
    accumulated += touch.clientY - startY;                   // finger down is positive
    startY = touch.clientY;
    while (Math.abs(accumulated) >= cell) {                   // one wheel tick per cell height
      const up = accumulated > 0;
      accumulated += up ? -cell : cell;                       // swiping down means going back
      wheel(up);
    }
  }, { passive: true });

  const end = () => { startY = null; cancelLongPress(); };
  mount.addEventListener('touchend', end, { passive: true });
  mount.addEventListener('touchcancel', end, { passive: true });
}
