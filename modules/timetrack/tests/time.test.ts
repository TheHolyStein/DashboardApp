import { describe, expect, it } from 'vitest';
import { csvCell } from '../server/csv.js';
import { dayStart, isoWeekStart, localDay, localToUtc, splitByDay, toLocalInput } from '../server/time.js';

describe('time helpers', () => {
  it('converts wall time to UTC across DST (Europe/Berlin)', () => {
    expect(new Date(localToUtc('2026-01-07T08:00', 'Europe/Berlin')).toISOString()).toBe('2026-01-07T07:00:00.000Z');
    expect(new Date(localToUtc('2026-07-07T08:00', 'Europe/Berlin')).toISOString()).toBe('2026-07-07T06:00:00.000Z');
    expect(toLocalInput(Date.parse('2026-07-07T06:00:00Z'), 'Europe/Berlin')).toBe('2026-07-07T08:00');
    expect(localDay(Date.parse('2026-01-06T23:30:00Z'), 'Europe/Berlin')).toBe('2026-01-07');
    expect(localDay(Date.parse('2026-01-06T23:30:00Z'), 'Not/AZone')).toBe('2026-01-06');
  });
  it('ISO week starts on Monday', () => {
    expect(isoWeekStart('2026-01-07')).toBe('2026-01-05');
    expect(isoWeekStart('2026-01-04')).toBe('2025-12-29');
    expect(isoWeekStart('2026-01-05')).toBe('2026-01-05');
  });
  it('splits a span over the DST change day', () => {
    const tz = 'Europe/Berlin'; // 29 Mar 2026 has 23 hours
    const parts = splitByDay(dayStart('2026-03-28', tz), dayStart('2026-03-30', tz), tz);
    expect(parts.map((p) => [p.day, p.ms / 3_600_000])).toEqual([
      ['2026-03-28', 24],
      ['2026-03-29', 23],
    ]);
  });
});

describe('csvCell', () => {
  it('guards formulas and quotes', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('-x')).toBe("'-x");
    expect(csvCell('@a')).toBe("'@a");
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('q"q')).toBe('"q""q"');
    expect(csvCell(-5)).toBe('-5');
  });
});
