import { describe, expect, it } from 'vitest';
import { applyEffect, cooldownLeft, decay, EFFECTS, levelOf, moodOf, xpForLevel } from '../pet.js';

const full = { hunger: 100, happiness: 100, energy: 100 };

describe('decay', () => {
  it('is linear in elapsed time and clamps at 0', () => {
    expect(decay(full, 3_600_000)).toEqual({ hunger: 96, happiness: 97, energy: 98 });
    expect(decay(full, 10 * 3_600_000).hunger).toBe(60);
    expect(decay(full, 1000 * 3_600_000)).toEqual({ hunger: 0, happiness: 0, energy: 0 });
  });
  it('ignores negative elapsed time', () => {
    expect(decay(full, -5000)).toEqual(full);
  });
});

describe('effects', () => {
  it('clamps at 100 and 0', () => {
    expect(applyEffect({ hunger: 90, happiness: 98, energy: 5 }, EFFECTS.feed).hunger).toBe(100);
    expect(applyEffect({ hunger: 2, happiness: 10, energy: 5 }, EFFECTS.play)).toEqual({ hunger: 0, happiness: 35, energy: 0 });
  });
});

describe('levels', () => {
  it('thresholds grow', () => {
    expect([1, 2, 3, 4].map(xpForLevel)).toEqual([0, 50, 150, 300]);
    expect(levelOf(0)).toEqual({ level: 1, into: 0, need: 50 });
    expect(levelOf(50)).toEqual({ level: 2, into: 0, need: 100 });
    expect(levelOf(149).level).toBe(2);
    expect(levelOf(150).level).toBe(3);
  });
});

describe('mood', () => {
  it('derives from stats', () => {
    expect(moodOf(full)).toBe('happy');
    expect(moodOf({ hunger: 60, happiness: 50, energy: 60 })).toBe('content');
    expect(moodOf({ hunger: 10, happiness: 60, energy: 60 })).toBe('hungry');
    expect(moodOf({ hunger: 60, happiness: 60, energy: 10 })).toBe('tired');
    expect(moodOf({ hunger: 60, happiness: 10, energy: 60 })).toBe('sad');
  });
});

describe('cooldownLeft', () => {
  it('is 0 when ready or unset', () => {
    expect(cooldownLeft(null, 1000)).toBe(0);
    expect(cooldownLeft('1970-01-01T00:00:00.500Z', 1000)).toBe(0);
    expect(cooldownLeft('1970-01-01T00:00:03.000Z', 1000)).toBe(2000);
  });
});
