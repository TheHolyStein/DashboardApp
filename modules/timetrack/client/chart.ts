import type { Overview } from '../manifest.js';

/** One point per day: total tracked hours (all projects), at noon UTC of the day. */
export function totalPoints(days: Overview['days']): Array<[number, number]> {
  return days.map((d): [number, number] => {
    const ms = Object.values(d.ms).reduce((a, b) => a + b, 0);
    return [Date.parse(`${d.date}T12:00:00Z`) / 1000, Math.round((ms / 3_600_000) * 100) / 100];
  });
}

/** Tracked ms per project over all given days, largest first; zero totals are left out. */
export function projectTotals(days: Overview['days']): Array<{ id: string; ms: number }> {
  const totals = new Map<string, number>();
  for (const d of days) for (const [id, ms] of Object.entries(d.ms)) totals.set(id, (totals.get(id) ?? 0) + ms);
  return [...totals.entries()]
    .filter(([, ms]) => ms > 0)
    .map(([id, ms]) => ({ id, ms }))
    .sort((a, b) => b.ms - a.ms || a.id.localeCompare(b.id));
}
