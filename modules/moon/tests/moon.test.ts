import { describe, expect, it } from 'vitest';
import { moonInfo, phaseAt, phaseName } from '../server/moon.js';

// Reference instants are the published UTC times of the moon phases in the US Naval Observatory
// "Phases of the Moon" table (aa.usno.navy.mil, 2024 table), entered for this test. They are the
// almanac's instants, not our output.
const FULL_MOONS = ['2024-01-25T17:54:00Z', '2024-02-24T12:30:00Z', '2024-03-25T07:00:00Z'];
const NEW_MOONS = ['2024-01-11T11:57:00Z', '2024-02-09T22:59:00Z', '2024-03-10T13:00:00Z'];

describe('illumination at published phase instants', () => {
  it.each(FULL_MOONS)('a known full-moon date has illumination > 0.98 (%s)', (iso) => {
    expect(phaseAt(new Date(iso)).illumination).toBeGreaterThan(0.98);
  });

  it.each(NEW_MOONS)('a known new-moon date has illumination < 0.02 (%s)', (iso) => {
    expect(phaseAt(new Date(iso)).illumination).toBeLessThan(0.02);
  });
});

describe('phase names', () => {
  it('name windows at boundaries', () => {
    expect(phaseName(0.03)).toBe('new');
    expect(phaseName(0.0301)).toBe('waxing-crescent');
    expect(phaseName(0.9701)).toBe('new');
    expect(phaseName(0.9699)).toBe('waning-crescent');
    expect(phaseName(0.2199)).toBe('waxing-crescent');
    expect(phaseName(0.2201)).toBe('first-quarter');
    expect(phaseName(0.5)).toBe('full');
    expect(phaseName(0.7499)).toBe('last-quarter');
  });

  it('names the in-between phases by quarter', () => {
    expect(phaseName(0.1)).toBe('waxing-crescent');
    expect(phaseName(0.3)).toBe('waxing-gibbous');
    expect(phaseName(0.7)).toBe('waning-gibbous');
    expect(phaseName(0.8)).toBe('waning-crescent');
  });
});

describe('moonInfo', () => {
  it('finds the next full and new moon after a given instant', () => {
    const info = moonInfo(new Date('2024-01-20T00:00:00Z'), 52.52, 13.41);
    expect(Math.abs(Date.parse(info.nextFull) - Date.parse('2024-01-25T17:54:00Z'))).toBeLessThan(60 * 60_000);
    expect(Math.abs(Date.parse(info.nextNew) - Date.parse('2024-02-09T22:59:00Z'))).toBeLessThan(60 * 60_000);
  });

  it('gives rise and set for the place, and a phase value in [0, 1)', () => {
    const info = moonInfo(new Date('2024-01-25T12:00:00Z'), 52.52, 13.41);
    expect(info.rise).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(info.set).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(info.phase).toBeGreaterThanOrEqual(0);
    expect(info.phase).toBeLessThan(1);
    expect(info.name).toBe('full');
  });
});
