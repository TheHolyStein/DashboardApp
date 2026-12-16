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
