import { describe, expect, test } from 'vitest';
import { guessCategory, mergeNeeds, normalizeName, normalizeUnit, parseIngredient, scale } from '../src/food/index.js';

describe('parseIngredient', () => {
  test('metric with German name', () => {
    expect(parseIngredient('200 g Mehl')).toMatchObject({ qty: 200, unit: 'g', name: 'Mehl', note: null });
  });
  test('mixed number with unicode fraction', () => {
    expect(parseIngredient('1 ½ cups milk')).toMatchObject({ qty: 1.5, unit: 'cup', name: 'milk' });
  });
  test('range and note', () => {
    expect(parseIngredient('2–3 cloves garlic, minced')).toMatchObject({ qty: 2, qtyMax: 3, unit: 'clove', name: 'garlic', note: 'minced' });
  });
  test('unquantified', () => {
    expect(parseIngredient('Salt to taste')).toMatchObject({ qty: null, unit: null, name: 'Salt to taste' });
  });
  test('German tablespoon, decimal comma, slash fraction, "to" range, parentheses', () => {
    expect(parseIngredient('2 EL Olivenöl').unit).toBe('tbsp');
    expect(parseIngredient('1,5 l Wasser')).toMatchObject({ qty: 1.5, unit: 'l' });
    expect(parseIngredient('1/2 tsp salt')).toMatchObject({ qty: 0.5, unit: 'tsp' });
    expect(parseIngredient('2 to 3 eggs')).toMatchObject({ qty: 2, qtyMax: 3, unit: null, name: 'eggs' });
    expect(parseIngredient('3 tomatoes (ripe)')).toMatchObject({ qty: 3, name: 'tomatoes', note: 'ripe' });
    expect(parseIngredient('⅓ cup sugar').qty).toBeCloseTo(0.33, 2);
  });
  test('keeps raw', () => {
    expect(parseIngredient('  1 Prise Salz ').raw).toBe('1 Prise Salz');
  });
});

describe('units, scale, names, categories', () => {
  test('normalizeUnit aliases', () => {
    expect(normalizeUnit('Stück')).toBe('piece');
    expect(normalizeUnit('TL')).toBe('tsp');
    expect(normalizeUnit('Kilogramm')).toBe('kg');
    expect(normalizeUnit('tin')).toBe('can');
    expect(normalizeUnit('xyz')).toBeNull();
  });
  test('scale', () => {
    expect(scale(null, 2)).toBeNull();
    expect(scale(1.5, 4 / 3)).toBe(2);
  });
  test('normalizeName plurals', () => {
    expect(normalizeName('  Tomatoes ')).toBe('tomato');
    expect(normalizeName('Eier')).toBe('ei');
    expect(normalizeName('Zwiebeln')).toBe('zwiebel');
    expect(normalizeName('Kartoffeln')).toBe('kartoffel');
    expect(normalizeName('eggs')).toBe('egg');
  });
  test('guessCategory', () => {
    expect(guessCategory('Tomaten')).toBe('produce');
    expect(guessCategory('milk')).toBe('dairy');
    expect(guessCategory('unobtainium')).toBe('other');
  });
});

describe('mergeNeeds', () => {
  const row = (name: string, qty: number | null, unit: 'g' | 'kg' | 'ml' | null, qtyMax: number | null = null) => ({ name, qty, qtyMax, unit });
  test('sums and promotes to kg', () => {
    const out = mergeNeeds([row('Flour', 600, 'g'), row('flour', 500, 'g')]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ qty: 1.1, unit: 'kg', key: 'flour|mass' });
    expect(out[0]?.parts).toHaveLength(2);
  });
  test('null qty stays separate from quantified', () => {
    const out = mergeNeeds([row('Salt', null, null), row('salt', 5, 'g')]);
    expect(out).toHaveLength(2);
    expect(out.find((o) => o.qty === null)).toBeDefined();
  });
  test('all-null merge keeps null', () => {
    const out = mergeNeeds([row('Salt', null, null), row('salt', null, null)]);
    expect(out).toHaveLength(1);
    expect(out[0]?.qty).toBeNull();
  });
  test('decimal sums do not leave a spurious range', () => {
    const out = mergeNeeds([row('sugar', 1.1, 'g'), row('sugar', 2.2, 'g')]);
    expect(out[0]).toMatchObject({ qty: 3.3, qtyMax: null });
  });
  test('different unit families do not merge; ranges sum both ends', () => {
    expect(mergeNeeds([row('milk', 1, 'ml'), row('milk', 2, 'g')])).toHaveLength(2);
    const out = mergeNeeds([row('egg', 2, null, 3), row('eggs', 1, null)]);
    expect(out[0]).toMatchObject({ qty: 3, qtyMax: 4 });
  });
});
