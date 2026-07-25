// Look and feel: one accent colour drives the entire palette (CSS derives the rest with
// color-mix; xterm.js needs finished values, hence the colour maths below). Per device,
// so it stays in localStorage instead of the shared server metadata.
import { loadJSON, saveJSON } from './dom.js';

const SET_KEY = 'ac_settings';

export const DEFAULTS = {
  accent: '#39ff6e', font: 'cascadia', fontSize: 14,
  cursorStyle: 'block', cursorBlink: true,
  crt: true, glow: true,
};

export const THEME_PRESETS = [
  { name: 'GREEN', accent: '#39ff6e' },
  { name: 'AMBER', accent: '#ffb347' },
  { name: 'ICE', accent: '#4db5ff' },
  { name: 'PLASMA', accent: '#b388ff' },
  { name: 'ALERT', accent: '#ff5555' },
  { name: 'PAPER', accent: '#e0e0e0' },
];

export const FONTS = {
  cascadia: { label: 'Cascadia Mono', stack: '"Cascadia Mono", "Cascadia Code", Consolas, Menlo, "DejaVu Sans Mono", monospace' },
  consolas: { label: 'Consolas', stack: 'Consolas, "Liberation Mono", Menlo, monospace' },
  menlo: { label: 'Menlo / SF Mono', stack: 'Menlo, "SF Mono", Monaco, Consolas, monospace' },
  dejavu: { label: 'DejaVu Sans Mono', stack: '"DejaVu Sans Mono", "Liberation Mono", Consolas, monospace' },
  courier: { label: 'Courier New', stack: '"Courier New", Courier, monospace' },
  system: { label: 'System monospace', stack: 'monospace' },
};

export const fontStack = () => (FONTS[settings.font] || FONTS.cascadia).stack;

function hex2rgb(hex) {
  let h = String(hex).replace('#', '');
  if (h.length < 6) h = [...h].map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return [n >> 16 & 255, n >> 8 & 255, n & 255];
}

const mix = (a, b, t) => {
  const A = hex2rgb(a), B = hex2rgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
};

// A very dark accent makes the whole UI unreadable, since everything derives from it.
// Lift it to a minimum luminance instead of rejecting it.
export function safeAccent(hex) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex || '')) return DEFAULTS.accent;
  const [r, g, b] = hex2rgb(hex);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const MIN = 60;
  if (lum >= MIN) return hex;
  if (!lum) return '#3c3c3c';
  const k = MIN / lum;
  return '#' + [r, g, b].map(v => Math.min(255, Math.round(v * k)).toString(16).padStart(2, '0')).join('');
}

export let settings = { ...DEFAULTS, ...loadJSON(SET_KEY, {}) };
settings.accent = safeAccent(settings.accent); // also repairs values stored by older versions

export function terminalTheme() {
  const accent = settings.accent;
  const [r, g, b] = hex2rgb(accent);
  return {
    background: mix(accent, '#000000', 0.97),
    foreground: mix(accent, '#f4f4f4', 0.65),
    cursor: accent,
    cursorAccent: mix(accent, '#000000', 0.97),
    selectionBackground: `rgba(${r},${g},${b},0.3)`,
  };
}

// The deck subscribes to restyle its open terminals.
const subscribers = new Set();
export const onChange = fn => subscribers.add(fn);

export function apply() {
  document.documentElement.style.setProperty('--accent', settings.accent);
  document.documentElement.style.setProperty('--font', fontStack());
  document.body.classList.toggle('no-crt', !settings.crt);
  document.body.classList.toggle('no-glow', !settings.glow);
  saveJSON(SET_KEY, settings);
  for (const fn of subscribers) fn(settings);
}

export function update(patch) {
  Object.assign(settings, patch);
  if (patch.accent) settings.accent = safeAccent(patch.accent);
  apply();
}

export function reset() {
  settings = { ...DEFAULTS };
  apply();
}
