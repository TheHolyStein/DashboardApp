// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { ICON_KEYS, type ClockFaceProps } from '@dash/contract';
import { recordingContext, render, runSceneSuite, runThemeContractSuite } from '@dash/module-kit/theme';
import theme from '../theme.js';
import { GLYPHS, glyphPath } from '../clock/ring.js';
import { createMountains } from '../background/mountains.js';
import { createShire } from '../background/shire.js';
import { report, SKIES } from '../tiles/weather.js';

runThemeContractSuite(theme, { themeDir: import.meta.dirname + '/..' });
runSceneSuite(theme);

test('draws every icon key, each different', () => {
  expect(ICON_KEYS.filter((k) => !theme.icons[k])).toEqual([]);
  expect(new Set(ICON_KEYS.map((k) => theme.icons[k])).size).toBe(ICON_KEYS.length);
});

test('speaks as a traveller, in both languages, with the same keys', () => {
  const [en, de] = [theme.strings['en'] ?? {}, theme.strings['de'] ?? {}];
  expect(en['login.title']).toBe('Well met');
  expect(en['module.weather.name']).toBe('Skies');
  expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
});

test('charts glow at night only', () => {
  expect([theme.chart.day.glow, theme.chart.night.glow]).toEqual([false, true]);
});

describe('clock faces', () => {
  const props = (over: Partial<ClockFaceProps>): ClockFaceProps => ({
    now: new Date('2026-11-12T03:00:00Z'), mode: 'day', size: { w: 4, h: 3 }, showSeconds: false, hour12: false, timeZone: 'UTC', ...over,
  });
  const face = async (id: string, over: Partial<ClockFaceProps> = {}) => {
    const Face = (await theme.clockFaces.find((f) => f.id === id)!.component()).default;
    return render(Face, { props: props(over) }).container;
  };
  test('Ring shows the time and a bead only with seconds', async () => {
    const c = await face('ring', { now: new Date('2026-11-12T21:47:30Z') });
    expect(c.querySelector('[data-time]')?.textContent).toBe('21:47');
    expect(c.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('21:47');
    expect(c.querySelector('[data-bead]')).toBeNull();
    const s = await face('ring', { now: new Date('2026-11-12T21:47:30Z'), showSeconds: true });
    expect(s.querySelector('[data-bead]')?.getAttribute('data-bead')).toBe('180');
  });
  test('Ring 12-hour shows PM', async () => {
    const c = await face('ring', { now: new Date('2026-11-12T21:47:00Z'), hour12: true });
    expect(c.querySelector('[data-time]')?.textContent).toBe('09:47');
    expect(c.textContent).toContain('PM');
  });
  test('Compass hour hand is at 90 degrees at 03:00 and the minute hand at 0', async () => {
    const c = await face('compass');
    expect(c.querySelector('[data-hand="hour"]')?.getAttribute('data-deg')).toBe('90.0');
    expect(c.querySelector('[data-hand="minute"]')?.getAttribute('data-deg')).toBe('0.0');
    expect(c.querySelector('[data-hand="second"]')).toBeNull();
  });
  test('the ring marks are plain paths: no text, all different enough', () => {
    const paths = Array.from({ length: GLYPHS }, (_, i) => glyphPath(i));
    expect(new Set(paths).size).toBeGreaterThan(GLYPHS / 3);
    expect(paths.every((d) => /^[MmCc0-9 ,.-]+$/.test(d))).toBe(true);
  });
});

describe('scenes', () => {
  const frame = (night: number, animate = true) => ({
    t: 3, animate, night, sun: 30, moon: 0.5, sincePage: Infinity, weather: { clear: 1, cloudy: 0, fog: 0, drizzle: 0, rain: 0, snow: 0, storm: 0 },
  });
  const setup = (rand: () => number) => ({ w: 800, h: 600, rand, layer: () => null });
  const calls = (create: typeof createShire, night: number, animate = true) => {
    const { ctx, calls: log } = recordingContext();
    let n = 0;
    create(setup(() => ((n = (n * 9301 + 49297) % 233280) / 233280)))(ctx, frame(night, animate));
    return log;
  };
  test('the shire has stars and fireflies at night: many more small squares', () => {
    const squares = (night: number) => calls(createShire, night).filter((c) => c.name === 'fillRect').length;
    expect(squares(1)).toBeGreaterThan(squares(0) + 40);
  });
  test('the mountains draw birds by day only', () => {
    const quad = (night: number) => calls(createMountains, night).filter((c) => c.name === 'quadraticCurveTo').length;
    expect(quad(0)).toBeGreaterThan(quad(1));
  });
  test('calm draws no more fireflies than full', () => {
    const squares = (animate: boolean) => calls(createShire, 1, animate).filter((c) => c.name === 'fillRect').length;
    expect(squares(false)).toBeLessThan(squares(true));
  });
});

describe('tile overrides', () => {
  test('overrides clock and weather', () => {
    expect(Object.keys(theme.tiles ?? {}).sort()).toEqual(['clock', 'weather']);
  });
  test('every sky has a traveller report in English and German', () => {
    for (const k of Object.keys(SKIES) as Array<keyof typeof SKIES>) {
      expect(report(k, 'en-GB').length).toBeGreaterThan(4);
      expect(report(k, 'de-DE')).not.toBe(report(k, 'en'));
    }
  });
});
