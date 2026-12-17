// Calendar days are `YYYY-MM-DD` strings in the household zone; math goes through UTC midnight.
const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = cache.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
    } catch {
      fmt = formatter('UTC');
    }
    cache.set(timeZone, fmt);
  }
  return fmt;
}

function parts(instant: Date, timeZone: string): { day: string; hour: number } {
  const p: Record<string, string> = {};
  for (const x of formatter(timeZone).formatToParts(instant)) p[x.type] = x.value;
  return { day: `${p['year']}-${p['month']}-${p['day']}`, hour: Number(p['hour']) };
}

export const dayOf = (instant: Date, timeZone: string): string => parts(instant, timeZone).day;
export const hourOf = (instant: Date, timeZone: string): number => parts(instant, timeZone).hour;

const MS_DAY = 86_400_000;
export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * MS_DAY).toISOString().slice(0, 10);
}
export function diffDays(to: string, from: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS_DAY);
}

/** The day a task is due: last done (or the baseline) plus the interval; null when the interval is 0 (never). */
export function dueDay(baseline: string, lastAt: string | null, every: number, timeZone: string): string | null {
  if (every <= 0) return null;
  const start = lastAt ? dayOf(new Date(lastAt), timeZone) : baseline;
  return addDays(start, every);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date `YYYY-MM-DD`. */
export function validDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

function offsetAt(ms: number, zone: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(ms))) if (part.type !== 'literal') p[part.type] = Number(part.value);
  const wall = Date.UTC(p['year'] ?? 1970, (p['month'] ?? 1) - 1, p['day'] ?? 1, p['hour'] ?? 0, p['minute'] ?? 0, p['second'] ?? 0);
  return wall - Math.floor(ms / 1000) * 1000;
}

/** UTC epoch ms of local midnight at the start of `date` in `zone` (UTC for an unknown zone). */
export function localMidnightUtc(date: string, zone: string): number {
  const m = DATE_RE.exec(date);
  if (!m) return Number.NaN;
  const guess = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  try {
    const first = guess - offsetAt(guess, zone);
    return guess - offsetAt(first, zone);
  } catch {
    return guess;
  }
}
