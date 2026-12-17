/** Time zone helpers for month boundaries (household zone). */

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(zone: string): Intl.DateTimeFormat {
  let f = fmtCache.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    fmtCache.set(zone, f);
  }
  return f;
}

export function isZone(zone: string): boolean {
  try {
    fmt(zone);
    return true;
  } catch {
    return false;
  }
}

export interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(ms: number, zone: string): LocalParts {
  const get: Record<string, number> = {};
  for (const p of fmt(zone).formatToParts(new Date(ms))) if (p.type !== 'literal') get[p.type] = Number(p.value);
  return {
    year: get['year'] ?? 1970,
    month: get['month'] ?? 1,
    day: get['day'] ?? 1,
    hour: get['hour'] ?? 0,
    minute: get['minute'] ?? 0,
    second: get['second'] ?? 0,
  };
}

function offsetMs(ms: number, zone: string): number {
  const p = localParts(ms, zone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** UTC ms of local midnight on the first of the month (month 1-12; values outside roll over). */
export function monthStart(year: number, month: number, zone: string): number {
  const guess = Date.UTC(year, month - 1, 1);
  const first = guess - offsetMs(guess, zone);
  return guess - offsetMs(first, zone);
}

export const monthKey = (year: number, month: number): string => `${year}-${String(month).padStart(2, '0')}`;

/** Adds `n` months to a year/month pair. */
export function addMonths(year: number, month: number, n: number): { year: number; month: number } {
  const idx = year * 12 + (month - 1) + n;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}
