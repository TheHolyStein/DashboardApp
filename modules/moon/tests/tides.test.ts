import { describe, expect, it } from 'vitest';
import { DashError } from '@dash/contract';
import { createMockHost, loadFixture } from '@dash/module-kit/testing';
import manifest from '../manifest.js';
import { extremes, fetchTides, marineUrl, nextExtremes, TIDE_TTL_SEC, type Series } from '../server/tides.js';

const dir = import.meta.dirname + '/..';
const T0 = Date.UTC(2026, 0, 1);
const HOUR_MS = 3_600_000;

/** Hourly samples of a 12.42 h sine, starting at T0. Peaks are at 3.105 h + k·6.21 h (k even = high). */
const PERIOD_H = 12.42;
const sine = (n: number): Series =>
  Array.from({ length: n }, (_, k) => [new Date(T0 + k * HOUR_MS).toISOString(), Math.sin((2 * Math.PI * k) / PERIOD_H)]);

describe('extremes', () => {
  it('extremes finds alternating highs and lows on a synthetic sine with 12.42 h period within 10 min', () => {
    const found = extremes(sine(60));
    expect(found.length).toBeGreaterThanOrEqual(8);
    for (const e of found) {
      const hours = (Date.parse(e.at) - T0) / HOUR_MS;
      const k = Math.round((hours - PERIOD_H / 4) / (PERIOD_H / 2));
      expect(Math.abs(hours - (PERIOD_H / 4 + (k * PERIOD_H) / 2)) * 60).toBeLessThan(10);
      expect(e.kind).toBe(k % 2 === 0 ? 'high' : 'low');
      expect(Math.abs(e.heightM - (e.kind === 'high' ? 1 : -1))).toBeLessThan(0.02);
    }
  });

  it('needs three samples around an extreme', () => {
    expect(extremes([])).toEqual([]);
    expect(extremes(sine(2))).toEqual([]);
  });
});

describe('marine response', () => {
  it('builds the request from rounded coordinates with the marine host', () => {
    const url = new URL(marineUrl(53.8712, 8.7004));
    expect(url.origin).toBe('https://marine-api.open-meteo.com');
    expect(url.searchParams.get('latitude')).toBe('53.87');
    expect(url.searchParams.get('longitude')).toBe('8.7');
    expect(url.searchParams.get('hourly')).toBe('sea_level_height_msl');
  });

  it('maps the recorded 7-day fixture to 168 UTC samples with the cache lifetime', async () => {
    const host = createMockHost(manifest, { now: new Date('2026-11-28T06:00:00Z') });
    host.respond('marine-api.open-meteo.com', { data: loadFixture(dir, 'marine') });
    const series = await fetchTides(host, new AbortController().signal, 53.87, 8.7);
    expect(series).toHaveLength(168);
    expect(series[0]?.[0]).toBe('2026-11-28T00:00:00.000Z');
    expect(series.at(-1)?.[0]).toBe('2026-12-04T23:00:00.000Z');
    expect(host.requests[0]?.opts?.ttlSec).toBe(10000);
    expect(TIDE_TTL_SEC).toBe(10000);
  });

  it('a failing marine API is an upstream error', async () => {
    const host = createMockHost(manifest);
    host.respond(/.*/, { status: 500, data: {} });
    await expect(fetchTides(host, new AbortController().signal, 53.87, 8.7)).rejects.toBeInstanceOf(DashError);
  });
});

describe('next extremes', () => {
  it('keeps only extremes at or after now', () => {
    const series = sine(60);
    const now = new Date(Date.parse(series[30]?.[0] ?? ''));
    const next = nextExtremes(series, now);
    expect(next.length).toBeGreaterThan(0);
    expect(next.every((e) => Date.parse(e.at) >= now.getTime())).toBe(true);
  });
});
