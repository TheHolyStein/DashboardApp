import { describe, expect, it } from 'vitest';
import { nutritionTotals } from '../client/nutrition.js';

const full = { kcal: 500, proteinG: 20, carbsG: 60, fatG: 10 };
describe('nutritionTotals', () => {
  it('multiplies per-serving values by servings and sums per day and week', () => {
    const { days, week } = nutritionTotals([
      { date: '2026-12-14', servings: 2, nutrition: full },
      { date: '2026-12-14', servings: 1, nutrition: { kcal: 100, proteinG: 1, carbsG: 2, fatG: 3 } },
      { date: '2026-12-15', servings: 3, nutrition: full },
    ]);
    expect(days.get('2026-12-14')).toMatchObject({ kcal: 1100, proteinG: 41, carbsG: 122, fatG: 23, meals: 2, partial: false });
    expect(days.get('2026-12-15')).toMatchObject({ kcal: 1500, proteinG: 60 });
    expect(week).toMatchObject({ kcal: 2600, meals: 3, partial: false });
    expect(days.has('2026-12-16')).toBe(false);
  });

  it('marks a day and the week partial when a meal lacks nutrition, other days stay complete', () => {
    const { days, week } = nutritionTotals([
      { date: '2026-12-14', servings: 2, nutrition: full },
      { date: '2026-12-14', servings: 2, nutrition: null },
      { date: '2026-12-15', servings: 1, nutrition: { kcal: 200 } },
      { date: '2026-12-16', servings: 1, nutrition: full },
    ]);
    expect(days.get('2026-12-14')).toMatchObject({ kcal: 1000, partial: true });
    expect(days.get('2026-12-15')).toMatchObject({ kcal: 200, proteinG: 0, partial: true });
    expect(days.get('2026-12-16')?.partial).toBe(false);
    expect(week.partial).toBe(true);
  });

  it('counts leftovers on the day they are eaten', () => {
    const { days } = nutritionTotals([
      { date: '2026-12-14', servings: 2, nutrition: full },
      { date: '2026-12-15', servings: 2, nutrition: full }, // the leftover entry of the meal above
    ]);
    expect(days.get('2026-12-15')?.kcal).toBe(1000);
  });
});
