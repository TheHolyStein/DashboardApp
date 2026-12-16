import { describe, expect, it } from 'vitest';
import { planMove, shift } from '../server/moves.js';
import { localMidnightUtc, validDate } from '../server/dates.js';

describe('planMove', () => {
  const order = [['a', 'b'], ['c'], []];
  it('moves right at the same row, clamped to the end', () => {
    expect(planMove(order, 'b', 'right')).toEqual({ order: [['a'], ['c', 'b'], []], toColumn: 1, toIndex: 1 });
  });
  it('moves left', () => {
    expect(planMove(order, 'c', 'left')).toEqual({ order: [['c', 'a', 'b'], [], []], toColumn: 0, toIndex: 0 });
  });
  it('swaps up and down and stops at the edges', () => {
    expect(planMove(order, 'b', 'up')?.order[0]).toEqual(['b', 'a']);
    expect(planMove(order, 'a', 'down')?.order[0]).toEqual(['b', 'a']);
    expect(planMove(order, 'a', 'up')).toBeNull();
    expect(planMove(order, 'b', 'down')).toBeNull();
    expect(planMove(order, 'a', 'left')).toBeNull();
    expect(planMove(order, 'c', 'right')?.toColumn).toBe(2);
    expect(planMove(order, 'zz', 'right')).toBeNull();
  });
  it('shift swaps neighbours', () => {
    expect(shift(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(shift(['a', 'b'], 'b', 1)).toBeNull();
  });
});

describe('dates', () => {
  it('validates calendar dates', () => {
    expect(validDate('2026-12-12')).toBe(true);
    expect(validDate('2026-02-30')).toBe(false);
    expect(validDate('12.12.2026')).toBe(false);
  });
  it('local midnight honours the zone, including DST', () => {
    expect(new Date(localMidnightUtc('2026-12-12', 'UTC')).toISOString()).toBe('2026-12-12T00:00:00.000Z');
    expect(new Date(localMidnightUtc('2026-12-12', 'Europe/Berlin')).toISOString()).toBe('2026-12-11T23:00:00.000Z');
    expect(new Date(localMidnightUtc('2026-07-01', 'Europe/Berlin')).toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(new Date(localMidnightUtc('2026-12-12', 'Asia/Kolkata')).toISOString()).toBe('2026-12-11T18:30:00.000Z');
    expect(new Date(localMidnightUtc('2026-12-12', 'Nope/Zone')).toISOString()).toBe('2026-12-12T00:00:00.000Z');
  });
});
