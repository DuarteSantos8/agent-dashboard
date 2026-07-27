import { createModal } from '../modal.js';
import { icon } from '../icons.js';
import { IS_MAC } from '../dom.js';

// The palette hint is computed here rather than imported: palette.js opens this dialog,
// and a module cycle for one string is not worth it.
const PAL = IS_MAC ? '⌘ + K' : 'Ctrl + ⇧ + K';

const keys = str => str.split(' + ').map(k => `<kbd>${k}</kbd>`).join('<span class="kbd-plus">+</span>');

const rows = pairs => pairs.map(([left, what, isKey = true]) =>
  `<div class="help-row"><span class="help-key">${isKey ? keys(left) : left}</span><span class="help-what">${what}</span></div>`).join('');

const modal = createModal({
  id: 'help-modal',
  boxClass: 'panel panel-wide',
  html: `
    <div class="panel-head">
      <h2 class="panel-title">Help</h2>
      <button class="icon-btn" data-close aria-label="Close">${icon('close', 16)}</button>
    </div>
    <div class="panel-body">
      <section class="grp">
        <h3 class="grp-title">Getting around</h3>
        ${rows([
          [PAL, 'Command palette — every session and every action'],
          ['Ctrl + ⇧ + 1…9', 'Open or focus session 1…9'],
          ['Esc', 'Close the palette, a menu or a dialog'],
        ])}
      </section>

      <section class="grp">
        <h3 class="grp-title">Windows</h3>
        ${rows([
          ['Drag the title bar', 'Move the window', false],
          ['Drag to an edge', 'Snap to the left half, right half or full screen', false],
          ['Double-click the title', 'Maximise ↔ restore', false],
          ['Bottom-right corner', 'Resize', false],
        ])}
        <p class="grp-note">Closing a window detaches only — the session keeps running on the host.
          Position and size are remembered per agent.</p>
      </section>

      <section class="grp">
        <h3 class="grp-title">Copy &amp; paste — like a real terminal</h3>
        ${rows([
          ['Drag with the mouse', 'Select text → copied straight away', false],
          ['Click (no drag)', 'Goes to tmux — pane selection, clicks in TUIs', false],
          ['Ctrl + ⇧ + C', 'Copy the selection (macOS: ⌘ C too)'],
          ['Ctrl + C', 'Stays SIGINT — aborts the command, never copies'],
          ['Ctrl + V', 'Paste text or an image'],
          ['Right click / middle click', 'Paste', false],
          ['Ctrl + ⇧ + V', 'Paste natively — works over plain http too'],
        ])}
        <p class="grp-note">An image in the clipboard is uploaded and its path typed into the session.</p>
      </section>

      <section class="grp">
        <h3 class="grp-title">Touch</h3>
        ${rows([
          ['Tap the terminal', 'Focus it and bring up the keyboard', false],
          ['Long press the terminal', 'Paste dialog — text, image or file', false],
          ['Swipe up / down', 'Scroll the tmux history', false],
          ['Title bar buttons', 'Copy the screen, paste, kill, close', false],
          ['Key bar', 'Esc, Tab, ⇧Tab, Ctrl and arrows — the keys a phone has not got', false],
        ])}
        <p class="grp-note">Tap <b>ctrl</b> once and it stays lit until the next key uses it.
          <b>⇧⇥</b> is what cycles the permission mode in Claude Code.</p>
      </section>

      <section class="grp">
        <h3 class="grp-title">Dock &amp; files</h3>
        ${rows([
          ['Chip menu', 'Rename the agent, pick a colour, group it, kill it', false],
          ['Hover a chip', 'Live preview of the last terminal lines', false],
          ['Dot on a chip', 'New output in a window that is not focused', false],
          ['Drag &amp; drop a file', 'Onto a window: uploaded, path typed in', false],
        ])}
      </section>
    </div>`,
});

export const openHelp = () => modal.open();
