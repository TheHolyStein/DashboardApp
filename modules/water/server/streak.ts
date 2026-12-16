import { addDays } from './dates.js';

/**
 * Consecutive days with at least `goalMl` drunk, ending today. Today not (yet) meeting the goal does not break the
 * streak: it then ends yesterday. A goal of 0 or less never counts.
 */
export function streak(totals: ReadonlyMap<string, number>, goalMl: number, today: string): number {
  if (goalMl <= 0) return 0;
  const met = (d: string): boolean => (totals.get(d) ?? 0) >= goalMl;
  let day = met(today) ? today : addDays(today, -1);
  let count = 0;
  while (met(day)) {
    count++;
    day = addDays(day, -1);
  }
  return count;
}
