import type { IconKey } from '@dash/contract';

// Woodcut: heavy uneven lines and solid black areas.
const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const F = 'fill="currentColor" stroke="none"';

export const icons: Record<IconKey, string> = {
  settings: svg(`<circle cx="12" cy="12" r="5.5"/><path ${F} d="M10.5 1h3l.6 4h-4.2zM10.5 23h3l.6-4h-4.2zM1 10.5v3l4 .6V9.9zM23 10.5v3l-4 .6V9.9zM3.5 5.5l2-2 2.8 2.4-2.4 2.4zM20.5 18.5l-2 2-2.8-2.4 2.4-2.4zM3.5 18.5l2 2 2.8-2.4-2.4-2.4zM20.5 5.5l-2-2-2.8 2.4 2.4 2.4z"/>`),
  close: svg('<path d="M5 4l14 16M19.5 4.5L4.5 19.5"/>'),
  edit: svg(`<path ${F} d="M21 2C11 3 7 8 6.5 15l2 .5C15 15 20 11 21 2z"/><path d="M3 22l5-9"/>`),
  add: svg(`<path ${F} d="M10.3 3h3.4l-.6 7.3 7.9-.5v3.9l-7.9-.7.6 8h-3.4l.6-8-7.9.7V9.8l7.9.5z"/>`),
  remove: svg(`<path ${F} d="M3 9.8l9 .7 9-.7v4l-9-.7-9 .7z"/>`),
  drag: svg(`<path ${F} d="M12 1l4 5H8zM12 23l4-5H8zM1 12l5-4v8zM23 12l-5-4v8z"/><path d="M12 5v14M5 12h14"/>`),
  resize: svg(`<path ${F} d="M21 3v8l-3-3-10 10 3 3H3v-8l3 3L16 6l-3-3z"/>`),
  bell: svg(`<path ${F} d="M11 2h2v2c4 .6 5 4 5 8 0 3 1 4.5 3 6H3c2-1.5 3-3 3-6 0-4 1-7.4 5-8z"/><circle cx="12" cy="20.5" r="1.5"/>`),
  user: svg(`<path ${F} d="M6 8l-.5-5L9 5l3-3.5L15 5l3.5-2L18 8z"/><path d="M7.5 9v2a4.5 4.5 0 009 0V9M3 22c.5-4.5 4-6 9-6s8.5 1.5 9 6"/>`),
  day: svg(`<circle cx="12" cy="12" r="4.8"/><path ${F} d="M12 0l1.6 5h-3.2zM12 24l1.6-5h-3.2zM0 12l5-1.6v3.2zM24 12l-5-1.6v3.2zM3.5 3.5l4.7 2.4-2.3 2.3zM20.5 20.5l-4.7-2.4 2.3-2.3zM3.5 20.5l2.4-4.7 2.3 2.3zM20.5 3.5l-2.4 4.7-2.3-2.3z"/>`),
  night: svg(`<path ${F} d="M15 2A10 10 0 1021 17 8.5 8.5 0 0115 2zM19 5l.8 2.2L22 8l-2.2.8L19 11l-.8-2.2L16 8l2.2-.8z"/>`),
  warn: svg(`<path d="M3 3h18v8c0 5-4 8.5-9 11-5-2.5-9-6-9-11z"/><path ${F} d="M10.5 6h3l-.6 7h-1.8zM10.7 15h2.6v2.6h-2.6z"/>`),
  ok: svg('<path d="M3 3h18v8c0 5-4 8.5-9 11-5-2.5-9-6-9-11zM7.5 11l3.5 4 6-8"/>'),
  stale: svg(`<path d="M5 2.5h14M5 21.5h14M7 3c0 5 3.5 6.5 5 9-1.5 2.5-5 4-5 9M17 3c0 5-3.5 6.5-5 9 1.5 2.5 5 4 5 9"/><path ${F} d="M8 21c.5-3 2.5-4 4-5 1.5 1 3.5 2 4 5z"/>`),
  clock: svg(`<path d="M5 22V9h14v13M3 22h18"/><path ${F} d="M4 9l8-8 8 8z"/><circle cx="12" cy="14.5" r="3.5"/><path d="M12 12.5v2h1.5" stroke-width="1.2"/>`),
  calendar: svg(`<path d="M12 6C9 4 6 3.5 2.5 4v15c3.5-.5 6.5 0 9.5 2 3-2 6-2.5 9.5-2V4C18 3.5 15 4 12 6zM12 6v15"/><path ${F} d="M5 7h3.5v4H5zM14.5 8l4-.8v1.5l-4 .8zM14.5 12l4-.8v1.5l-4 .8zM5 13.5l4 .8v1.5l-4-.8z"/>`),
  todo: svg(`<path d="M6 5h11v14H6zM9 9h5.5M9 12.5h5.5"/><path ${F} d="M3 2h17.5v3.5H3zM3 18.5h17.5V22H3z"/>`),
  weather: svg(`<path ${F} d="M5 13a4 4 0 01.5-8A6 6 0 0117 5.5 3.8 3.8 0 0118 13z"/><path d="M7.5 15.5L6 19M12.5 15.5L10.5 21M17 15.5L15.5 19"/>`),
  network: svg(`<path ${F} d="M2 8c4-1 6 1 8 3 1-5 5-9 11-9-1 3-2 4-3 5 1 0 2 0 3-.5-1.5 5-5 7.5-9 8.5l-3 5-1.5-4.5C4 15 2.5 12 2 8z"/>`),
  nas: svg(`<path d="M2.5 11h19v9.5h-19z"/><path ${F} d="M2.5 10c0-5 3-7 6-7h7c3 0 6 2 6 7zM10 9h4v6.5h-4z"/>`),
  server: svg(`<path ${F} d="M3 2h3v2.5h2.5V2h3v2.5h1V2h3v2.5H18V2h3v7H3z"/><path d="M5 9v13h14V9M10 22v-5a2 2 0 014 0v5"/>`),
  rss: svg(`<path ${F} d="M2 9.5v5l3 .5V9zM6 8.5L19 3v18L6 15.5z"/><path d="M21.5 9.5v5M7.5 16l1 5h3l-1-4"/>`),
  moon: svg(`<circle cx="12" cy="12" r="9.5"/><path ${F} d="M12 2.5a9.5 9.5 0 000 19c-2.5-3-3-5-1.5-7.5L8 12.5l2.5-2C9.5 8 10 5 12 2.5z"/><path d="M14.5 9.5h2.5M13.5 16c1 .6 2 .5 3 0" stroke-width="1.4"/>`),
  stocks: svg(`<path d="M12 3v18M7 21.5h10M4 6.5c3 1 5-1 8-1s5 2 8 1"/><path ${F} d="M0.5 14L4 7l3.5 7c-1 2.5-6 2.5-7 0zM16.5 14L20 7l3.5 7c-1 2.5-6 2.5-7 0z"/>`),
  art: svg(`<path d="M3 3h18v18H3z"/><path ${F} d="M6 18l4.5-8 3 5 1.5-2 3 5zM14.5 6h3v3h-3z"/>`),
  github: svg(`<path d="M12 22V10M12 15c-5 0-7-2-7-6M12 12c4 0 6-2 6-5"/><path ${F} d="M2 9c0-4 2-6 3-7 1 1 3 3 3 7zM15 7c0-3 2-5 3-6 1 1 3 3 3 6zM9.5 10c0-3 1.5-5 2.5-6 1 1 2.5 3 2.5 6z"/>`),
  wled: svg(`<path ${F} d="M12 1c4 4 4.5 8 1.5 10h-3C7.5 9 9 5 12 1zM7 12h10l-1.5 4h-7z"/><path d="M12 16v7"/>`),
  link: svg('<rect x="1.5" y="8" width="10" height="8" rx="4"/><rect x="12.5" y="8" width="10" height="8" rx="4"/><path d="M8 12h8"/>'),
  note: svg(`<path d="M5 2.5h14v14l-5 5H5zM8 7h8M8 10.5h8M8 14h4"/><path ${F} d="M19 16l-5.5 5.5V16z"/>`),
  habit: svg(`<path ${F} d="M12 12C9 6 12 2 12 2s3 4 0 10zM12 12c6-3 10 0 10 0s-4 3-10 0zM12 12c3 6 0 10 0 10s-3-4 0-10zM12 12C6 15 2 12 2 12s4-3 10 0z"/><circle cx="12" cy="12" r="10.5" stroke-width="1.2"/>`),
  timer: svg(`<path d="M8 22V10h8v12M5 22h14"/><path ${F} d="M12 1c3 3 3 5.5.8 7h-1.6C9 6.5 10 4 12 1zM8 10h8v3c-1 0-1 2-2 2s-1-2-2-2-1 3-2 3-1-3-2-3z"/>`),
  launch: svg(`<path d="M3 22V11a9 9 0 0118 0v11zM12 2.5V22M3 14h18"/><path ${F} d="M8 16.5h2v2.5H8zM14 16.5h2v2.5h-2z"/>`),
};
