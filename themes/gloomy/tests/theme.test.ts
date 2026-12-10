// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ICON_KEYS, type ClockFaceProps, type TileProps } from '@dash/contract';
import { rng, type SceneCreate, type SceneFrame, type Weather } from '@dash/ui/scene-kit';
import { identityTranslate } from '@dash/ui/theme-tiles';
import { cleanup, recordingContext, render, runSceneSuite, runThemeContractSuite } from '@dash/module-kit/theme';
import theme from '../theme.js';
import { createCity } from '../background/city.js';
import { createForest } from '../background/forest.js';
import { fogDensity } from '../background/moor.js';
import { createWindow } from '../background/window.js';
import { phaseName } from '../clock/phase.js';
import { barometer, segmentAt } from '../tiles/barometer.js';
import { tallyGroups } from '../tiles/tally.js';

runThemeContractSuite(theme, { themeDir: import.meta.dirname + '/..' });
runSceneSuite(theme);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('draws every icon key, each different', () => {
  expect(ICON_KEYS.filter((k) => !theme.icons[k])).toEqual([]);
  expect(new Set(ICON_KEYS.map((k) => theme.icons[k])).size).toBe(ICON_KEYS.length);
});

test('speaks quietly', () => {
  const en = theme.strings['en'] ?? {};
  expect(['calendar', 'todo', 'weather', 'clock', 'network', 'nas', 'notifications', 'briefing'].map((id) => en[`module.${id}.name`])).toEqual([
    'Appointments', 'Obligations', 'Sky', 'Hour', 'Lines', 'Vault', 'Omens', 'This day',
  ]);
});

test('charts are thin and never glow; the pane settles in 320 ms', () => {
  for (const c of [theme.chart.day, theme.chart.night]) expect([c.glow, c.fill, c.lineWidth]).toEqual([false, 0.2, 1.25]);
  expect(theme.pane.durationMs).toBe(320);
});

describe('clock faces', () => {
  const face = async (id: string, over: Partial<ClockFaceProps> = {}) => {
    const Face = (await theme.clockFaces.find((f) => f.id === id)!.component()).default;
    const props: ClockFaceProps = { now: new Date('2026-11-12T21:47:03Z'), mode: 'day', size: { w: 4, h: 3 }, showSeconds: false, hour12: false, timeZone: 'UTC', ...over };
    return render(Face, { props }).container;
  };
  const reduced = (matches: boolean): void => void vi.stubGlobal('matchMedia', (q: string) => ({ matches: matches && q.includes('reduce') }));

  test('Mourning sets the time in digits', async () => {
    expect((await face('mourning')).querySelector('time')?.textContent).toBe('21:47');
    expect((await face('mourning', { hour12: true })).querySelector('time')?.textContent).toMatch(/^9:47\s?PM$/);
  });
  test('Pendulum renders without animation class under reduced motion', async () => {
    reduced(false);
    expect((await face('pendulum')).querySelectorAll('.swings').length).toBe(1);
    reduced(true);
    const c = await face('pendulum');
    expect(c.querySelector('[data-pendulum]')).not.toBeNull();
    expect(c.querySelectorAll('.swings').length).toBe(0);
  });
  test('Pendulum points the hour hand to 90° at three', async () => {
    const c = await face('pendulum', { now: new Date('2026-11-12T15:00:00Z') });
    expect(c.querySelector('[data-hand="hour"]')?.getAttribute('transform')).toBe('rotate(90)');
  });
  test('Almanac names weekday, date and moon phase', async () => {
    const text = (await face('almanac')).textContent;
    for (const part of ['Thursday', 'November 12', '21:47', 'Waxing crescent']) expect(text).toContain(part);
  });
  test('phase names follow the real moon', () => {
    expect(phaseName(new Date('2026-08-12T17:37:00Z'))).toBe('new');
    expect(phaseName(new Date('2026-08-28T04:18:00Z'))).toBe('full');
  });
});

describe('scene reactions', () => {
  const dry = { clear: 0, cloudy: 0, fog: 0, drizzle: 0, rain: 0, snow: 0, storm: 0 };
  const draw = (create: SceneCreate, weather: Weather | null, over: Partial<SceneFrame> = {}) => {
    const { ctx, calls } = recordingContext();
    const frame: SceneFrame = { t: 3, animate: true, night: 1, sun: -18, moon: 0.5, sincePage: Infinity, weather: weather ? { ...dry, [weather]: 1 } : dry, ...over };
    create({ w: 800, h: 600, rand: rng('gloomy/test'), layer: () => null })(ctx, frame);
    return calls;
  };
  const count = (calls: Array<{ name: string }>, name: string): number => calls.filter((c) => c.name === name).length;

  test('window scene draws zero drops when weather is clear', () => {
    for (const w of ['clear', 'cloudy', 'fog', 'snow', null] as const) expect(count(draw(createWindow, w), 'ellipse'), String(w)).toBe(0);
    const [drizzle, storm] = [count(draw(createWindow, 'drizzle'), 'ellipse'), count(draw(createWindow, 'storm'), 'ellipse')];
    expect(drizzle).toBeGreaterThan(10);
    expect(storm).toBeGreaterThan(drizzle);
  });
  test('moor fog is thickest in fog and thinnest when clear', () => {
    const all = (['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'] as const).map((k) => fogDensity({ ...dry, [k]: 1 }));
    expect(Math.min(...all)).toBe(all[0]);
    expect(Math.max(...all)).toBe(all[2]);
    expect(all[0]!).toBeLessThan(fogDensity(dry));
  });
  test('city windows light up once the sun is below the horizon', () => {
    const lit = (sun: number): number => count(draw(createCity, null, { sun }), 'rect');
    expect(lit(5)).toBe(0);
    expect(lit(-4)).toBeGreaterThan(0);
    expect(lit(-15)).toBeGreaterThan(lit(-4));
  });
  test('forest has flakes in snow only and rain in rain only', () => {
    expect(count(draw(createForest, 'snow'), 'arc')).toBeGreaterThan(count(draw(createForest, 'clear'), 'arc') + 20);
    expect(count(draw(createForest, 'rain'), 'moveTo')).toBeGreaterThan(count(draw(createForest, 'clear'), 'moveTo') + 20);
  });
});

describe('tile overrides', () => {
  const tile = async (id: string, data: unknown, over: Record<string, unknown> = {}) => {
    const Tile = (await theme.tiles![id]!()).default;
    const props = {
      data, updatedAt: null, stale: false, settings: { max: 4, show: 'all' }, level: 'view', size: { w: 4, h: 3 }, mode: 'night',
      api: { get: () => Promise.reject(new Error('none')) }, t: identityTranslate, locale: 'en', timeZone: 'UTC', isOwner: false, instanceId: 'i',
      openDetail: () => undefined, ...over,
    } as unknown as TileProps;
    return render(Tile, { props }).container;
  };

  test('barometer needle points to "storm" segment for condition storm', () => {
    expect(segmentAt(barometer('storm', null))).toBe('storm');
    expect(segmentAt(barometer('rain', 0))).toBe('rain');
    expect(segmentAt(barometer('cloudy', null))).toBe('change');
    expect(segmentAt(barometer('clear', null))).toBe('fair');
  });
  test('barometer falls the nearer the next rain is', () => {
    expect(barometer('clear', 1)).toBeLessThan(barometer('clear', 8));
    expect(barometer('clear', 8)).toBeLessThan(barometer('clear', null));
    expect(barometer('clear', 30)).toBe(barometer('clear', null));
  });
  test('tally groups strokes by five up to thirty days', () => {
    expect(tallyGroups(12)).toEqual([5, 5, 2]);
    expect(tallyGroups(30)).toEqual([5, 5, 5, 5, 5, 5]);
    expect(tallyGroups(31)).toBeNull();
    expect(tallyGroups(0)).toBeNull();
  });
  test('countdowns show a tally for near dates and a numeral for far ones', async () => {
    const item = (id: string, days: number) => ({ id, title: id, icon: 'countdown', date: '2026-12-10', days, kind: 'countdown', turns: null });
    const c = await tile('countdowns', { epoch: 'e', rev: 1, items: [item('near', 12), item('far', 97)] });
    const [near, far] = [...c.querySelectorAll('li')];
    expect(near!.querySelectorAll('[data-tally]').length).toBe(1);
    expect(far!.querySelectorAll('[data-tally]').length).toBe(0);
    expect(far!.textContent).toContain('97');
  });
  test('the owner sees their private countdowns, filtered by the settings', async () => {
    const wire = { kind: 'countdown', title: 'Secret', nextDate: '2026-12-20', days: 3, turns: null };
    const items = [{ ...wire, id: 'p' }, { ...wire, id: 'b', title: 'Mia', kind: 'birthday' }, { ...wire, id: 'old', title: 'Past', days: -1 }];
    const api = { get: () => Promise.resolve({ epoch: 'x', rev: 1, items }) };
    const c = await tile('countdowns', { epoch: 'e', rev: 1, items: [] }, { isOwner: true, settings: { max: 4, show: 'countdowns' }, api });
    await vi.waitFor(() => expect(c.textContent).toContain('Secret'));
    expect(c.textContent).not.toMatch(/Mia|Past/);
  });
  test('daily keeps its pictures', async () => {
    const picture = { kind: 'art', title: 'Tower', credit: '', sourceUrl: '', imageHash: 'big', thumbHash: 'small', date: '2026-11-28' };
    const c = await tile('daily', picture, { size: { w: 2, h: 2 }, settings: { kind: 'art' } });
    expect(c.querySelector('img')?.getAttribute('src')).toBe('/api/m/daily/img/small');
    expect(c.textContent).toContain('Tower');
  });
});
