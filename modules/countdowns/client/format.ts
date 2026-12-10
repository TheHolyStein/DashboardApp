import type { Translate } from '@dash/contract';

/** A calendar date `YYYY-MM-DD` is no instant: it is formatted at noon UTC, so no zone can shift it to another day. */
export function formatDay(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${date}T12:00:00Z`),
  );
}

/** The number for "in N days", or null when the item is today (words are chosen by the caller through t()). */
export function countdownWords(days: number, t: Translate): { label: string; count: number | null } {
  if (days === 0) return { label: t('m.countdowns.today', 'Today'), count: null };
  if (days === 1) return { label: t('m.countdowns.tomorrow', 'Tomorrow'), count: null };
  return { label: t('m.countdowns.days', 'days'), count: days };
}

/** A new server epoch (a restart) always wins, even with a lower rev; within one epoch only `rev >=` is applied. */
export function newer<T extends { epoch: string; rev: number }>(held: T | null | undefined, incoming: T): T {
  if (!held || incoming.epoch !== held.epoch || incoming.rev >= held.rev) return incoming;
  return held;
}
