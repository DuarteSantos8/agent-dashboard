// Settings dialog: accent colour, terminal font, cursor, CRT effects. Everything applies
// live — the deck restyles its open terminals through the settings subscription.
import { createModal } from '../modal.js';
import * as settings from '../settings.js';

const modal = createModal({
  id: 'set-modal',
  boxClass: 'set-box',
  html: `
    <div class="set-head">
      <span>⚙ SETTINGS</span>
      <button class="win-btn" data-close title="Close">✕</button>
    </div>
    <div class="set-body">
      <div class="cm-sec">COLOUR SCHEME</div>
      <div class="set-themes" id="set-themes"></div>
      <label class="set-row">CUSTOM COLOUR
        <input type="color" id="set-accent"></label>
      <div class="cm-sec">TERMINAL</div>
      <label class="set-row">FONT
        <select id="set-font">${Object.entries(settings.FONTS)
          .map(([id, font]) => `<option value="${id}">${font.label}</option>`).join('')}</select></label>
      <label class="set-row">FONT SIZE <span class="dim" id="set-fs-val"></span>
        <input type="range" id="set-fs" min="10" max="22" step="1"></label>
      <label class="set-row">CURSOR
        <select id="set-cursor">
          <option value="block">Block</option>
          <option value="bar">Bar</option>
          <option value="underline">Underline</option>
        </select></label>
      <label class="set-row set-check"><input type="checkbox" id="set-blink"> Cursor blinks</label>
      <div class="cm-sec">EFFECTS</div>
      <label class="set-row set-check"><input type="checkbox" id="set-crt"> CRT scanlines</label>
      <label class="set-row set-check"><input type="checkbox" id="set-glow"> Text glow</label>
    </div>
    <div class="set-foot">
      <span class="dim">Applies to this device (browser).</span>
      <button class="btn" id="set-reset">[ RESET ]</button>
    </div>`,
});

function sync() {
  const { accent, font, fontSize, cursorStyle, cursorBlink, crt, glow } = settings.settings;

  const themes = modal.$('#set-themes');
  themes.innerHTML = settings.THEME_PRESETS.map(t =>
    `<button class="set-theme${accent.toLowerCase() === t.accent ? ' sel' : ''}"
       data-accent="${t.accent}" style="--accent:${t.accent}">${t.name}</button>`).join('');
  themes.querySelectorAll('.set-theme').forEach(btn =>
    btn.addEventListener('click', () => { settings.update({ accent: btn.dataset.accent }); sync(); }));

  modal.$('#set-accent').value = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : settings.DEFAULTS.accent;
  modal.$('#set-font').value = settings.FONTS[font] ? font : 'cascadia';
  modal.$('#set-fs').value = fontSize;
  modal.$('#set-fs-val').textContent = fontSize + 'px';
  modal.$('#set-cursor').value = cursorStyle;
  modal.$('#set-blink').checked = cursorBlink;
  modal.$('#set-crt').checked = crt;
  modal.$('#set-glow').checked = glow;
}

modal.$('#set-accent').addEventListener('input', e => { settings.update({ accent: e.target.value }); sync(); });
modal.$('#set-font').addEventListener('change', e => settings.update({ font: e.target.value }));
modal.$('#set-cursor').addEventListener('change', e => settings.update({ cursorStyle: e.target.value }));
modal.$('#set-fs').addEventListener('input', e => {
  settings.update({ fontSize: Number(e.target.value) || settings.DEFAULTS.fontSize });
  modal.$('#set-fs-val').textContent = settings.settings.fontSize + 'px';
});
for (const [id, key] of [['set-blink', 'cursorBlink'], ['set-crt', 'crt'], ['set-glow', 'glow']])
  modal.$('#' + id).addEventListener('change', e => settings.update({ [key]: e.target.checked }));

modal.$('#set-reset').addEventListener('click', () => { settings.reset(); sync(); });

export function openSettings() {
  sync();
  modal.open();
}
