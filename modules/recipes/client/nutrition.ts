import type { Nutrition, PlanEntry } from './store.svelte.js';

export interface Totals { kcal: number; proteinG: number; carbsG: number; fatG: number; meals: number; partial: boolean }
export const FIELDS = ['kcal', 'proteinG', 'carbsG', 'fatG'] as const;

const empty = (): Totals => ({ kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, meals: 0, partial: false });

/** Adds `entry` (stated nutrition per serving x servings eaten) to `t`. A meal lacking any of the four values marks the total partial. */
function add(t: Totals, entry: Pick<PlanEntry, 'servings'> & { nutrition?: Nutrition | null }): void {
  t.meals++;
  const n = entry.nutrition;
  for (const f of FIELDS) {
    const v = n?.[f];
    if (typeof v === 'number' && Number.isFinite(v)) t[f] += v * entry.servings;
    else t.partial = true;
  }
}

/** Totals per day (leftovers count on the day they are eaten) and for the whole range; days without meals are absent from `days`. */
export function nutritionTotals(entries: ReadonlyArray<Pick<PlanEntry, 'date' | 'servings'> & { nutrition?: Nutrition | null }>): { days: Map<string, Totals>; week: Totals } {
  const days = new Map<string, Totals>();
  const week = empty();
  for (const e of entries) {
    let d = days.get(e.date);
    if (!d) days.set(e.date, (d = empty()));
    add(d, e);
    add(week, e);
  }
  return { days, week };
}
