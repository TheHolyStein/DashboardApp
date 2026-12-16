import type { Cadence } from '../manifest.js';

export interface Ymd {
  y: number;
  m: number;
  d: number;
}

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

export const daysIn = (y: number, m: number): number => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function parseYmd(s: string): Ymd | null {
  const g = YMD.exec(s);
  if (!g) return null;
  const y = Number(g[1]);
  const m = Number(g[2]);
  const d = Number(g[3]);
  if (m < 1 || m > 12 || d < 1 || d > daysIn(y, m)) return null;
  return { y, m, d };
}

export const isValidDate = (s: string): boolean => parseYmd(s) !== null;

export function fmtYmd({ y, m, d }: Ymd): string {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const epochDay = (s: string): number => {
  const p = parseYmd(s);
  if (!p) throw new Error(`bad date ${s}`);
  return Math.round(Date.UTC(p.y, p.m - 1, p.d) / 86_400_000);
};

export function addDays(s: string, n: number): string {
  const t = new Date((epochDay(s) + n) * 86_400_000);
  return fmtYmd({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() });
}

/** Whole days from `a` to `b` (b - a). */
export const daysBetween = (a: string, b: string): number => epochDay(b) - epochDay(a);

/** Adds months keeping `anchorDay` as the wished day of month, clamped to the month's end (Jan 31 -> Feb 28 -> Mar 31). */
export function addMonths(s: string, months: number, anchorDay: number): string {
  const p = parseYmd(s);
  if (!p) throw new Error(`bad date ${s}`);
  const idx = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return fmtYmd({ y, m, d: Math.min(Math.max(anchorDay, 1), daysIn(y, m)) });
}

export function advance(due: string, cadence: Cadence, anchorDay: number): string {
  switch (cadence) {
    case 'weekly':
      return addDays(due, 7);
    case 'monthly':
      return addMonths(due, 1, anchorDay);
    case 'quarterly':
      return addMonths(due, 3, anchorDay);
    case 'yearly':
      return addMonths(due, 12, anchorDay);
  }
}

const zoneParts = (at: number, timeZone: string): Record<string, string> => {
  const out: Record<string, string> = {};
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  for (const part of f.formatToParts(new Date(at))) out[part.type] = part.value;
  return out;
};

export const safeZone = (tz: string | null | undefined): string => {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
};

/** The local calendar date in `timeZone`. */
export function localDate(at: Date, timeZone: string): string {
  const p = zoneParts(at.getTime(), timeZone);
  return `${p['year']}-${p['month']}-${p['day']}`;
}

export const localHour = (at: Date, timeZone: string): number => Number(zoneParts(at.getTime(), timeZone)['hour']) % 24;

/** The UTC instant (ms) of local midnight starting `date` in `timeZone`. */
export function midnightMs(date: string, timeZone: string): number {
  const p = parseYmd(date);
  if (!p) throw new Error(`bad date ${date}`);
  const wall = Date.UTC(p.y, p.m - 1, p.d);
  const offsetAt = (ms: number): number => {
    const z = zoneParts(ms, timeZone);
    return Date.UTC(Number(z['year']), Number(z['month']) - 1, Number(z['day']), Number(z['hour']) % 24, Number(z['minute']), Number(z['second'])) - ms;
  };
  let guess = wall - offsetAt(wall);
  guess = wall - offsetAt(guess);
  return guess;
}
