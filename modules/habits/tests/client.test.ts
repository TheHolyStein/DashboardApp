import { describe, expect, it } from 'vitest';
import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';
import type { HabitList, Snapshot } from '../manifest.js';
import { lastDays, newer, toSnapshot, weekdayLabel } from '../client/model.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
});

const snap = (rev: number, epoch = 'e1'): Snapshot => ({ epoch, rev, date: '2026-11-18', habits: [] });

describe('client model', () => {
  it('keeps the newer snapshot: same epoch by rev, a new epoch always wins', () => {
    expect(newer(snap(5), snap(4)).rev).toBe(5);
    expect(newer(snap(5), snap(6)).rev).toBe(6);
    expect(newer(snap(5), snap(5, 'e2')).epoch).toBe('e2');
    expect(newer(undefined, snap(1)).rev).toBe(1);
  });

  it('maps a list to the snapshot of its live habits', () => {
    const list: HabitList = {
      epoch: 'e1',
      rev: 9,
      date: '2026-11-18',
      habits: [
        { id: 'a', title: 'Read', icon: '✔', daysMask: 127, archived: false, doneToday: true, scheduledToday: true, current: 3, best: 5, heatmap: [] },
        { id: 'b', title: 'Old', icon: '✔', daysMask: 127, archived: true, doneToday: false, scheduledToday: true, current: 0, best: 0, heatmap: [] },
      ],
    };
    expect(toSnapshot(list)).toEqual({
      epoch: 'e1',
      rev: 9,
      date: '2026-11-18',
      habits: [{ id: 'a', title: 'Read', icon: '✔', doneToday: true, scheduledToday: true, current: 3 }],
    });
  });

  it('lastDays lists the calendar days ending at the date, oldest first, across a month end', () => {
    expect(lastDays('2026-12-02', 4)).toEqual(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);
  });

  it('weekdayLabel reads the calendar date, whatever the zone', () => {
    expect(weekdayLabel('2026-01-05', 'en-US')).toBe('Mon');
  });
});
