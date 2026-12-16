// Pure calendar-day helpers on `YYYY-MM-DD` strings. No clock: callers pass instants in.
export type Unit = 'day' | 'week' | 'month' | 'year';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const parse = (s: string): [number, number, number] => {
  const m = DATE_RE.exec(s);
  return [Number(m?.[1]), Number(m?.[2]), Number(m?.[3])];
};
const fmt = (t: number): string => new Date(t).toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  const [y, m, d] = parse(date);
  return fmt(Date.UTC(y, m - 1, d + n));
}

/** Whole days from `a` to `b` (positive when b is later). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parse(a);
  const [by, bm, bd] = parse(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Adds whole months; the day clamps to the end of the target month (31 Jan + 1 month = 28/29 Feb). */
export function addMonths(date: string, n: number): string {
  const [y, m, d] = parse(date);
  const total = y * 12 + (m - 1) + n;
  const ty = Math.floor(total / 12);
  const tm = total - ty * 12;
  const last = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return fmt(Date.UTC(ty, tm, Math.min(d, last)));
}

export function addInterval(date: string, every: number, unit: Unit): string {
  switch (unit) {
    case 'day':
      return addDays(date, every);
    case 'week':
      return addDays(date, every * 7);
    case 'month':
      return addMonths(date, every);
    case 'year':
      return addMonths(date, every * 12);
  }
}

/** The calendar day of `now` in `timeZone` (unknown zone -> UTC). */
export function localDate(now: Date, timeZone: string): string {
  return fmtParts(now, timeZone).date;
}

/** The local hour 0-23 of `now` in `timeZone`. */
export function localHour(now: Date, timeZone: string): number {
  return fmtParts(now, timeZone).hour;
}

function fmtParts(now: Date, timeZone: string): { date: string; hour: number; minute: number } {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const p: Record<string, string> = {};
  for (const part of f.formatToParts(now)) p[part.type] = part.value;
  return { date: `${p['year']}-${p['month']}-${p['day']}`, hour: Number(p['hour']) % 24, minute: Number(p['minute']) };
}

/** The UTC instant at which local midnight of `date` starts in `timeZone`. */
export function localMidnightUtc(date: string, timeZone: string): Date {
  const [y, m, d] = parse(date);
  const guess = Date.UTC(y, m - 1, d);
  let at = guess;
  for (let i = 0; i < 2; i++) {
    const local = fmtParts(new Date(at), timeZone);
    const [ly, lm, ld] = parse(local.date);
    const shown = Date.UTC(ly, lm - 1, ld, local.hour, local.minute);
    at -= shown - guess;
  }
  return new Date(at);
}
