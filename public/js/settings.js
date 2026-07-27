// Look and feel: one accent colour drives the whole interface (CSS derives the rest with
// color-mix; xterm.js needs finished values, hence the colour maths below). Per device,
// so it stays in localStorage instead of the shared server metadata.
import { loadJSON, saveJSON } from './dom.js';

const SET_KEY = 'ac_settings';

export const DEFAULTS = {
  accent: '#0a84ff', font: 'cascadia', fontSize: 14,
  cursorStyle: 'bar', cursorBlink: true,
  crt: false, glow: false, reduceMotion: false,
  v: 3, // interface generation, see the migration below
};

export const THEME_PRESETS = [
  { name: 'Blue', accent: '#0a84ff' },
  { name: 'Mint', accent: '#30d158' },
  { name: 'Violet', accent: '#bf5af2' },
  { name: 'Amber', accent: '#ff9f0a' },
  { name: 'Pink', accent: '#ff375f' },
  { name: 'Graphite', accent: '#9ea3ad' },
];

export const FONTS = {
  cascadia: { label: 'Cascadia Mono', stack: '"Cascadia Mono", "Cascadia Code", Consolas, Menlo, "DejaVu Sans Mono", monospace' },
  sfmono: { label: 'SF Mono / Menlo', stack: '"SF Mono", Menlo, Monaco, Consolas, monospace' },
  jetbrains: { label: 'JetBrains Mono', stack: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace' },
  dejavu: { label: 'DejaVu Sans Mono', stack: '"DejaVu Sans Mono", "Liberation Mono", Consolas, monospace' },
  courier: { label: 'Courier New', stack: '"Courier New", Courier, monospace' },
  system: { label: 'System monospace', stack: 'ui-monospace, monospace' },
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

const stored = loadJSON(SET_KEY, {});
export let settings = { ...DEFAULTS, ...stored };
settings.accent = safeAccent(settings.accent); // also repairs values stored by older versions

// v3 replaced the CRT look with the clean one. Scanlines, glow and the neon green accent
// belong to the old interface, so a deck that has never seen v3 starts from the new
// defaults — everything the user picked on purpose (font, size, cursor) is kept.
if (stored.v !== 3) {
  settings.crt = DEFAULTS.crt;
  settings.glow = DEFAULTS.glow;
  if (String(settings.accent).toLowerCase() === '#39ff6e') settings.accent = DEFAULTS.accent;
  settings.v = 3;
}

// A calm 16-colour ANSI set. The xterm defaults are the old VGA colours — far too saturated
// next to the rest of the interface, and unreadable on a near-black background.
const ANSI = {
  black: '#3a3f4b', red: '#ff6b63', green: '#4ade80', yellow: '#f2c94c',
  blue: '#5aa9ff', magenta: '#c792ea', cyan: '#5fd3d3', white: '#d7d9e0',
  brightBlack: '#5c6270', brightRed: '#ff8b84', brightGreen: '#79e6a0', brightYellow: '#ffd97a',
  brightBlue: '#82c0ff', brightMagenta: '#dbb0ff', brightCyan: '#8ce8e8', brightWhite: '#f4f5f7',
};

// A hair of the accent in the background ties the terminal to the window around it.
// The window body uses the same value (--term-bg), so padding and canvas are one surface.
export const termBackground = () => mix(settings.accent, '#0c0c0f', 0.965);

export function terminalTheme() {
  const accent = settings.accent;
  const [r, g, b] = hex2rgb(accent);
  return {
    background: termBackground(),
    foreground: '#e7e8ec',
    cursor: accent,
    cursorAccent: termBackground(),
    selectionBackground: `rgba(${r},${g},${b},0.32)`,
    selectionForeground: '#ffffff',
    ...ANSI,
  };
}

// The deck subscribes to restyle its open terminals.
const subscribers = new Set();
export const onChange = fn => subscribers.add(fn);

export function apply() {
  const [r, g, b] = hex2rgb(settings.accent);
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  document.documentElement.style.setProperty('--accent', settings.accent);
  // Label colour on an accent fill: white on deep colours, near-black on bright ones.
  document.documentElement.style.setProperty('--accent-ink', lum > 150 ? '#0a0a0d' : '#ffffff');
  document.documentElement.style.setProperty('--mono', fontStack());
  document.documentElement.style.setProperty('--term-bg', termBackground());
  document.body.classList.toggle('crt-on', !!settings.crt);
  document.body.classList.toggle('glow-on', !!settings.glow);
  document.body.classList.toggle('reduce-motion', !!settings.reduceMotion);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#0b0b0e');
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
