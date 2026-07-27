// One inline SVG icon set: same grid, same stroke weight, no icon font and no extra request.
// Markup only ever asks for a name (data-icon="terminal"), so an icon can be swapped in one place.

const svg = (body, size) =>
  `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;

const PATHS = {
  terminal: '<path d="M5 8.5 8.5 12 5 15.5"/><path d="M12.5 16h6"/>',
  agent: '<path d="M12 3.2l1.7 4.1 4.1 1.7-4.1 1.7L12 14.8l-1.7-4.1L6.2 9l4.1-1.7z"/><path d="M18.2 15.1l.8 1.9 1.9.8-1.9.8-.8 1.9-.8-1.9-1.9-.8 1.9-.8z"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2H9l2 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  folderPlus: '<path d="M3.5 7.5a2 2 0 0 1 2-2H9l2 2h7.5a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/><path d="M12 11v5"/><path d="M9.5 13.5h5"/>',
  sliders: '<path d="M4 8h4.5"/><path d="M13.5 8H20"/><circle cx="11" cy="8" r="2.5"/><path d="M4 16h6.5"/><path d="M15.5 16H20"/><circle cx="13" cy="16" r="2.5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.4 2.4 0 1 1 3.1 2.3c-.7.2-1.1.8-1.1 1.5v.3"/><circle cx="11.6" cy="16.6" r=".7" fill="currentColor" stroke="none"/>',
  search: '<circle cx="11" cy="11" r="6.2"/><path d="m20 20-4.4-4.4"/>',
  plus: '<path d="M12 5.5v13"/><path d="M5.5 12h13"/>',
  close: '<path d="m6.5 6.5 11 11"/><path d="m17.5 6.5-11 11"/>',
  maximize: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/>',
  restore: '<rect x="4.5" y="8" width="11.5" height="11.5" rx="2.5"/><path d="M8 8V6.5a2 2 0 0 1 2-2h7.5a2 2 0 0 1 2 2V14a2 2 0 0 1-2 2H16"/>',
  power: '<path d="M12 4v8"/><path d="M7.6 7.6a6.5 6.5 0 1 0 8.8 0"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15.5V6.5a2 2 0 0 1 2-2h8.5"/>',
  paste: '<path d="M9 5H7.5a2 2 0 0 0-2 2v11.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2H15"/><rect x="9" y="3" width="6" height="4" rx="1.5"/>',
  download: '<path d="M12 4.5v10"/><path d="m8 11 4 4 4-4"/><path d="M5 19.5h14"/>',
  upload: '<path d="M12 19.5v-10"/><path d="m8 13 4-4 4 4"/><path d="M5 4.5h14"/>',
  pencil: '<path d="M4.5 19.5h4L19 9a2.5 2.5 0 0 0-3.5-3.5L5 16z"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V5.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1V7"/><path d="M6.8 7 8 19.5h8L17.2 7"/>',
  tile: '<rect x="4" y="4" width="7" height="7" rx="1.8"/><rect x="13" y="4" width="7" height="7" rx="1.8"/><rect x="4" y="13" width="7" height="7" rx="1.8"/><rect x="13" y="13" width="7" height="7" rx="1.8"/>',
  snapLeft: '<rect x="4" y="5" width="16" height="14" rx="2.2"/><rect x="4" y="5" width="7.5" height="14" rx="2.2" fill="currentColor" stroke="none" opacity=".55"/>',
  snapRight: '<rect x="4" y="5" width="16" height="14" rx="2.2"/><rect x="12.5" y="5" width="7.5" height="14" rx="2.2" fill="currentColor" stroke="none" opacity=".55"/>',
  cascade: '<rect x="4" y="4" width="12" height="12" rx="2.2"/><path d="M8 19.5h9a2.5 2.5 0 0 0 2.5-2.5V8"/>',
  chevron: '<path d="m9.5 6.5 5.5 5.5-5.5 5.5"/>',
  file: '<path d="M13 4.5H7.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V10z"/><path d="M13 4.5V10h5.5"/>',
  check: '<path d="m5.5 12.5 4 4 9-9"/>',
  bolt: '<path d="M13 3.5 6 13.5h5l-1 7 7-10h-5z"/>',
  dot: '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
};

export const icon = (name, size = 16) => svg(PATHS[name] || '', size);

// Markup declares icons instead of carrying SVG: <span data-icon="terminal"></span>.
export function hydrateIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) {
    el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon, Number(el.dataset.iconSize) || 16));
    delete el.dataset.icon;
  }
}
