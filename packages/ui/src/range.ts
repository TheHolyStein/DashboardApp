export type RangePreset = 'today' | 'thisWeek' | 'nextWeek' | 'thisMonth' | 'custom';

export type ResolvedRange = {
  /** UTC ISO start (inclusive). */
  from: string;
  /** UTC ISO end (exclusive). */
  to: string;
  /** Local `YYYY-MM-DD`, inclusive. */
  fromDate: string;
  toDate: string;
  /** False when a custom range was unusable (end before start, unparsable, longer than `MAX_CUSTOM_DAYS`); the range is then this week. */
  valid: boolean;
};

/** The longest custom range, in days (inclusive). */
export const MAX_CUSTOM_DAYS = 366;

type Ymd = { y: number; m: number; d: number };

const DAY = 86_400_000;

function partsIn(ms: number, timeZone: string): Record<string, number> {
  const out: Record<string, number> = {};
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  });
  for (const p of fmt.formatToParts(new Date(ms))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

function offsetMs(ms: number, timeZone: string): number {
  const p = partsIn(ms, timeZone);
  const local = Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second);
  return local - Math.floor(ms / 1000) * 1000;
}

/** UTC instant of local midnight at the start of the given civil date. */
function startOfDay({ y, m, d }: Ymd, timeZone: string): number {
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMs(guess, timeZone);
  t = guess - offsetMs(t, timeZone); // second pass settles dates next to a DST change
  return t;
}

function addDays({ y, m, d }: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

const fmt = ({ y, m, d }: Ymd): string => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

function parse(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}

const daysOf = ({ y, m, d }: Ymd): number => Date.UTC(y, m - 1, d) / DAY;

/** True when `from`/`to` are real `YYYY-MM-DD` dates, `to` is not before `from` and the span is at most `MAX_CUSTOM_DAYS`. */
export function validateCustomRange(custom: { from: string; to: string } | undefined): boolean {
  const f = custom && parse(custom.from);
  const l = custom && parse(custom.to);
  if (!f || !l) return false;
  if (fmt(f) !== custom.from || fmt(l) !== custom.to) return false; // 2026-02-30 rolls over
  if (new Date(Date.UTC(f.y, f.m - 1, f.d)).getUTCMonth() !== f.m - 1 || new Date(Date.UTC(l.y, l.m - 1, l.d)).getUTCMonth() !== l.m - 1) return false;
  const span = daysOf(l) - daysOf(f);
  return span >= 0 && span < MAX_CUSTOM_DAYS;
}

/** Resolve a preset to a UTC half-open interval plus the inclusive local dates, in the user's time zone. */
export function resolveRange(
  preset: RangePreset,
  now: Date,
  timeZone: string,
  weekStart: 0 | 1,
  custom?: { from: string; to: string },
): ResolvedRange {
  const p = partsIn(now.getTime(), timeZone);
  const today: Ymd = { y: p.year!, m: p.month!, d: p.day! };
  let first = today;
  let last = today;
  let valid = true;
  if (preset === 'custom' && !validateCustomRange(custom)) {
    valid = false;
    preset = 'thisWeek';
  }
  if (preset === 'thisWeek' || preset === 'nextWeek') {
    const dow = new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay();
    first = addDays(today, -((dow - weekStart + 7) % 7) + (preset === 'nextWeek' ? 7 : 0));
    last = addDays(first, 6);
  } else if (preset === 'thisMonth') {
    first = { y: today.y, m: today.m, d: 1 };
    last = addDays({ y: today.y, m: today.m + 1, d: 1 }, -1);
  } else if (preset === 'custom') {
    first = parse(custom!.from)!;
    last = parse(custom!.to)!;
  }
  return {
    from: new Date(startOfDay(first, timeZone)).toISOString(),
    to: new Date(startOfDay(addDays(last, 1), timeZone)).toISOString(),
    fromDate: fmt(first),
    toDate: fmt(last),
    valid,
  };
}
