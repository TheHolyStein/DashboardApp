import { describe, expect, it } from 'vitest';
import { addInterval, addMonths, daysBetween, isDate, localDate, localMidnightUtc } from '../server/dates.js';

describe('dates', () => {
  it('validates real calendar days', () => {
    expect(isDate('2028-02-29')).toBe(true);
    expect(isDate('2027-02-29')).toBe(false);
    expect(isDate('2027-2-1')).toBe(false);
  });
  it('clamps month math to the month end', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2027-12-31', 2)).toBe('2028-02-29');
    expect(addInterval('2028-02-29', 1, 'year')).toBe('2029-02-28');
    expect(addInterval('2026-12-16', 6, 'month')).toBe('2027-06-16');
    expect(addInterval('2026-12-30', 2, 'week')).toBe('2027-01-13');
    expect(daysBetween('2026-12-16', '2026-12-20')).toBe(4);
  });
  it('local day and midnight honour the zone; unknown zone is UTC', () => {
    expect(localDate(new Date('2026-12-16T23:30:00Z'), 'Europe/Berlin')).toBe('2026-12-17');
    expect(localDate(new Date('2026-12-16T23:30:00Z'), 'Nope/Zone')).toBe('2026-12-16');
    expect(localMidnightUtc('2026-12-20', 'Europe/Berlin').toISOString()).toBe('2026-12-19T23:00:00.000Z');
    expect(localMidnightUtc('2026-12-20', 'Asia/Kolkata').toISOString()).toBe('2026-12-19T18:30:00.000Z');
  });
});
