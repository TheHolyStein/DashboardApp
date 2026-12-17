import { PROMPT_COUNT } from '../manifest.js';
import { addDays, dayDiff } from './dates.js';

/** The prompt of a local day: days since 1970-01-01 modulo the list length, so every device and user agree. */
export function promptIndex(date: string): number {
  const n = dayDiff(date, '1970-01-01');
  return ((n % PROMPT_COUNT) + PROMPT_COUNT) % PROMPT_COUNT;
}

/**
 * Writing streak over the days that have an entry. Today not written yet does not break it: the run then ends
 * yesterday. `best` is the longest run in the whole history.
 */
export function writingStreak(days: ReadonlySet<string>, today: string): { current: number; best: number } {
  let current = 0;
  let d = days.has(today) ? today : addDays(today, -1);
  while (days.has(d)) {
    current++;
    d = addDays(d, -1);
  }
  const sorted = [...days].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const day of sorted) {
    run = prev !== null && dayDiff(day, prev) === 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = day;
  }
  return { current, best };
}
