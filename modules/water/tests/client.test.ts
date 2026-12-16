import { describe, expect, it } from 'vitest';
import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';
import type { Overview, Snapshot } from '../manifest.js';
import { formatMl, fraction, newer, parseSizes, toSnapshot, weekdayLabel } from '../client/model.js';

runClientContractSuite(client, { moduleDir: import.meta.dirname + '/..', tileFixture: 'tile' });

const snap = (rev: number, epoch = 'e1'): Snapshot => ({ epoch, rev, date: '2026-12-12', goalMl: 2000, totalMl: 0, sizes: [250], streak: 0, canUndo: false, days: [] });

describe('client model', () => {
  it('keeps the newer snapshot', () => {
    expect(newer(snap(5), snap(4)).rev).toBe(5);
    expect(newer(snap(5), snap(6)).rev).toBe(6);
    expect(newer(snap(5), snap(1, 'e2')).epoch).toBe('e2');
    expect(newer(undefined, snap(1)).rev).toBe(1);
  });

  it('toSnapshot drops the private overview fields', () => {
    const o: Overview = {
      ...snap(2),
      prefs: { goalMl: 2000, sizes: [250], reminders: { enabled: true, wakeHour: 8, sleepHour: 22, everyMin: 90 } },
      history: [{ date: '2026-12-12', ml: 1 }],
      entries: [{ id: 'a', at: '2026-12-12T08:00:00Z', ml: 1 }],
    };
    const s = toSnapshot(o);
    expect(Object.keys(s)).not.toContain('prefs');
    expect(Object.keys(s)).not.toContain('entries');
    expect(Object.keys(s)).not.toContain('history');
  });

  it('fraction clamps; parseSizes validates', () => {
    expect(fraction(3000, 2000)).toBe(1);
    expect(fraction(500, 2000)).toBe(0.25);
    expect(fraction(1, 0)).toBe(0);
    expect(parseSizes('150, 250 500')).toEqual([150, 250, 500]);
    expect(parseSizes('')).toBeNull();
    expect(parseSizes('1,2,3,4,5,6')).toBeNull();
    expect(parseSizes('5')).toBeNull();
    expect(parseSizes('abc')).toBeNull();
  });

  it('formats', () => {
    expect(formatMl(1250, 'en-US')).toBe('1,250 ml');
    expect(weekdayLabel('2026-01-05', 'en-US')).toBe('Mon');
  });
});
