import type { IconKey } from '@dash/contract';

// Thin geometric strokes with square ends: straight edges, cut corners, few curves.
const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;

export const icons: Record<IconKey, string> = {
  settings: svg('<path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5z"/><path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  edit: svg('<path d="M4 20v-4L15 5l4 4L8 20zM13 7l4 4M14 20h6"/>'),
  add: svg('<path d="M12 6v12M6 12h12M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/>'),
  remove: svg('<path d="M6 12h12M3 7V3h4M17 3h4v4M21 17v4h-4M7 21H3v-4"/>'),
  drag: svg('<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>'),
  resize: svg('<path d="M20 10v10H10M20 20L9 9M4 9V4h5"/>'),
  bell: svg('<path d="M5 17l2-3V9l3-4h4l3 4v5l2 3zM10 20h4"/>'),
  user: svg('<path d="M9 4h6l2 3v4l-3 3h-4l-3-3V7zM7 10h10M4 21v-3l4-2h8l4 2v3"/>'),
  day: svg('<path d="M9 5.5h6L18.5 9v6L15 18.5H9L5.5 15V9zM12 1v2M12 21v2M1 12h2M21 12h2"/>'),
  night: svg('<path d="M14 3l-5 3-3 6 3 6 5 3-9-1-3-8 3-8zM18 6v4M16 8h4M19 14v2"/>'),
  warn: svg('<path d="M12 3l10 18H2zM12 9v6M12 17.5v.5"/>'),
  ok: svg('<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8zM8 12l3 3 5-6"/>'),
  stale: svg('<path d="M6 3h12v4l-5 5 5 5v4H6v-4l5-5-5-5zM9 18h6"/>'),
  clock: svg('<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8zM12 7v5h4"/>'),
  calendar: svg('<path d="M3 5h15l3 3v13H3zM3 10h18M8 2.5V7M15 2.5V7M7 14h3M14 14h3M7 17.5h3"/>'),
  todo: svg('<path d="M3 4h4v4H3zM3 10h4v4H3zM3 16h4v4H3zM11 6h10M11 12h10M11 18h6"/>'),
  weather: svg('<path d="M3 8h11l3-3M3 12h16l2 2M3 16h9l3 3M18 8h3"/>'),
  network: svg('<path d="M12 13v8M8 21h8M9.5 10.5L12 8l2.5 2.5L12 13zM6 14l-2-3.5L6 7M18 14l2-3.5L18 7"/>'),
  nas: svg('<path d="M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10"/>'),
  server: svg('<path d="M4 3h16v5H4zM4 10h16v5H4zM4 17h16v4H4zM7 5.5h1M7 12.5h1M7 19h1M13 5.5h4M13 12.5h4"/>'),
  rss: svg('<path d="M4 20v-3h3v3zM4 12l4 1 3 3 1 4M4 5l7 2 6 6 2 7"/>'),
  moon: svg('<circle cx="12" cy="12" r="6"/><path d="M12 6v12M2 15l4-1M18 10l4-1M9 9.5v.5M8.5 14h.5"/>'),
  stocks: svg('<path d="M3 3v18h18M6 16l4-5 4 3 6-8M16 6h4v4"/>'),
  art: svg('<path d="M3 4h18v16H3zM6 17l5-7 3 4 2-2 3 5zM16 7h2v2h-2z"/>'),
  github: svg('<path d="M4 3h4v4H4zM4 17h4v4H4zM16 7h4v4h-4zM6 7v10M18 11v2l-4 3H6"/>'),
  wled: svg('<path d="M3 9h18v6H3zM7 9v6M12 9v6M17 9v6M5 5V3M9.5 5V3M14.5 5V3M19 5V3M5 21v-2M9.5 21v-2M14.5 21v-2M19 21v-2"/>'),
  link: svg('<path d="M10 7H5l-2 2v6l2 2h5M14 7h5l2 2v6l-2 2h-5M8 12h8"/>'),
  note: svg('<path d="M5 3h10l4 4v14H5zM15 3v4h4M8 11h8M8 14h8M8 17h4"/>'),
  habit: svg('<path d="M4 11V7l3-3h10l3 3M20 3v4h-4M20 13v4l-3 3H7l-3-3M4 21v-4h4"/>'),
  timer: svg('<path d="M9 7h6l4 4v6l-4 4H9l-4-4v-6zM12 10v4M10 3h4M12 3v4"/>'),
  launch: svg('<path d="M12 2l4 6v8H8V8zM8 12l-4 4v4l4-2M16 12l4 4v4l-4-2M12 19v3M12 8v2"/>'),
};
