import { describe, expect, it } from 'vitest';
import { dayDiff, isDate, localDate, paceOf } from '../server/pace.js';

const base = { target: 100, start: '2026-01-01', deadline: '2026-01-11' };

describe('paceOf', () => {
  it('expects a linear share by today', () => {
    expect(paceOf({ ...base, progress: 60, today: '2026-01-06' })).toEqual({ percent: 60, expected: 50, delta: 10, done: false });
    expect(paceOf({ ...base, progress: 30, today: '2026-01-06' }).delta).toBe(-20);
  });
  it('expects nothing before the start and everything from the deadline on', () => {
    expect(paceOf({ ...base, progress: 0, today: '2025-12-20' }).expected).toBe(0);
    expect(paceOf({ ...base, progress: 0, today: '2026-02-01' }).expected).toBe(100);
  });
  it('a one-day goal expects everything on that day', () => {
    const g = { target: 10, progress: 4, start: '2026-03-01', deadline: '2026-03-01' };
    expect(paceOf({ ...g, today: '2026-02-28' }).expected).toBe(0);
    expect(paceOf({ ...g, today: '2026-03-01' }).expected).toBe(10);
  });
  it('is done at or over the target and percent may exceed 100', () => {
    expect(paceOf({ ...base, progress: 100, today: '2026-01-02' }).done).toBe(true);
    expect(paceOf({ ...base, progress: 120, today: '2026-01-02' }).percent).toBe(120);
  });
  it('rounds floating point noise', () => {
    expect(paceOf({ target: 1, progress: 0.3, start: '2026-01-01', deadline: '2026-01-04', today: '2026-01-02' }).delta).toBe(-0.03);
  });
});

describe('dates', () => {
  it('computes local dates in a zone and DST-safe day differences', () => {
    expect(localDate(new Date('2026-11-18T23:30:00Z'), 'Europe/Berlin')).toBe('2026-11-19');
    expect(localDate(new Date('2026-11-18T23:30:00Z'), 'Nope/Zone')).toBe('2026-11-18');
    expect(dayDiff('2026-03-30', '2026-03-28')).toBe(2);
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
  });
});
