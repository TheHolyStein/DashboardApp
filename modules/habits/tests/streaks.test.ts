import { describe, expect, it } from 'vitest';
import { streak, ALL_DAYS, isScheduled, addDays } from '../server/streaks.js';
import { localDate, dayDiff, isDate } from '../server/dates.js';

// Weekdays in 2026: 2026-11-16 is a Monday, 2026-11-18 a Wednesday, 2026-11-21 a Saturday.
const MON_TO_FRI = 0b0011111; // bit 0 = Monday ... bit 6 = Sunday
const days = (...d: string[]): Set<string> => new Set(d);

describe('streak', () => {
  it('streak counts consecutive scheduled days', () => {
    const checks = days('2026-11-16', '2026-11-17', '2026-11-18');
    expect(streak(checks, ALL_DAYS, '2026-11-18')).toEqual({ current: 3, best: 3 });
  });

  it('unscheduled weekday does not break streak', () => {
    // Weekdays only: Sat 14 and Sun 15 are not scheduled, Fri 13 and Mon 16 are done.
    const checks = days('2026-11-13', '2026-11-16', '2026-11-17');
    expect(streak(checks, MON_TO_FRI, '2026-11-17')).toEqual({ current: 3, best: 3 });
  });

  it('unscheduled weekday does not extend streak', () => {
    // Mon..Fri done, Saturday also done on a weekdays-only habit: the streak is 5, not 6.
    const checks = days('2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21');
    expect(streak(checks, MON_TO_FRI, '2026-11-21')).toEqual({ current: 5, best: 5 });
  });

  it("today not yet done keeps yesterday's streak", () => {
    const checks = days('2026-11-16', '2026-11-17');
    expect(streak(checks, ALL_DAYS, '2026-11-18')).toEqual({ current: 2, best: 2 });
  });

  it('a missed scheduled day ends the current streak but keeps the best', () => {
    const checks = days('2026-11-10', '2026-11-11', '2026-11-12', '2026-11-16', '2026-11-17');
    expect(streak(checks, ALL_DAYS, '2026-11-17')).toEqual({ current: 2, best: 3 });
  });

  it('an empty history has no streak', () => {
    expect(streak(new Set(), ALL_DAYS, '2026-11-18')).toEqual({ current: 0, best: 0 });
  });

  it('a missed day restarts the count from today', () => {
    const checks = days('2026-11-14', '2026-11-18');
    expect(streak(checks, ALL_DAYS, '2026-11-18')).toEqual({ current: 1, best: 1 });
  });

  it('isScheduled uses Monday-based bits', () => {
    expect(isScheduled(MON_TO_FRI, '2026-11-16')).toBe(true); // Monday
    expect(isScheduled(MON_TO_FRI, '2026-11-21')).toBe(false); // Saturday
    expect(isScheduled(0b1000000, '2026-11-22')).toBe(true); // Sunday only
  });

  it('addDays crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('local dates and daylight saving time', () => {
  it('localDate follows the user zone across midnight', () => {
    // 2026-11-18 23:30 in Berlin (CET, UTC+1) is 22:30Z.
    expect(localDate(new Date('2026-11-18T22:30:00Z'), 'Europe/Berlin')).toBe('2026-11-18');
    expect(localDate(new Date('2026-11-18T23:30:00Z'), 'Europe/Berlin')).toBe('2026-11-19');
  });

  it('localDate is right on the spring-forward day (Berlin, 2026-03-29)', () => {
    // CET ends 2026-03-29 01:00Z; CEST starts. 00:30 CET = 23:30Z on 03-28, 01:30 CEST = 23:30Z on 03-28 too.
    expect(localDate(new Date('2026-03-28T23:30:00Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(localDate(new Date('2026-03-29T21:59:00Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(localDate(new Date('2026-03-29T22:00:00Z'), 'Europe/Berlin')).toBe('2026-03-30');
  });

  it('localDate is right on the fall-back day (New York, 2026-11-01)', () => {
    // 2026-11-01 01:30 EDT is 05:30Z; 2026-11-01 23:59 EST is 2026-11-02 04:59Z.
    expect(localDate(new Date('2026-11-01T05:30:00Z'), 'America/New_York')).toBe('2026-11-01');
    expect(localDate(new Date('2026-11-02T04:59:00Z'), 'America/New_York')).toBe('2026-11-01');
    expect(localDate(new Date('2026-11-02T05:01:00Z'), 'America/New_York')).toBe('2026-11-02');
  });

  it('an unknown zone falls back to UTC', () => {
    expect(localDate(new Date('2026-11-18T23:30:00Z'), 'Mars/Olympus')).toBe('2026-11-18');
  });

  it('dayDiff counts calendar days across the spring-forward gap', () => {
    expect(dayDiff('2026-03-30', '2026-03-24')).toBe(6);
    expect(dayDiff('2026-03-30', '2026-03-23')).toBe(7);
    expect(dayDiff('2026-11-02', '2026-10-31')).toBe(2);
  });

  it('isDate accepts only real calendar dates', () => {
    expect(isDate('2026-02-28')).toBe(true);
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2026-13-01')).toBe(false);
    expect(isDate('28.11.2026')).toBe(false);
  });
});
