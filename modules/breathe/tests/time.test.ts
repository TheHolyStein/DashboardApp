import { describe, expect, it } from 'vitest';
import { localParts, reminderSlot, streakOf, weekStart } from '../server/time.js';
import { mmss, stepAt, timingOf } from '../client/breathing.js';
import { settings } from '../manifest.js';

describe('time helpers', () => {
  it('local parts honour the zone (day rolls over) and weekday', () => {
    const d = new Date('2026-03-01T23:30:00Z'); // Sunday UTC, Monday 00:30 in Berlin
    expect(localParts(d, 'UTC')).toEqual({ day: '2026-03-01', minutes: 23 * 60 + 30, weekday: 7 });
    expect(localParts(d, 'Europe/Berlin')).toEqual({ day: '2026-03-02', minutes: 30, weekday: 1 });
    expect(localParts(d, 'Nope/Zone').day).toBe('2026-03-01');
  });
  it('week starts on Monday', () => {
    expect(weekStart('2026-03-04', 3)).toBe('2026-03-02');
    expect(weekStart('2026-03-01', 7)).toBe('2026-02-23');
  });
  it('streak counts back from today or yesterday', () => {
    expect(streakOf(new Set(['2026-03-04', '2026-03-03', '2026-03-02']), '2026-03-04')).toBe(3);
    expect(streakOf(new Set(['2026-03-03', '2026-03-02']), '2026-03-04')).toBe(2);
    expect(streakOf(new Set(['2026-03-02']), '2026-03-04')).toBe(0);
    expect(streakOf(new Set(['2026-03-04', '2026-03-02']), '2026-03-04')).toBe(1);
  });
  it('reminder slots skip weekends and hours outside the window', () => {
    const s = { reminderEveryMin: 60, reminderStartHour: 9, reminderEndHour: 17, reminderWeekdaysOnly: true };
    expect(reminderSlot({ day: 'x', minutes: 9 * 60 + 2, weekday: 2 }, s)).toEqual({ index: 0, offsetMin: 2 });
    expect(reminderSlot({ day: 'x', minutes: 11 * 60, weekday: 2 }, s)).toEqual({ index: 2, offsetMin: 0 });
    expect(reminderSlot({ day: 'x', minutes: 17 * 60, weekday: 2 }, s)).toBeNull();
    expect(reminderSlot({ day: 'x', minutes: 10 * 60, weekday: 6 }, s)).toBeNull();
  });
});

describe('breathing steps', () => {
  const box = timingOf('box', settings.parse({}));
  it('box: phases, counts and scale', () => {
    expect(stepAt(box, 0)).toEqual({ phase: 'inhale', count: 4, scale: 0 });
    expect(stepAt(box, 2)).toEqual({ phase: 'inhale', count: 2, scale: 0.5 });
    expect(stepAt(box, 4)).toMatchObject({ phase: 'hold', scale: 1 });
    expect(stepAt(box, 8)).toMatchObject({ phase: 'exhale', count: 4, scale: 1 });
    expect(stepAt(box, 12)).toMatchObject({ phase: 'rest', scale: 0 });
    expect(stepAt(box, 16)).toMatchObject({ phase: 'inhale' });
  });
  it('zero-length phases are skipped', () => {
    const calm = timingOf('calm', settings.parse({}));
    expect(stepAt(calm, 5)).toMatchObject({ phase: 'exhale', count: 5 });
    expect(stepAt(calm, 10)).toMatchObject({ phase: 'inhale' });
    expect(timingOf('relax', settings.parse({}))).toEqual([4, 7, 8, 0]);
  });
  it('custom uses the settings; mmss', () => {
    expect(timingOf('custom', settings.parse({ customInhale: 3, customHold: 0, customExhale: 7, customRest: 1 }))).toEqual([3, 0, 7, 1]);
    expect(mmss(125)).toBe('2:05');
  });
});
