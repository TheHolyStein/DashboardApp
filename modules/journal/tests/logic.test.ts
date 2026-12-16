import { describe, expect, it } from 'vitest';
import { PROMPT_COUNT } from '../manifest.js';
import { addDays, dayDiff, isDate, localDate } from '../server/dates.js';
import { promptIndex, writingStreak } from '../server/logic.js';

describe('promptIndex', () => {
  it('is deterministic, in range, and advances one per day with wrap-around', () => {
    expect(promptIndex('1970-01-01')).toBe(0);
    expect(promptIndex('1970-02-10')).toBe(0); // 40 days later
    expect(promptIndex('2026-12-12')).toBe(promptIndex('2026-12-12'));
    expect((promptIndex('2026-12-12') + 1) % PROMPT_COUNT).toBe(promptIndex('2026-12-13'));
    expect(promptIndex('1969-12-31')).toBe(PROMPT_COUNT - 1);
  });
});

describe('writingStreak', () => {
  it('counts back from today or yesterday, best over the history', () => {
    const days = new Set(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-10', '2026-12-11']);
    expect(writingStreak(days, '2026-12-11')).toEqual({ current: 2, best: 4 });
    expect(writingStreak(days, '2026-12-12')).toEqual({ current: 2, best: 4 });
    expect(writingStreak(days, '2026-12-13')).toEqual({ current: 0, best: 4 });
    expect(writingStreak(new Set(), '2026-12-12')).toEqual({ current: 0, best: 0 });
  });
});

describe('dates', () => {
  it('handles month ends, leap days and zones', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(dayDiff('2028-03-01', '2028-02-28')).toBe(2);
    expect(isDate('2026-02-29')).toBe(false);
    expect(isDate('2028-02-29')).toBe(true);
    expect(localDate(new Date('2026-03-29T00:30:00Z'), 'Europe/Berlin')).toBe('2026-03-29');
    expect(localDate(new Date('2026-12-12T23:30:00Z'), 'Not/AZone')).toBe('2026-12-12');
  });
});
