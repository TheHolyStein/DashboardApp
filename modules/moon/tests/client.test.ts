import { describe, expect, it } from 'vitest';
import { runClientContractSuite } from '@dash/module-kit/client';
import client from '../client/index.js';
import { litPath } from '../client/disc.js';

runClientContractSuite(client, {
  moduleDir: import.meta.dirname + '/..',
  tileFixture: 'tile',
});

describe('MoonDisc geometry', () => {
  it('the lit side is on the right for a waxing moon in the north and on the left in the south', () => {
    // Limb sweep 1 = top to bottom through the right side; sweep 0 = through the left.
    expect(litPath(0.2, false)).toContain('A 1 1 0 0 1 0 1');
    expect(litPath(0.2, true)).toContain('A 1 1 0 0 0 0 1');
  });

  it('MoonDisc path flips for southern latitude', () => {
    expect(litPath(0.2, true)).not.toBe(litPath(0.2, false));
    expect(litPath(0.7, true)).not.toBe(litPath(0.7, false));
  });

  it('a new moon has no lit area and a full moon covers the disc', () => {
    // At new the terminator runs along the lit limb (radius 1, sweep 0 on the right). At full it runs along the far side.
    expect(litPath(0, false)).toBe('M 0 -1 A 1 1 0 0 1 0 1 A 1.0000 1 0 0 0 0 -1 Z');
    expect(litPath(0.5, false)).toBe('M 0 -1 A 1 1 0 0 0 0 1 A 1.0000 1 0 0 0 0 -1 Z');
  });
});
