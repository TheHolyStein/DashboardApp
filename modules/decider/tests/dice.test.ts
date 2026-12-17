import { describe, expect, it } from 'vitest';
import { carryUsed, nextTurn, notationOf, parseDice, rollDice, type Rng } from '../server/dice.js';

const seq = (...values: number[]): Rng => {
  let i = 0;
  return { int: (min, max) => Math.min(Math.max(values[i++ % values.length] as number, min), max - 1) };
};

describe('parseDice', () => {
  it('parses the accepted forms', () => {
    expect(parseDice('2d6')).toEqual({ count: 2, sides: 6, modifier: 0 });
    expect(parseDice('d20')).toEqual({ count: 1, sides: 20, modifier: 0 });
    expect(parseDice('3D8+2')).toEqual({ count: 3, sides: 8, modifier: 2 });
    expect(parseDice(' 20d1000 - 5 ')).toEqual({ count: 20, sides: 1000, modifier: -5 });
  });
  it('rejects everything else', () => {
    for (const bad of ['', 'd', '0d6', '21d6', '2d1', '2d1001', '2d6+', '2d6*2', 'abc', '2d6+1+1', '1.5d6', '-2d6', '2 6']) {
      expect(parseDice(bad), bad).toBeNull();
    }
  });
  it('formats a canonical notation', () => {
    expect(notationOf({ count: 1, sides: 6, modifier: 0 })).toBe('d6');
    expect(notationOf({ count: 2, sides: 6, modifier: -1 })).toBe('2d6-1');
    expect(notationOf({ count: 2, sides: 6, modifier: 3 })).toBe('2d6+3');
  });
});

describe('rollDice', () => {
  it('sums the dice and the modifier', () => {
    expect(rollDice({ count: 2, sides: 6, modifier: 1 }, seq(3, 6))).toEqual({ rolls: [3, 6], total: 10 });
  });
  it('asks the rng for 1..sides inclusive', () => {
    const calls: Array<[number, number]> = [];
    rollDice({ count: 1, sides: 6, modifier: 0 }, { int: (a, b) => (calls.push([a, b]), a) });
    expect(calls).toEqual([[1, 7]]);
  });
});

describe('nextTurn', () => {
  const members = ['A', 'B', 'C'];
  it('never repeats until everyone had a turn, then starts a new cycle', () => {
    let used: string[] = [];
    const seen: string[] = [];
    const rng = seq(0);
    for (let i = 0; i < 3; i++) {
      const t = nextTurn(members, used, rng);
      seen.push(t.who);
      used = t.used;
      expect(t.remaining).toBe(2 - i);
    }
    expect(seen.sort()).toEqual(['A', 'B', 'C']);
    const again = nextTurn(members, used, rng);
    expect(again.used).toEqual([again.who]);
    expect(again.remaining).toBe(2);
  });
  it('picks uniformly among those left and ignores departed members', () => {
    expect(nextTurn(members, ['A', 'Gone'], seq(1)).who).toBe('C');
    expect(nextTurn(members, ['A'], seq(0)).who).toBe('B');
  });
});

describe('carryUsed', () => {
  it('keeps staying names and carries a rename at the same position', () => {
    expect(carryUsed(['A', 'B', 'C'], ['A', 'X', 'C'], ['B'])).toEqual(['X']);
    expect(carryUsed(['A', 'B'], ['A', 'B'], ['A'])).toEqual(['A']);
  });
  it('does not carry when the count changes or the members are only reordered', () => {
    expect(carryUsed(['A', 'B'], ['A', 'B', 'C'], ['B'])).toEqual(['B']);
    expect(carryUsed(['A', 'B'], ['B', 'A'], ['A'])).toEqual(['A']);
    expect(carryUsed(['A', 'B'], ['C'], ['A'])).toEqual([]);
  });
});
