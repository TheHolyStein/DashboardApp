// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { ICON_KEYS, type ClockFaceProps } from '@dash/contract';
import { litFraction, rng, type SceneFrame } from '@dash/ui/scene-kit';
import { recordingContext, render, runSceneSuite, runThemeContractSuite } from '@dash/module-kit/theme';
import theme from '../theme.js';
import { createPlanet, moonLit } from '../background/planet.js';
import { createStarfield, shootingStar } from '../background/starfield.js';
import { gaugeFraction, precipHour } from '../tiles/gauge.js';
import { blipRadius } from '../tiles/radar.js';

runThemeContractSuite(theme, { themeDir: import.meta.dirname + '/..' });
runSceneSuite(theme);

test('draws every icon key, each different', () => {
  expect(ICON_KEYS.filter((k) => !theme.icons[k])).toEqual([]);
  expect(new Set(ICON_KEYS.map((k) => theme.icons[k])).size).toBe(ICON_KEYS.length);
});

test('speaks with the voice of a ship', () => {
  const en = theme.strings['en'] ?? {};
  expect([en['module.calendar.name'], en['module.todo.name'], en['module.weather.name'], en['module.clock.name'], en['module.network.name']]).toEqual([
    'Mission log', 'Directives', 'Atmos', 'Chrono', 'Comms',
  ]);
  expect([en['module.nas.name'], en['module.notifications.name'], en['module.briefing.name'], en['topbar.settings']]).toEqual(['Cargo bay', 'Alerts', 'Daily brief', 'Systems']);
});

test('charts glow at night only', () => {
  expect([theme.chart.day.glow, theme.chart.night.glow, theme.chart.night.fill]).toEqual([false, true, 0.12]);
});

describe('clock faces', () => {
  const props = (over: Partial<ClockFaceProps>): ClockFaceProps => ({
    now: new Date('2026-11-12T03:00:00Z'), mode: 'day', size: { w: 4, h: 3 }, showSeconds: false, hour12: false, timeZone: 'UTC', ...over,
  });
  const face = async (id: string, over: Partial<ClockFaceProps> = {}) => {
    const Face = (await theme.clockFaces.find((f) => f.id === id)!.component()).default;
    return render(Face, { props: props(over) }).container;
  };
  test('Orbit hour body angle is 90° at 03:00', async () => {
    expect((await face('orbit')).querySelector('[data-body="hour"]')?.getAttribute('transform')).toBe('rotate(90)');
    expect((await face('orbit')).querySelector('[data-body="second"]')).toBeNull();
  });
  test('Segment renders 12-hour with hour12', async () => {
    const now = new Date('2026-11-12T21:47:03Z');
    expect((await face('segment', { now })).querySelector('[data-digits]')?.getAttribute('data-digits')).toBe('2147');
    const c = await face('segment', { now, hour12: true });
    expect(c.querySelector('[data-digits]')?.getAttribute('data-digits')).toBe('0947');
    expect(c.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('9:47 PM');
  });
  test('Segment lights the seven segments of an 8 and two of a 1', async () => {
    const c = await face('segment', { now: new Date('2026-11-12T18:18:00Z') });
    const lit = [...c.querySelectorAll('[data-digit]')].map((d) => d.querySelectorAll('.on').length);
    expect(lit).toEqual([2, 7, 2, 7]);
  });
  test('Stardate shows the day of the year', async () => {
    expect((await face('stardate')).textContent).toContain('SOL 316');
  });
});

describe('scenes', () => {
  const frame = (over: Partial<SceneFrame> = {}): SceneFrame => ({
    t: 0, animate: true, night: 1, sun: -18, moon: 0.5, sincePage: Infinity,
    weather: { clear: 0, cloudy: 0, fog: 0, drizzle: 0, rain: 0, snow: 0, storm: 0 }, ...over,
  });
  const setup = () => ({ w: 800, h: 600, rand: rng('space/test'), layer: () => null });

  test('planet moon lit fraction equals env.moonPhase mapping at 0, .25, .5', () => {
    for (const [phase, lit] of [[0, 0], [0.25, 0.5], [0.5, 1]] as const) {
      expect(moonLit(frame({ moon: phase }))).toBeCloseTo(lit);
      const { ctx, calls } = recordingContext();
      createPlanet(setup())(ctx, frame({ moon: phase }));
      // The terminator is an ellipse as wide as the cosine of the phase: full width at new and full moon, none at the quarter.
      const terminator = calls.filter((c) => c.name === 'ellipse').map((c) => (c.args[2] as number) / (c.args[3] as number));
      expect(terminator.some((r) => Math.abs(r - Math.abs(1 - 2 * litFraction(phase))) < 1e-9)).toBe(true);
    }
  });

  test('shooting stars come every 20 to 60 seconds, at night only', () => {
    const starts: number[] = [];
    const star = shootingStar(rng('x'), 800, 600);
    let was = false;
    for (let t = 0; t < 1200; t += 0.1) {
      const on = star(t) !== null;
      if (on && !was) starts.push(t);
      was = on;
    }
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
    expect(gaps.length).toBeGreaterThan(15);
    expect(Math.min(...gaps)).toBeGreaterThan(19);
    expect(Math.max(...gaps)).toBeLessThan(62);
  });

  test('starfield draws more stars at night than by day', () => {
    const count = (night: number): number => {
      const { ctx, calls } = recordingContext();
      createStarfield(setup())(ctx, frame({ night }));
      return calls.filter((c) => c.name === 'fillRect').length;
    };
    expect(count(1)).toBeGreaterThan(count(0) * 1.5);
  });
});

describe('tile overrides', () => {
  test('weather gauge needle at 50 % when temp is midway between min and max', () => {
    expect(gaugeFraction(15, 10, 20)).toBe(0.5);
    expect(gaugeFraction(25, 10, 20)).toBe(1);
    expect(gaugeFraction(5, 10, 20)).toBe(0);
    expect(gaugeFraction(10, 10, 10)).toBe(0.5);
  });
  test('weather gauge marks the hour of the next rain within 12 hours', () => {
    const now = new Date('2026-01-01T12:00:00Z');
    expect(precipHour('2026-01-01T15:10:00Z', now)).toBe(3);
    expect(precipHour('2026-01-01T11:50:00Z', now)).toBe(0);
    expect(precipHour('2026-01-02T01:00:00Z', now)).toBeNull();
    expect(precipHour(undefined, now)).toBeNull();
  });
  test('radar blips sit further out the slower the answer', () => {
    expect(blipRadius(0)).toBeCloseTo(0.15);
    expect(blipRadius(20)).toBeLessThan(blipRadius(80));
    expect(blipRadius(100_000)).toBeLessThanOrEqual(0.95);
  });
  test('overrides clock, weather, network and moon', () => {
    expect(Object.keys(theme.tiles ?? {}).sort()).toEqual(['clock', 'moon', 'network', 'weather']);
  });
});
