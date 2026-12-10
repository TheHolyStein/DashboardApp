import { render, screen } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';
import type { TileProps } from '@dash/contract';
import { ClockExtras, MoonLines, WeatherLines, identityTranslate, newer, wallClock, type ClockData, type MoonData, type WeatherData } from '../src/theme-tiles/index.js';

const base = {
  updatedAt: null, stale: false, level: 'view', size: { w: 4, h: 3 }, mode: 'day', api: {}, t: identityTranslate, locale: 'en-GB', timeZone: 'Asia/Kolkata',
  isOwner: true, instanceId: 'i', openDetail: () => undefined,
} as unknown as TileProps;
const props = <D>(data: D | undefined, settings: object = {}, over: object = {}) => ({ ...base, data, settings, ...over }) as never;

describe('wallClock', () => {
  it('reads the wall clock of the zone', () => {
    const w = wallClock(new Date('2026-12-31T20:05:09Z'), 'Asia/Kolkata');
    expect(w).toMatchObject({ h: 1, m: 35, s: 9, day: 1, month: 1, year: 2027, weekday: 5, dayOfYear: 1 });
    expect(w.text(false)).toBe('01:35');
    expect(w.text(true)).toBe('1:35 AM');
  });
  it('midnight and noon in 12-hour form', () => {
    expect(wallClock(new Date('2026-01-01T00:07:00Z'), 'UTC').text(true)).toBe('12:07 AM');
    expect(wallClock(new Date('2026-01-01T12:07:00Z'), 'UTC').text(true)).toBe('12:07 PM');
  });
  it('day of year counts the leap day; an unknown zone reads as UTC', () => {
    expect(wallClock(new Date('2028-12-31T12:00:00Z'), 'Nope/Zone')).toMatchObject({ dayOfYear: 366, h: 12 });
  });
});

describe('newer', () => {
  it('ignores an older revision of the same epoch, takes any other epoch', () => {
    const held = { epoch: 'a', rev: 5 };
    expect(newer(held, { epoch: 'a', rev: 4 })).toBe(held);
    expect(newer(held, { epoch: 'b', rev: 1 })).toEqual({ epoch: 'b', rev: 1 });
    expect(newer(undefined, held)).toBe(held);
  });
});

describe('ClockExtras', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  const data: ClockData = {
    epoch: 'e', rev: 1,
    timers: ['A', 'B', 'C'].map((label, i) => ({ id: label, label, endsAt: `2026-01-01T12:0${i + 1}:30Z`, durationSec: 60 })),
    nextEvent: { title: 'Standup', start: '2026-01-01T12:25:00Z' },
  };
  it('shows date, next event and two timers with a count of the rest', () => {
    const { container } = render(ClockExtras, { props: { tile: props(data, { showDate: true, showNextEvent: true }), now, timeZone: 'UTC' } });
    expect(container.textContent).toMatch(/Thu,? 1 Jan/);
    expect(screen.getByText('Standup')).toBeTruthy();
    expect(container.textContent).toContain('in 25 min');
    expect(container.textContent).toContain('1:30');
    expect(container.textContent).toContain('+1');
  });
  it('follows the settings and needs no data', () => {
    const { container } = render(ClockExtras, { props: { tile: props<ClockData>(undefined, { showDate: false, showNextEvent: false }), now, timeZone: 'UTC' } });
    expect(container.textContent?.trim()).toBe('');
  });
});

describe('WeatherLines', () => {
  const data: WeatherData = {
    place: 'Berlin', units: 'metric', now: { tempC: 20, condition: 'rain' }, nextPrecip: { at: '2026-01-01T15:00:00Z', mm: 0.6 },
    today: { minC: 12, maxC: 22.4, uvMax: 5.2 }, pollen: [{ type: 'birch', level: 2 }, { type: 'grass', level: 4 }], air: { aqi: 34, band: 'fair' },
  };
  it('shows place, range, next rain in the user zone, worst pollen and air', () => {
    const text = render(WeatherLines, { props: { tile: props(data) } }).container.textContent ?? '';
    for (const part of ['Berlin', '22', '12', 'UV', '20:30', '0.6', 'Grass', 'High', 'Fair']) expect(text).toContain(part);
    expect(text).not.toContain('Birch');
  });
  it('honours the show settings', () => {
    const text = render(WeatherLines, { props: { tile: props(data, { show: { pollen: false, air: false, uv: false } }) } }).container.textContent ?? '';
    for (const part of ['Grass', 'Fair', 'UV']) expect(text).not.toContain(part);
  });
  it('says what to do before setup, and that it loads without data', () => {
    const setup = { needsSetup: true } as const;
    expect(render(WeatherLines, { props: { tile: props(setup, {}, { level: 'edit' }) } }).container.textContent).toContain('Open settings to set up');
    expect(render(WeatherLines, { props: { tile: props(setup) } }).container.textContent).toContain('Not set up yet');
    expect(render(WeatherLines, { props: { tile: props<WeatherData>(undefined) } }).container.textContent).toContain('Loading');
  });
});

describe('MoonLines', () => {
  const data: MoonData = {
    phase: 0.64, illumination: 0.8169, name: 'waning-gibbous', nextFull: '2026-12-24T01:28:31Z', southern: false,
    tide: { next: [{ at: '2026-11-28T07:55:00Z', kind: 'low' }] },
  };
  it('shows name, lit share, next full moon and next tide', () => {
    const text = render(MoonLines, { props: { tile: props(data) } }).container.textContent ?? '';
    for (const part of ['Waning gibbous', '82%', '24 Dec', 'Low tide']) expect(text).toContain(part);
  });
  it('only the name on a small tile', () => {
    const text = render(MoonLines, { props: { tile: props(data, {}, { size: { w: 1, h: 1 } }) } }).container.textContent ?? '';
    expect(text.trim()).toBe('Waning gibbous');
  });
});
