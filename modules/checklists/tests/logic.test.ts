import { describe, expect, it } from 'vitest';
import { durationSec, moveBy, progress, snapshotItems } from '../server/logic.js';

describe('logic', () => {
  it('progress ignores section headers', () => {
    const items = snapshotItems([
      { id: 'a', label: 'H', section: true },
      { id: 'b', label: 'x', section: false },
      { id: 'c', label: 'y', section: false },
    ]);
    items[1]!.doneAt = '2026-01-01T00:00:00.000Z';
    expect(progress(items)).toEqual({ done: 1, total: 2 });
  });
  it('snapshotItems copies', () => {
    const src = [{ id: 'a', label: 'x', section: false }];
    const out = snapshotItems(src);
    out[0]!.label = 'changed';
    expect(src[0]!.label).toBe('x');
  });
  it('durationSec', () => {
    expect(durationSec('2026-01-01T00:00:00.000Z', '2026-01-01T00:02:30.000Z')).toBe(150);
  });
  it('moveBy swaps and clamps', () => {
    expect(moveBy([1, 2, 3], 1, 'up')).toEqual([2, 1, 3]);
    expect(moveBy([1, 2, 3], 0, 'up')).toEqual([1, 2, 3]);
    expect(moveBy([1, 2, 3], 2, 'down')).toEqual([1, 2, 3]);
    expect(moveBy([1, 2, 3], 0, 'down')).toEqual([2, 1, 3]);
  });
});
