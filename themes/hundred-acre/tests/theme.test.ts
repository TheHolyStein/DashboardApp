// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';
import { ICON_KEYS, type ClockFaceProps } from '@dash/contract';
import { rng } from '@dash/ui/scene-kit';
import { recordingContext, render, runSceneSuite, runThemeContractSuite } from '@dash/module-kit/theme';
import theme from '../theme.js';
import { penText, penWidth, palette } from '../background/ink.js';
import { createBalloon } from '../background/balloon.js';
import { voice } from '../tiles/voice.js';

runThemeContractSuite(theme, { themeDir: import.meta.dirname + '/..' });
runSceneSuite(theme);

test('draws the icons a theme must have; the rest fall back', () => {
  const needed = ['settings', 'close', 'edit', 'add', 'remove', 'bell', 'user', 'day', 'night', 'warn', 'ok', 'clock', 'calendar', 'todo', 'weather', 'note', 'habit', 'timer'];
  expect(needed.filter((k) => !theme.icons[k])).toEqual([]);
  expect(Object.keys(theme.icons).every((k) => (ICON_KEYS as readonly string[]).includes(k))).toBe(true);
});

test('speaks gently, in English and German', () => {
  expect(theme.strings['en']?.['module.clock.name']).toBe('What Time Is It?');
  expect(theme.strings['de']?.['module.clock.name']).toBe('Wie spät ist es?');
  expect(Object.keys(theme.strings['en'] ?? {}).sort()).toEqual(Object.keys(theme.strings['de'] ?? {}).sort());
});

test('weather has a sentence for every sky, in both languages', () => {
  for (const kind of ['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm', 'wind'] as const) {
    expect(voice(kind, 'en-GB').length).toBeGreaterThan(10);
    expect(voice(kind, 'de-DE')).not.toBe(voice(kind, 'en'));
  }
});

describe('clock faces', () => {
  const props = (over: Partial<ClockFaceProps>): ClockFaceProps => ({
    now: new Date('2026-11-12T03:00:00Z'), mode: 'day', size: { w: 4, h: 3 }, showSeconds: false, hour12: false, timeZone: 'UTC', ...over,
  });
  const face = async (id: string, over: Partial<ClockFaceProps> = {}) => {
    const Face = (await theme.clockFaces.find((f) => f.id === id)!.component()).default;
    return render(Face, { props: props(over) }).container;
  };
  test('Storybook hour hand points at 90 degrees at 03:00 and the minute hand at the top', async () => {
    const c = await face('storybook');
    expect(c.querySelector('[data-hand="hour"]')?.getAttribute('transform')).toBe('rotate(90)');
    expect(c.querySelector('[data-hand="minute"]')?.getAttribute('transform')).toBe('rotate(0)');
    expect(c.querySelector('[data-hand="second"]')).toBeNull();
    expect((await face('storybook', { showSeconds: true })).querySelector('[data-hand="second"]')).not.toBeNull();
  });
  test('Honeypot writes the time on its label under HUNNY, in 12 or 24 hours', async () => {
    const now = new Date('2026-11-12T21:47:03Z');
    const c = await face('honeypot', { now });
    expect(c.querySelector('[data-time]')?.textContent).toBe('21:47');
    expect(c.textContent).toContain('HUNNY');
    const c12 = await face('honeypot', { now, hour12: true });
    expect(c12.querySelector('[data-time]')?.textContent).toBe('9:47');
    expect(c12.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('9:47 PM');
    expect((await face('honeypot', { now, showSeconds: true })).querySelector('[data-time]')?.textContent).toBe('21:47:03');
  });
});

describe('lettering and scenes', () => {
  test('hand lettering is wider for longer words and draws strokes', () => {
    expect(penWidth('HONEY TREE', 10)).toBeGreaterThan(penWidth('BRIDGE', 10));
    const { ctx, calls } = recordingContext();
    penText(ctx, 'Bridge', 0, 20, 14, rng('x'), palette(false));
    expect(calls.filter((c) => c.name === 'stroke').length).toBeGreaterThan(6);
  });
  test('the balloon scene draws bees by day and none by night', () => {
    const frame = (night: number) => ({ t: 3, animate: true, night, sun: 35, moon: 0.5, sincePage: Infinity, weather: { clear: 1, cloudy: 0, fog: 0, drizzle: 0, rain: 0, snow: 0, storm: 0 } });
    const ellipses = (night: number): number => {
      const { ctx, calls } = recordingContext();
      createBalloon({ w: 800, h: 600, rand: rng('b'), layer: () => null })(ctx, frame(night));
      return calls.filter((c) => c.name === 'ellipse').length;
    };
    expect(ellipses(0)).toBeGreaterThan(ellipses(1));
  });
});

describe('tile overrides', () => {
  test('overrides clock and weather', () => {
    expect(Object.keys(theme.tiles ?? {}).sort()).toEqual(['clock', 'weather']);
  });
});
