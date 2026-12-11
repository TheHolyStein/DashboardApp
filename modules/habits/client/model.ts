import type { HabitList, Snapshot } from '../manifest.js';

/**
 * Keeps the newer of two snapshots: a new server epoch always wins (a restart), within one epoch the one with the
 * greater or equal rev. A late or reordered push therefore never overwrites newer data.
 */
export function newer(held: Snapshot | undefined, next: Snapshot): Snapshot {
  if (!held || held.epoch !== next.epoch) return next;
  return next.rev >= held.rev ? next : held;
}

/** The snapshot a caller-scoped list implies: the same owner's live habits at the list's stamp. */
export function toSnapshot(list: HabitList): Snapshot {
  return {
    epoch: list.epoch,
    rev: list.rev,
    date: list.date,
    habits: list.habits
      .filter((h) => !h.archived)
      .map(({ id, title, icon, doneToday, scheduledToday, current }) => ({ id, title, icon, doneToday, scheduledToday, current })),
  };
}

/** Short weekday name for a `YYYY-MM-DD` calendar date. The date is a label, so it is read in UTC: no zone shifts it. */
export function weekdayLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

/** `YYYY-MM-DD` dates of the `count` days ending at `date`, oldest first. */
export function lastDays(date: string, count: number): string[] {
  const out: string[] = [];
  const end = Date.parse(`${date}T00:00:00Z`);
  for (let i = count - 1; i >= 0; i--) out.push(new Date(end - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}

/** Monday 2026-01-05 .. Sunday 2026-01-11: a week whose labels give Monday-first weekday names. */
export const WEEK_LABEL_DATES = ['2026-01-05', '2026-01-06', '2026-01-07', '2026-01-08', '2026-01-09', '2026-01-10', '2026-01-11'] as const;
