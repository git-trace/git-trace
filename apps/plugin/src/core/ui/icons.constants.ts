// Icon artwork: stroke drawings on a 16x16 grid. The wrapper (see dom.utils.ts) strokes them with
// currentColor, so they follow the Orca theme. Each value is the inner SVG markup of one icon.
export const ICONS = {
  search: '<circle cx="6.5" cy="6.5" r="3.8"/><path d="M9.4 9.4l4 4"/>',
  fetch:
    '<path d="M4.2 11.2a2.6 2.6 0 0 1 .2-5.2 3.6 3.6 0 0 1 7.1.7 2.3 2.3 0 0 1-.1 4.5"/><path d="M8 8.2v5.3M6.2 11.8 8 13.6l1.8-1.8"/>',
  pull: '<path d="M8 1.8v8.4"/><path d="M4.9 7.3 8 10.4l3.1-3.1"/><path d="M2.8 13.8h10.4"/>',
  push: '<path d="M8 10.2V1.8"/><path d="M4.9 4.9 8 1.8l3.1 3.1"/><path d="M2.8 13.8h10.4"/>',
  plus: '<path d="M8 2.8v10.4M2.8 8h10.4"/>',
  minus: '<path d="M2.8 8h10.4"/>',
  stash:
    '<path d="M2.2 5.2h11.6v-2H2.2z"/><path d="M3.2 5.2v7.6h9.6V5.2"/><path d="M6.2 8.4h3.6"/>',
  refresh: '<path d="M12.8 8.2A4.8 4.8 0 1 1 11.4 4.6"/><path d="M12.6 1.9v3.1H9.5"/>',
  branch:
    '<circle cx="4" cy="3" r="1.4"/><circle cx="4" cy="13" r="1.4"/><circle cx="12" cy="5" r="1.4"/><path d="M4 4.4v7.2M12 6.4c0 2.6-8 1.6-8 5.2"/>',
  tag: '<path d="M2.2 2.2h5.4l6.2 6.2-5.4 5.4L2.2 7.6z"/><circle cx="5.2" cy="5.2" r=".9"/>',
  star: '<path d="M8.0 2.6L9.6 6.5L13.8 6.8L10.6 9.5L11.6 13.6L8.0 11.4L4.4 13.6L5.4 9.5L2.2 6.8L6.4 6.5z"/>',
  folder:
    '<path d="M1.8 4.2c0-.7.6-1.2 1.2-1.2h2.8l1.4 1.6h5.8c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3c-.6 0-1.2-.5-1.2-1.2z"/>',
  cloud: '<path d="M4.2 12.2h7.2a2.8 2.8 0 0 0 .4-5.6 3.8 3.8 0 0 0-7.4 1 2.3 2.3 0 0 0-.2 4.6z"/>',
  chevron: '<path d="m6.2 3.2 4.6 4.8-4.6 4.8"/>',
  chevronDown: '<path d="m3.4 6.2 4.6 4.6 4.6-4.6"/>',
  chevronUp: '<path d="m3.4 9.8 4.6-4.6 4.6 4.6"/>',
  undo: '<path d="M6 2.8 3 5.8l3 3"/><path d="M3.4 5.8h6.4a3.3 3.3 0 0 1 0 6.6H5.8"/>',
  trash: '<path d="M2.8 4.2h10.4"/><path d="M6.2 4.2V2.8h3.6v1.4"/><path d="m4.2 4.2.8 9h6l.8-9"/>',
  back: '<path d="M10.2 3 5.2 8l5 5"/>',
  copy: '<rect x="5.8" y="5.8" width="7.4" height="7.4" rx="1.2"/><path d="M10.2 5.8V4a1.2 1.2 0 0 0-1.2-1.2H4A1.2 1.2 0 0 0 2.8 4v5A1.2 1.2 0 0 0 4 10.2h1.8"/>',
  head: '<circle cx="8" cy="8" r="2.4"/><circle cx="8" cy="8" r="5.6"/>',
  close: '<path d="m4.2 4.2 7.6 7.6m0-7.6-7.6 7.6"/>',
  merge:
    '<circle cx="4" cy="3" r="1.4"/><circle cx="4" cy="13" r="1.4"/><circle cx="12" cy="8.4" r="1.4"/><path d="M4 4.4v7.2M4 5.6c0 2.6 3.4 2.8 6.6 2.8"/>',
  open: '<path d="M9.2 2.8h4v4"/><path d="M13.2 2.8 7.8 8.2"/><path d="M11.6 9.4v3.4H3.2V4.4h3.4"/>',
  check: '<path d="m3.2 8.4 3.2 3.2 6.4-7.2"/>',
  more: '<circle cx="3.4" cy="8" r=".8"/><circle cx="8" cy="8" r=".8"/><circle cx="12.6" cy="8" r=".8"/>',
  sparkle:
    '<path d="M7 2.2c.5 2.6 1.6 3.7 4.2 4.2-2.6.5-3.7 1.6-4.2 4.2-.5-2.6-1.6-3.7-4.2-4.2 2.6-.5 3.7-1.6 4.2-4.2z"/><path d="M12.2 9.8c.2 1.2.8 1.8 2 2-1.2.2-1.8.8-2 2-.2-1.2-.8-1.8-2-2 1.2-.2 1.8-.8 2-2z"/>',
  warn: '<path d="M8 2.2 14.2 13.2H1.8z"/><path d="M8 6.2v3.4M8 11.2h.01"/>',
  history: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.8V8l2.2 1.4"/>',
  changes:
    '<rect x="2.8" y="2.2" width="10.4" height="11.6" rx="1.6"/><path d="M5.8 5.8h4.4M8 3.8v4M5.8 11h4.4"/>',
  grip: '<path d="M6 3.6h.01M10 3.6h.01M6 8h.01M10 8h.01M6 12.4h.01M10 12.4h.01"/>',
  sidebar: '<rect x="1.8" y="2.8" width="12.4" height="10.4" rx="1.6"/><path d="M5.8 2.8v10.4"/>',
} as const

export type IconName = keyof typeof ICONS
