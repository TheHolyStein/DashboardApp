import type { IconKey } from '@dash/contract';

// Engraved: hairlines with round ends, and short hatching on the shaded side.
const svg = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const icons: Record<IconKey, string> = {
  settings: svg('<circle cx="8" cy="8" r="4.5"/><circle cx="8" cy="8" r="1.8"/><path d="M11.2 11.2L20 20M16 16l2.5-2.5M18.5 18.5l2-2"/>'),
  close: svg('<path d="M6 6c4 3 8 8 12 12M18 6c-4 3-8 8-12 12"/>'),
  edit: svg('<path d="M20 3C12 4 8 9 6 16l-2 5M6 16c6 0 11-4 14-13M9 13l5-4M8 15.5l6-3"/>'),
  add: svg('<path d="M12 5v14M5 12h14"/><circle cx="12" cy="12" r="9.5"/>'),
  remove: svg('<path d="M5 12h14"/><circle cx="12" cy="12" r="9.5"/>'),
  drag: svg('<path d="M8 5v14M12 5v14M16 5v14M6 3h12M6 21h12"/>'),
  resize: svg('<path d="M5 19L19 5M13 5h6v6M11 19H5v-6"/>'),
  bell: svg('<path d="M5 17c2-2 2-4 2-7a5 5 0 0110 0c0 3 0 5 2 7zM12 5V3M10.5 19.5a1.6 1.6 0 003 0M14.5 9v6M16 11v4"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c.5-5 3.5-7 8-7s7.5 2 8 7M14 6.5v3M15 18v3M17 18.5V21"/>'),
  day: svg('<circle cx="12" cy="11" r="4"/><path d="M12 3v2M5 5.5L6.5 7M19 5.5L17.5 7M3 12h2M19 12h2M3 18h18M6 21h12"/>'),
  night: svg('<path d="M17 4a9 9 0 103 12A8 8 0 0117 4zM6.5 11v4M8.5 9.5v7.5M10.5 12v7"/>'),
  warn: svg('<path d="M12 3.5L21.5 20h-19zM12 9.5v5M12 17.2v.1M17 17l1.5 2.5"/>'),
  ok: svg('<path d="M4 13c2 1 3.5 3 5 6 2-6 5.5-11 11-15"/>'),
  stale: svg('<path d="M6 3h12M6 21h12M7.5 3c0 5 3 6.5 4.5 9-1.5 2.5-4.5 4-4.5 9M16.5 3c0 5-3 6.5-4.5 9 1.5 2.5 4.5 4 4.5 9M9.5 19h5M10.5 17.5h3"/>'),
  clock: svg('<circle cx="12" cy="9" r="6.5"/><path d="M12 5v4l2.5 1.5M12 15.5V19"/><circle cx="12" cy="20.5" r="1.5"/>'),
  calendar: svg('<path d="M4 5.5h16V20H4zM4 10h16M8 3.5v4M16 3.5v4M12 12.5v5M10 14.2h4"/>'),
  todo: svg('<path d="M5 4v16M8.5 4v16M12 4v16M15.5 4v16M2.5 17L18.5 7"/>'),
  weather: svg('<path d="M6 15a3.5 3.5 0 01.5-7A5.5 5.5 0 0117 8.5a3.3 3.3 0 011 6.5zM7 18l-1 3M11.5 18l-1 3M16 18l-1 3"/>'),
  network: svg('<path d="M12 4v17M6 7h12M7.5 11h9M6 7V5.5M18 7V5.5M2 9c2 0 3-1 4-2M22 9c-2 0-3-1-4-2M2 13c3 0 4.5-1 5.5-2M22 13c-3 0-4.5-1-5.5-2"/>'),
  nas: svg('<path d="M4 4h16v15H4zM6.5 19v2M17.5 19v2"/><circle cx="12" cy="11.5" r="4"/><path d="M12 7.5v8M8 11.5h8M18 8v2M18 13v2"/>'),
  server: svg('<path d="M5 21V8l7-5 7 5v13zM3 21h18M9 21v-6a3 3 0 016 0v6M8 10.5h8"/>'),
  rss: svg('<path d="M4 4h13v16H6a2 2 0 01-2-2zM17 8h3v10a2 2 0 01-2 2M7 8h7M7 11h7M7 14h3M12 14h2M7 17h7"/>'),
  moon: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5c-5 4-5 13 0 17M14 7h3.5M14.5 10h5M14.5 13h5.5M14 16h4"/>'),
  stocks: svg('<path d="M4 4v16h16M6 8c3 0 3 5 6 5s3 4 7 4M17 14.5l2.5 2.5-3 1.5"/>'),
  art: svg('<path d="M3 5h18v15H3zM6 8h12v9H6zM12 2.5L9 5M12 2.5L15 5M8 17c1-5 3-6 4-6s3 1 4 6"/>'),
  github: svg('<circle cx="7" cy="5" r="2"/><circle cx="7" cy="19" r="2"/><circle cx="17" cy="8" r="2"/><path d="M7 7v10M17 10c0 4-8 3-10 7"/>'),
  wled: svg('<path d="M9 21h6M12 21v-5M8.5 16h7M9.5 16v-5h5v5M12 11c-2.5-2-1.5-4.5 0-7 1.5 2.5 2.5 5 0 7z"/>'),
  link: svg('<ellipse cx="8" cy="12" rx="5.5" ry="3.2"/><ellipse cx="16" cy="12" rx="5.5" ry="3.2"/>'),
  note: svg('<path d="M6 3h12v15l-3 3H6zM15 21v-3h3M9 7h6M9 10h6M9 13h4"/>'),
  habit: svg('<path d="M12 21V9M12 13c-4 0-6-2-6.5-6C9.5 7 12 9 12 13zM12 10c0-4 2-6 6.5-6.5C18.5 7.5 16 10 12 10zM8 21h8"/>'),
  timer: svg('<path d="M8 21h8M9 21V10h6v11M12 10V7.5M12 7.5c-1.5-1.2-1-2.800 0-4.5 1 1.700 1.5 3.3 0 4.5zM9 13c1.5 0 1 2 2 2"/>'),
  launch: svg('<path d="M6 21V5a2 2 0 012-2h8a2 2 0 012 2v16M4 21h16M14.5 12v1.5M9 6h6v3H9z"/>'),
};
