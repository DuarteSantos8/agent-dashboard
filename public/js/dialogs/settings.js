// Appearance dialog: accent colour, terminal font, cursor, effects. Everything applies
// live — the deck restyles its open terminals through the settings subscription.
import { createModal } from '../modal.js';
import { icon } from '../icons.js';
import * as settings from '../settings.js';

const modal = createModal({
  id: 'set-modal',
  boxClass: 'panel',
  html: `
    <div class="panel-head">
      <h2 class="panel-title">Appearance</h2>
      <button class="icon-btn" data-close aria-label="Close">${icon('close', 16)}</button>
    </div>
    <div class="panel-body">
      <section class="grp">
        <h3 class="grp-title">Accent</h3>
        <div class="swatch-row" id="set-themes"></div>
        <label class="row"><span class="row-label">Custom colour</span>
          <input type="color" id="set-accent"></label>
      </section>

      <section class="grp">
        <h3 class="grp-title">Terminal</h3>
        <label class="row"><span class="row-label">Font</span>
          <select id="set-font">${Object.entries(settings.FONTS)
            .map(([id, font]) => `<option value="${id}">${font.label}</option>`).join('')}</select></label>
        <label class="row"><span class="row-label">Size</span>
          <span class="range-wrap"><input type="range" id="set-fs" min="10" max="22" step="1">
          <span class="row-value" id="set-fs-val"></span></span></label>
        <label class="row"><span class="row-label">Cursor</span>
          <select id="set-cursor">
            <option value="bar">Bar</option>
            <option value="block">Block</option>
            <option value="underline">Underline</option>
          </select></label>
        <label class="row"><span class="row-label">Cursor blinks</span>
          <input type="checkbox" class="switch" id="set-blink"></label>
      </section>

      <section class="grp">
        <h3 class="grp-title">Effects</h3>
        <label class="row"><span class="row-label">Retro CRT scanlines
          <span class="row-sub">The old AgentDeck look, if you miss it</span></span>
          <input type="checkbox" class="switch" id="set-crt"></label>
        <label class="row"><span class="row-label">Terminal glow</span>
          <input type="checkbox" class="switch" id="set-glow"></label>
        <label class="row"><span class="row-label">Reduce motion
          <span class="row-sub">No window animations</span></span>
          <input type="checkbox" class="switch" id="set-motion"></label>
      </section>
    </div>
    <div class="panel-foot">
      <span class="foot-hint">Stored on this device.</span>
      <button class="btn" id="set-reset">Reset</button>
    </div>`,
});

function sync() {
  const { accent, font, fontSize, cursorStyle, cursorBlink, crt, glow, reduceMotion } = settings.settings;

  const themes = modal.$('#set-themes');
  themes.innerHTML = settings.THEME_PRESETS.map(t =>
    `<button class="swatch${accent.toLowerCase() === t.accent ? ' sel' : ''}" data-accent="${t.accent}"
       style="--sw:${t.accent}" title="${t.name}" aria-label="${t.name}"></button>`).join('');
  themes.querySelectorAll('.swatch').forEach(btn =>
    btn.addEventListener('click', () => { settings.update({ accent: btn.dataset.accent }); sync(); }));

  modal.$('#set-accent').value = /^#[0-9a-fA-F]{6}$/.test(accent) ? accent : settings.DEFAULTS.accent;
  modal.$('#set-font').value = settings.FONTS[font] ? font : 'cascadia';
  modal.$('#set-fs').value = fontSize;
  modal.$('#set-fs-val').textContent = fontSize + 'px';
  modal.$('#set-cursor').value = cursorStyle;
  modal.$('#set-blink').checked = cursorBlink;
  modal.$('#set-crt').checked = crt;
  modal.$('#set-glow').checked = glow;
  modal.$('#set-motion').checked = reduceMotion;
}

modal.$('#set-accent').addEventListener('input', e => { settings.update({ accent: e.target.value }); sync(); });
modal.$('#set-font').addEventListener('change', e => settings.update({ font: e.target.value }));
modal.$('#set-cursor').addEventListener('change', e => settings.update({ cursorStyle: e.target.value }));
modal.$('#set-fs').addEventListener('input', e => {
  settings.update({ fontSize: Number(e.target.value) || settings.DEFAULTS.fontSize });
  modal.$('#set-fs-val').textContent = settings.settings.fontSize + 'px';
});
for (const [id, key] of [['set-blink', 'cursorBlink'], ['set-crt', 'crt'], ['set-glow', 'glow'], ['set-motion', 'reduceMotion']])
  modal.$('#' + id).addEventListener('change', e => settings.update({ [key]: e.target.checked }));

modal.$('#set-reset').addEventListener('click', () => { settings.reset(); sync(); });

export function openSettings() {
  sync();
  modal.open();
}
