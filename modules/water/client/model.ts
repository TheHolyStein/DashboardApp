import type { Overview, Snapshot } from '../manifest.js';

/** Keeps the newer of two snapshots: a new epoch always wins, within one epoch the greater or equal rev. */
export function newer(held: Snapshot | undefined, next: Snapshot): Snapshot {
  if (!held || held.epoch !== next.epoch) return next;
  return next.rev >= held.rev ? next : held;
}

/** The snapshot an overview implies (the tile's slice of it). */
export function toSnapshot(o: Overview): Snapshot {
  const { epoch, rev, date, goalMl, totalMl, sizes, streak, canUndo, days } = o;
  return { epoch, rev, date, goalMl, totalMl, sizes, streak, canUndo, days };
}

/** Progress toward the goal, clamped to 0..1. */
export function fraction(totalMl: number, goalMl: number): number {
  return goalMl > 0 ? Math.min(1, Math.max(0, totalMl / goalMl)) : 0;
}

/** Short weekday name for a `YYYY-MM-DD` calendar date, read in UTC so no zone shifts it. */
export function weekdayLabel(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

/** Millilitres as "250 ml" in the locale. */
export function formatMl(ml: number, locale: string): string {
  return `${new Intl.NumberFormat(locale).format(ml)} ml`;
}

/** Parses "150, 250 500" into 1..5 whole-ml sizes (10..2000), or null when any part is invalid. */
export function parseSizes(text: string): number[] | null {
  const parts = text.split(/[\s,;]+/).filter((p) => p !== '');
  if (parts.length < 1 || parts.length > 5) return null;
  const out: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    const n = Number(p);
    if (n < 10 || n > 2000) return null;
    out.push(n);
  }
  return out;
}
