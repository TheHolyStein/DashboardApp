const DAY_MS = 86_400_000;

const fmt = (date: Date, timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });

export type Local = { day: string; minutes: number; weekday: number };

/** Local calendar day, minutes since midnight and weekday (1 = Monday .. 7 = Sunday) of `date`; unknown zone -> UTC. */
export function localParts(date: Date, timeZone: string): Local {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = fmt(date, timeZone).formatToParts(date);
  } catch {
    parts = fmt(date, 'UTC').formatToParts(date);
  }
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  return {
    day: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    weekday,
  };
}

export function localDay(date: Date, timeZone: string): string {
  return localParts(date, timeZone).day;
}

/** The day before `day` (YYYY-MM-DD). */
export function prevDay(day: string): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** Monday of the week containing `day`, given its weekday (1..7). */
export function weekStart(day: string, weekday: number): string {
  return new Date(Date.parse(`${day}T00:00:00.000Z`) - (weekday - 1) * DAY_MS).toISOString().slice(0, 10);
}

/** Consecutive days with a session, ending today, or yesterday when today has none yet. */
export function streakOf(days: ReadonlySet<string>, today: string): number {
  let cursor = days.has(today) ? today : prevDay(today);
  let n = 0;
  while (days.has(cursor)) {
    n += 1;
    cursor = prevDay(cursor);
  }
  return n;
}

/** Slot index of `minutes` inside the reminder window, or null outside it / on a weekend. */
export function reminderSlot(
  local: Local,
  s: { reminderEveryMin: number; reminderStartHour: number; reminderEndHour: number; reminderWeekdaysOnly: boolean },
): { index: number; offsetMin: number } | null {
  if (s.reminderWeekdaysOnly && local.weekday > 5) return null;
  const start = s.reminderStartHour * 60;
  const end = s.reminderEndHour * 60;
  if (local.minutes < start || local.minutes >= end) return null;
  const rel = local.minutes - start;
  return { index: Math.floor(rel / s.reminderEveryMin), offsetMin: rel % s.reminderEveryMin };
}
