export const DAY_MS = 86_400_000;

const utcMidnight = (date: string): number => Date.parse(`${date}T00:00:00Z`);

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`); negative when `to` is earlier. */
export function dayDiff(to: string, from: string): number {
  return Math.round((utcMidnight(to) - utcMidnight(from)) / DAY_MS);
}

/** True for a real `YYYY-MM-DD` calendar date. */
export function isDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  return check.getUTCMonth() === mo - 1 && check.getUTCDate() === d;
}

/** `YYYY-MM-DD` of the day `at` falls on in `timeZone`; an unknown zone reads as UTC. */
export function localDate(at: Date, timeZone: string): string {
  const options: Intl.DateTimeFormatOptions = { year: 'numeric', month: '2-digit', day: '2-digit' };
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-US', { ...options, timeZone });
  } catch {
    fmt = new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' });
  }
  const parts = fmt.formatToParts(at);
  const part = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Rounds to 2 decimals and removes -0. */
export const round2 = (n: number): number => Math.round(n * 100) / 100 + 0;

export type Pace = { percent: number; expected: number; delta: number; done: boolean };

/**
 * Linear pace: the expected amount grows evenly from `start` (0) to `deadline` (target). Before the start it is 0, from
 * the deadline on it is the whole target. A one-day goal (start == deadline) expects everything on that day.
 */
export function paceOf(g: { target: number; progress: number; start: string; deadline: string; today: string }): Pace {
  const span = dayDiff(g.deadline, g.start);
  const elapsed = dayDiff(g.today, g.start);
  let fraction: number;
  if (span <= 0) fraction = elapsed >= 0 ? 1 : 0;
  else fraction = Math.min(1, Math.max(0, elapsed / span));
  const expected = round2(g.target * fraction);
  const progress = round2(g.progress);
  return {
    percent: g.target > 0 ? Math.round((progress / g.target) * 100) : 0,
    expected,
    delta: round2(progress - expected),
    done: progress >= g.target,
  };
}
