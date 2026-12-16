export type Status = { kind: 'overdue'; n: number } | { kind: 'today' } | { kind: 'later'; n: number };

/** `days` = days until due (negative = overdue). */
export function statusOf(days: number): Status {
  if (days < 0) return { kind: 'overdue', n: -days };
  if (days === 0) return { kind: 'today' };
  return { kind: 'later', n: days };
}
