import { describe, expect, it } from 'vitest';
import { expectedMl, isAwake, isBehind, slotOf } from '../server/pace.js';
import { streak } from '../server/streak.js';
import { addDays, localDate, localMinutes } from '../server/dates.js';

const w = { wakeMin: 8 * 60, sleepMin: 22 * 60 };

describe('pace', () => {
  it('is linear between wake and sleep', () => {
    expect(expectedMl(2100, w, 7 * 60)).toBe(0);
    expect(expectedMl(2100, w, 15 * 60)).toBe(1050);
    expect(expectedMl(2100, w, 23 * 60)).toBe(2100);
  });
  it('behind means more than one glass short', () => {
    expect(isBehind(799, 2100, w, 15 * 60)).toBe(true);
    expect(isBehind(800, 2100, w, 15 * 60)).toBe(false); // exactly one glass short
    expect(isBehind(0, 2100, w, 15 * 60)).toBe(true);
  });
  it('awake window and slots', () => {
    expect(isAwake(w, 8 * 60)).toBe(true);
    expect(isAwake(w, 22 * 60)).toBe(false);
    expect(slotOf(w, 8 * 60 + 100, 90)).toBe(1);
  });
});

describe('streak', () => {
  const totals = new Map([['2026-12-09', 2000], ['2026-12-10', 2500], ['2026-12-11', 2000]]);
  it('counts back from yesterday while today is open', () => {
    expect(streak(totals, 2000, '2026-12-12')).toBe(3);
  });
  it('includes today when met', () => {
    expect(streak(new Map([...totals, ['2026-12-12', 2000]]), 2000, '2026-12-12')).toBe(4);
  });
  it('breaks on a missed day', () => {
    expect(streak(new Map([['2026-12-09', 2000], ['2026-12-10', 100], ['2026-12-11', 2000]]), 2000, '2026-12-12')).toBe(1);
  });
});

describe('dates', () => {
  it('local date and minutes follow the zone', () => {
    const at = new Date('2026-12-12T23:30:00Z');
    expect(localDate(at, 'Europe/Berlin')).toBe('2026-12-13');
    expect(localMinutes(at, 'Europe/Berlin')).toBe(30);
    expect(localDate(at, 'Nope/Zone')).toBe('2026-12-12');
  });
  it('addDays crosses DST and month ends', () => {
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});
