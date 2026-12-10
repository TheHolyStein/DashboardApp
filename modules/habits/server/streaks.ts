/** Every weekday scheduled. Bit i is the weekday with Monday-based index i (bit 0 = Monday, bit 6 = Sunday). */
export const ALL_DAYS = 0b1111111;

const DAY_MS = 86_400_000;

/** Calendar arithmetic on `YYYY-MM-DD` text, in UTC, so no zone or DST rule can shift a day. */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

/** Monday-based weekday index of a `YYYY-MM-DD` date: 0 = Monday .. 6 = Sunday. */
export function weekdayIndex(date: string): number {
  return (new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay() + 6) % 7;
}

export function isScheduled(daysMask: number, date: string): boolean {
  return (daysMask & (1 << weekdayIndex(date))) !== 0;
}

/**
 * Current and best streak in scheduled days. `checks` holds the done dates (`YYYY-MM-DD`, the user's local dates).
 * Unscheduled weekdays neither break nor extend a streak. Today, when not yet done, does not break it either: the
 * current streak then ends yesterday.
 */
export function streak(checks: Set<string>, daysMask: number, today: string): { current: number; best: number } {
  let first: string | null = null;
  for (const d of checks) if (d <= today && (first === null || d < first)) first = d;
  if (first === null) return { current: 0, best: 0 };

  let run = 0;
  let best = 0;
  for (let d = first; d <= today; d = addDays(d, 1)) {
    if (!isScheduled(daysMask, d)) continue;
    if (checks.has(d)) {
      run += 1;
      if (run > best) best = run;
    } else if (d !== today) {
      run = 0;
    }
  }
  return { current: run, best };
}
