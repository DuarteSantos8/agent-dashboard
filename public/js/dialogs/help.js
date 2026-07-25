import { createModal } from '../modal.js';

const rows = pairs => pairs.map(([keys, what]) => `<span>${keys}</span><span>${what}</span>`).join('');

const modal = createModal({
  id: 'help-modal',
  boxClass: 'set-box help-box',
  html: `
    <div class="set-head">
      <span>? HELP — HOW TO DRIVE THIS</span>
      <button class="win-btn" data-close title="Close">✕</button>
    </div>
    <div class="set-body">
      <div class="cm-sec">WINDOWS</div>
      <div class="help-grid">
        ${rows([
          ['Drag the title', 'Move the window (corner: resize)'],
          ['Double-click / ▢', 'Maximise ↔ restore'],
          ['✕', 'Close the window — the session keeps running'],
          ['KILL', 'End the session for real'],
        ])}
        <span class="dim" style="grid-column:1/-1">Position and size are remembered per agent.</span>
      </div>
      <div class="cm-sec">COPY &amp; PASTE — like a real terminal</div>
      <div class="help-grid">
        ${rows([
          ['Drag with the mouse', 'Select text → copied straight away'],
          ['Click (no drag)', 'Goes to tmux — pane selection, clicks in TUIs'],
          ['Ctrl+Shift+C', 'Copy the selection (macOS: Cmd+C too)'],
          ['Ctrl+C', 'Stays SIGINT — aborts the command, never copies'],
          ['Ctrl+V / right click', 'Paste (text or image)'],
          ['Middle click', 'Paste'],
          ['Ctrl+Shift+V', 'Paste natively — works over plain http too'],
          ['Phone: ⧉ / ⇪', 'Copy dialog (scrollback) / paste dialog'],
          ['Phone: long press', 'Paste dialog (text, image, file)'],
        ])}
        <span class="dim" style="grid-column:1/-1">An image in the clipboard is uploaded and its path typed into the session.</span>
      </div>
      <div class="cm-sec">KEYBOARD</div>
      <div class="help-grid">
        ${rows([
          ['Ctrl+Shift+1…9', 'Open / focus session 1…9'],
          ['Esc', 'Close a menu or dialog'],
        ])}
      </div>
      <div class="cm-sec">TASKBAR &amp; FILES</div>
      <div class="help-grid">
        ${rows([
          ['⋯ on a chip', 'Rename the agent, pick a colour, put it in a folder'],
          ['Hover a chip', 'Live preview of the last terminal lines'],
          ['● on a chip', 'New output in a window that is not focused'],
          ['Drag &amp; drop', 'File onto a window = upload + path typed in'],
        ])}
      </div>
    </div>`,
});

export const openHelp = () => modal.open();
