import { describe, expect, it } from 'vitest';
import { balancesOf, settleUp, splitAmount } from '../server/split.js';

const sum = (xs: Array<{ cents: number }>) => xs.reduce((a, b) => a + b.cents, 0);

describe('splitAmount', () => {
  it('equal split gives the remainder to the first participants', () => {
    expect(splitAmount(100, ['a', 'b', 'c']).map((p) => p.cents)).toEqual([34, 33, 33]);
    expect(splitAmount(101, ['a', 'b', 'c']).map((p) => p.cents)).toEqual([34, 34, 33]);
  });
  it('shares split by weight and add up', () => {
    const parts = splitAmount(1000, ['a', 'b'], [1, 2]);
    expect(parts.map((p) => p.cents)).toEqual([333, 667]);
    expect(splitAmount(1, ['a', 'b', 'c'], [1, 1, 1]).map((p) => p.cents)).toEqual([1, 0, 0]);
  });
  it('always sums exactly', () => {
    for (let amount = 0; amount < 200; amount += 7) {
      for (const w of [[1, 1, 1], [1, 2, 3], [5, 1], [7]]) {
        const ids = w.map((_, i) => `u${i}`);
        expect(sum(splitAmount(amount, ids, w))).toBe(amount);
      }
    }
  });
  it('empty participants gives nothing', () => {
    expect(splitAmount(100, [])).toEqual([]);
  });
});

describe('balances and settle up', () => {
  it('payer is owed the others shares; settlements count', () => {
    const b = balancesOf([{ amount: 3000, payer: 'a', participants: ['a', 'b', 'c'], shares: null }], []);
    expect([...b]).toEqual([['a', 2000], ['b', -1000], ['c', -1000]]);
    const after = balancesOf([{ amount: 3000, payer: 'a', participants: ['a', 'b', 'c'], shares: null }], [{ from: 'b', to: 'a', amount: 1000 }]);
    expect(after.get('b')).toBe(0);
    expect(after.get('a')).toBe(1000);
  });
  it('balances sum to zero', () => {
    const b = balancesOf([{ amount: 1001, payer: 'a', participants: ['a', 'b', 'c'], shares: [1, 2, 3] }], [{ from: 'c', to: 'b', amount: 5 }]);
    expect([...b.values()].reduce((x, y) => x + y, 0)).toBe(0);
  });
  it('greedy: largest debtor pays largest creditor', () => {
    const t = settleUp(new Map([['a', 700], ['b', 300], ['c', -600], ['d', -400]]));
    expect(t).toEqual([
      { from: 'c', to: 'a', amount: 600 },
      { from: 'd', to: 'b', amount: 300 },
      { from: 'd', to: 'a', amount: 100 },
    ]);
  });
  it('nothing to settle when square', () => {
    expect(settleUp(new Map([['a', 0], ['b', 0]]))).toEqual([]);
  });
  it('applying the transfers zeroes everyone', () => {
    const b = new Map([['a', 1234], ['b', -234], ['c', -500], ['d', -500]]);
    const t = settleUp(b);
    for (const x of t) {
      b.set(x.from, (b.get(x.from) ?? 0) + x.amount);
      b.set(x.to, (b.get(x.to) ?? 0) - x.amount);
    }
    expect([...b.values()]).toEqual([0, 0, 0, 0]);
  });
});
