import type { IconKey } from '@dash/contract';

// Pen and ink: even round-ended lines, a little flourish here and there, drawn in one colour.
const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const F = 'fill="currentColor" stroke="none"';

export const icons: Record<IconKey, string> = {
  settings: svg('<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7.6"/><path d="M12 2v2.4M12 19.6V22M2 12h2.4M19.6 12H22M5 5l1.7 1.7M17.3 17.3L19 19M19 5l-1.7 1.7M6.7 17.3L5 19"/>'),
  close: svg('<path d="M5.5 5.5c4 4.2 8 8.6 13 13M18.5 5.2C14.3 9.5 9.8 14 5.2 18.8"/>'),
  edit: svg('<path d="M19.5 3.5c-6 .5-10 4-11 10l-1.8 5.8 5.8-1.8c6-1 9.5-5 10-11z"/><path d="M6.7 19.3L11 15M10 9.5c2 0 3.5 1 4.5 2.5"/>'),
  add: svg('<path d="M12 5v14M5 12h14M9.5 5h5M9.5 19h5M5 9.5v5M19 9.5v5"/>'),
  remove: svg('<path d="M5 12h14M5 9.5v5M19 9.5v5"/>'),
  drag: svg('<path d="M12 3v18M3 12h18M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5"/>'),
  resize: svg('<path d="M20 11v9h-9M20 20L10 10M4 9V4h5M4 4l5 5"/>'),
  bell: svg('<path d="M6 17c1.2-1.8 1.6-4 1.6-6.5 0-2.6 1.8-4.5 4.4-4.5s4.4 1.9 4.4 4.5c0 2.5.4 4.7 1.6 6.5zM12 3.2V6M10 20a2 2 0 004 0"/>'),
  user: svg('<path d="M12 3c-3.2 0-5 2.5-5 5.5 0 1.5.5 2.8 1.3 3.8C5.5 13.5 4 16 4 20.5h16c0-4.5-1.5-7-4.3-8.2C16.5 11.3 17 10 17 8.5 17 5.5 15.2 3 12 3z"/><path d="M9 9.5c1 1.2 2 1.8 3 1.8s2-.6 3-1.8"/>'),
  day: svg('<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.8M12 18.7v2.8M2.5 12h2.8M18.7 12h2.8M5.3 5.3l2 2M16.7 16.7l2 2M18.7 5.3l-2 2M7.3 16.7l-2 2"/>'),
  night: svg(`<path d="M19.5 14.5A8 8 0 019.5 4.5a8.2 8.2 0 1010 10z"/><path ${F} d="M17 3.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>`),
  warn: svg('<path d="M12 3.5L21.5 20h-19z"/><path d="M12 9.5v5M12 17.2v.3"/>'),
  ok: svg('<circle cx="12" cy="12" r="9"/><path d="M7.5 12.5l3 3 6-7"/>'),
  stale: svg('<path d="M6 3h12M6 21h12M7 3c0 4.5 3.5 6 5 9-1.5 3-5 4.5-5 9M17 3c0 4.5-3.5 6-5 9 1.5 3 5 4.5 5 9M9.5 19c.8-1.5 1.8-2 2.5-2.5.7.5 1.7 1 2.5 2.5z"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l3.8 2.2M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21"/>'),
  calendar: svg('<path d="M4.5 5.5h15v14h-15zM4.5 9.5h15M8.5 3v4M15.5 3v4M8 13h2M14 13h2M8 16.2h2"/>'),
  todo: svg('<path d="M6 3.5h12v17H6zM9 8.5h6M9 12h6M9 15.5h3.5M4 3.5c0 1 .8 1.5 2 1.5M4 20.5c0-1 .8-1.5 2-1.5"/>'),
  weather: svg('<circle cx="8.5" cy="8" r="2.8"/><path d="M8.5 2.5v1M3 8h1M4.7 4.2l.8.8M12.3 4.2l-.8.8"/><path d="M8 19.5a3.8 3.8 0 01-.2-7.6A5 5 0 0117.2 13a3.3 3.3 0 01-.4 6.5z"/>'),
  network: svg('<path d="M12 3v18M12 6.5h6.5L21 8.8l-2.5 2.3H12M12 11.8H5.5L3 14.1l2.5 2.3H12M9 21h6"/>'),
  nas: svg('<path d="M3.5 10.5h17v9.5h-17zM3.5 10.5c0-4 3.5-6.5 8.5-6.5s8.5 2.5 8.5 6.5M10 14h4v3h-4zM3.5 14h2M18.5 14h2"/>'),
  server: svg('<path d="M5 21V8.5h14V21M4 8.5V5.5h2.5V7H9V5.5h2.5V7h1V5.5H15V7h2.5V5.5H20v3M10 21v-4.5a2 2 0 014 0V21M3 21h18"/>'),
  rss: svg('<path d="M4 20c0-8.8 7.2-16 16-16M4 13.5a9.5 9.5 0 019.5 9.5M4.5 20.2l0 0"/><circle cx="5" cy="19" r="1.4"/>'),
  moon: svg('<path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 3c-4.5 2-4.5 16 0 18"/>'),
  stocks: svg('<path d="M3.5 19.5h17M5 15.5l4-4.5 3.5 3L19.5 6M15 6h4.5v4.5"/>'),
  art: svg('<path d="M4 5h16v14H4zM6.5 7.5h11v9h-11zM7.5 15.5l3.5-4 2.5 2.5 1.5-1.5 2 3"/><circle cx="15.2" cy="9.8" r="0.9"/>'),
  github: svg('<circle cx="6.5" cy="6" r="2"/><circle cx="6.5" cy="18" r="2"/><circle cx="17.5" cy="9" r="2"/><path d="M6.5 8v8M17.5 11c0 3-3 3.5-8 4.7"/>'),
  link: svg('<path d="M10.2 13.8a3.6 3.6 0 005 0l3-3a3.6 3.6 0 00-5-5l-1 1M13.8 10.2a3.6 3.6 0 00-5 0l-3 3a3.6 3.6 0 005 5l1-1"/>'),
  wled: svg('<path d="M9.5 3.5h5M12 3.5V6M8.5 7.5h7l1.3 9h-9.6zM7 16.5h10l.8 3.5H6.2zM12 10.5c-1.2 1.5-1.2 3 0 4 1.2-1 1.2-2.5 0-4z"/>'),
  note: svg('<path d="M6.5 4c-1.7 0-2.5 1-2.5 2.2V8h3M7 4h11.5c-1 .8-1 2-1 3.5V18c0 1.5-1.2 2.5-2.5 2.5H7.5c-1.7 0-2.5-1-2.5-2.2 0-.9.5-1.5 2-1.5V4M10 8.5h5M10 12h5M10 15.5h3"/>'),
  habit: svg('<path d="M12 21v-8M12 13c0-4-2.5-6.5-7-6.5 0 4 2.5 6.5 7 6.5zM12 15.5c0-3.5 2.2-6 7-6 0 3.8-2.5 6-7 6zM8 21h8"/>'),
  timer: svg('<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9M9.5 3h5M12 3v3M18.5 7l1.5-1.5"/>'),
  launch: svg('<path d="M10 5H5v14h14v-5M13 11l7-7M14 4h6v6"/>'),
};
