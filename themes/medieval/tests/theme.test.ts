// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { DashError, ICON_KEYS, type ClockFaceProps, type TileProps } from '@dash/contract';
import { rng, type SceneCreate, type SceneFrame, type Weather } from '@dash/ui/scene-kit';
import { identityTranslate } from '@dash/ui/theme-tiles';
import { cleanup, recordingContext, render, runSceneSuite, runThemeContractSuite } from '@dash/module-kit/theme';
import theme from '../theme.js';
import { createDesk } from '../background/desk.js';
import { createGlass } from '../background/glass.js';
import { createHall } from '../background/hall.js';
import { createMap } from '../background/map.js';
import { candleLeft, shadowAngle } from '../clock/sundial.js';
import { toRoman } from '../clock/roman.js';
import { splitAssignee } from '../tiles/quests.js';

const themeDir = resolve(import.meta.dirname, '..');
runThemeContractSuite(theme, { themeDir });
runSceneSuite(theme);
afterEach(() => cleanup());

test('draws every icon key, each different', () => {
  expect(ICON_KEYS.filter((k) => !theme.icons[k])).toEqual([]);
  expect(new Set(ICON_KEYS.map((k) => theme.icons[k])).size).toBe(ICON_KEYS.length);
});

test('speaks like a chronicler', () => {
  const en = theme.strings['en'] ?? {};
  expect(['calendar', 'todo', 'weather', 'clock', 'network', 'nas', 'notifications', 'briefing'].map((id) => en[`module.${id}.name`])).toEqual([
    'Chronicle', 'Quests', 'Heavens', 'Horologe', 'Messengers', 'Treasury', 'Heralds', 'Hear ye',
  ]);
  expect(['week', 'month', 'deadline', 'shopping', 'chores'].map((l) => en[`m.todo.list.${l}`])).toEqual(['This sennight', 'This moon', 'By decree', 'Market list', 'Duties']);
  expect(en['topbar.settings']).toBe('Ordinances');
});

test('charts are drawn in ink; the pane unrolls in 300 ms', () => {
  for (const c of [theme.chart.day, theme.chart.night]) expect([c.glow, c.fill, c.lineWidth]).toEqual([false, 0.15, 1.5]);
  expect(theme.pane.durationMs).toBe(300);
});

test('blackletter font not applied below 17 px', () => {
  const files = [...readdirSync(themeDir).filter((f) => f.endsWith('.css')), ...['clock', 'tiles'].flatMap((d) => readdirSync(join(themeDir, d)).filter((f) => f.endsWith('.svelte')).map((f) => join(d, f)))];
  const rules = files.flatMap((f) => [...readFileSync(join(themeDir, f), 'utf8').matchAll(/([^{}]+)\{([^{}]*UnifrakturCook[^{}]*)\}/g)].map((m) => ({ where: `${f}: ${m[1]!.trim()}`, body: m[2]! })));
  const applied = rules.filter((r) => !r.where.endsWith('@font-face'));
  expect(applied.length).toBeGreaterThan(0);
  for (const r of applied) {
    // Every rule that sets the face sets its size too; never through a token, which small labels would inherit.
    const size = /font-size:\s*([\d.]+)(px|rem)\s*;/.exec(r.body);
    expect(size, r.where).not.toBeNull();
    expect(Number(size![1]) * (size![2] === 'rem' ? 16 : 1), r.where).toBeGreaterThanOrEqual(17);
  }
});

test('toRoman', () => {
  expect([0, 4, 9, 14, 40, 47, 59].map(toRoman)).toEqual(['N', 'IV', 'IX', 'XIV', 'XL', 'XLVII', 'LIX']);
});

describe('clock faces', () => {
  const face = async (id: string, over: Partial<ClockFaceProps> = {}) => {
    const Face = (await theme.clockFaces.find((f) => f.id === id)!.component()).default;
    const props: ClockFaceProps = { now: new Date('2026-11-12T09:12:03Z'), mode: 'day', size: { w: 4, h: 3 }, showSeconds: false, hour12: false, timeZone: 'UTC', ...over };
    return render(Face, { props }).container;
  };
  test('Roman writes hours and minutes as numerals', async () => {
    expect((await face('roman')).textContent?.trim()).toBe('IX · XII');
    const c = await face('roman', { now: new Date('2026-11-12T21:00:00Z'), hour12: true });
    expect(c.textContent?.trim()).toBe('IX · N');
    expect(c.querySelector('[role="img"]')?.getAttribute('aria-label')).toContain('9:00 PM');
  });
  test('the sundial shadow points up at noon and moves 15° an hour', () => {
    expect([shadowAngle(12, 0), shadowAngle(9, 0), shadowAngle(15, 30)]).toEqual([0, -45, 52.5]);
    expect([shadowAngle(3, 0), shadowAngle(23, 0)]).toEqual([null, null]);
  });
  test('the candle burns down from six to six', () => {
    expect([candleLeft(18, 0), candleLeft(0, 0), candleLeft(3, 0), candleLeft(6, 0), candleLeft(12, 0)]).toEqual([1, 0.5, 0.25, 0, 1]);
  });
  test('Sundial shows the dial by day and the candle at night', async () => {
    expect((await face('sundial')).querySelector('[data-shadow]')).not.toBeNull();
    const c = await face('sundial', { mode: 'night' });
    expect([c.querySelector('[data-shadow]'), c.querySelector('[data-candle]') !== null]).toEqual([null, true]);
  });
  test('Tower points its hour hand to 270° at nine', async () => {
    const c = await face('tower', { now: new Date('2026-11-12T21:00:00Z') });
    expect(c.querySelector('[data-hand="hour"]')?.getAttribute('transform')).toBe('rotate(270)');
  });
});

describe('scene reactions', () => {
  const calm = { clear: 0, cloudy: 0, fog: 0, drizzle: 0, rain: 0, snow: 0, storm: 0 };
  const draw = (create: SceneCreate, weather: Weather | null, over: Partial<SceneFrame> = {}) => {
    const { ctx, calls } = recordingContext();
    const frame: SceneFrame = { t: 3, animate: true, night: 1, sun: -18, moon: 0.5, sincePage: Infinity, weather: weather ? { ...calm, [weather]: 1 } : calm, ...over };
    create({ w: 800, h: 600, rand: rng('medieval/test'), layer: () => null })(ctx, frame);
    return JSON.stringify(calls);
  };
  test('hall torch draws static flame in calm', () => {
    expect(draw(createHall, null, { animate: false, t: 1 })).toBe(draw(createHall, null, { animate: false, t: 5 }));
    expect(draw(createHall, null, { animate: true, t: 1 })).not.toBe(draw(createHall, null, { animate: true, t: 5 }));
  });
  test('the light shaft in the hall follows the sun', () => {
    expect(draw(createHall, null, { night: 0, sun: 10 })).not.toBe(draw(createHall, null, { night: 0, sun: 50 }));
  });
  test('ink clouds cross the map only under clouds', () => {
    expect(draw(createMap, 'cloudy').length).toBeGreaterThan(draw(createMap, 'clear').length);
    expect(draw(createMap, 'clear', { t: 1 })).toBe(draw(createMap, 'clear', { t: 9 }));
  });
  test('the window shows the moon at night and rain when it rains', () => {
    expect(draw(createGlass, null, { moon: 0.25 })).not.toBe(draw(createGlass, null, { moon: 0.5 }));
    expect(draw(createGlass, 'rain').length).toBeGreaterThan(draw(createGlass, 'clear').length);
  });
  test('the pages on the desk flutter once after a page change, never without motion', () => {
    const rest = draw(createDesk, null, { sincePage: Infinity });
    expect(draw(createDesk, null, { sincePage: 0.4 })).not.toBe(rest);
    expect(draw(createDesk, null, { sincePage: 5 })).toBe(rest);
    expect(draw(createDesk, null, { animate: false, sincePage: 0.4 })).toBe(draw(createDesk, null, { animate: false }));
  });
});

describe('tile overrides', () => {
  const fixture = (id: string): Record<string, unknown> => JSON.parse(readFileSync(resolve(themeDir, '../../modules', id, 'fixtures/tile.json'), 'utf8')) as Record<string, unknown>;
  const SETTINGS = { lists: ['week', 'month', 'deadline', 'shopping', 'chores'], show: 'mine', hideDone: true };
  const tile = async (id: string, over: Record<string, unknown> = {}) => {
    const Tile = (await theme.tiles![id]!()).default;
    const props = {
      data: fixture(id), updatedAt: null, stale: false, settings: SETTINGS, level: 'edit', size: { w: 4, h: 4 }, mode: 'day',
      api: { get: () => new Promise(() => undefined), post: vi.fn() }, t: identityTranslate, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i',
      openDetail: () => undefined, ...over,
    } as unknown as TileProps;
    return render(Tile, { props }).container;
  };

  test('overrides clock, weather, todo, calendar and moon', () => {
    expect(Object.keys(theme.tiles ?? {}).sort()).toEqual(['calendar', 'clock', 'moon', 'todo', 'weather']);
  });

  test('shield emblem changes with condition', async () => {
    const seen = new Set<string>();
    for (const condition of ['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm']) {
      const data = fixture('weather');
      const c = await tile('weather', { settings: {}, data: { ...data, now: { ...(data['now'] as object), condition } } });
      const emblem = c.querySelector('[data-emblem]');
      expect(emblem?.getAttribute('data-emblem')).toBe(condition);
      seen.add(emblem!.innerHTML);
      cleanup();
    }
    expect(seen.size).toBe(7);
  });

  test('todo override keeps quick-add and checkboxes with data-edit', async () => {
    const c = await tile('todo');
    expect(c.querySelectorAll('input[type="checkbox"][data-edit]').length).toBe(4);
    expect(c.querySelectorAll('form input[data-edit]').length).toBe(1);
    expect(c.querySelectorAll('form button[data-edit]').length).toBe(1);
    expect((await tile('todo', { level: 'view' })).querySelectorAll('[data-edit]').length).toBe(0);
  });

  test('todo: ticking a seal sends the version and shows the new state at once', async () => {
    const post = vi.fn(() => new Promise(() => undefined));
    const c = await tile('todo', { api: { get: () => new Promise(() => undefined), post } });
    const box = [...c.querySelectorAll('li')].find((li) => li.textContent.includes('Call the plumber'))!.querySelector('input')!;
    box.click();
    expect(post).toHaveBeenCalledWith('/items/i2/done', { version: 1, done: true });
    expect(box.checked).toBe(true);
    box.click();
    expect(post).toHaveBeenCalledTimes(1); // one request at a time
  });

  test('todo: a conflict puts the seal back, says why and loads the list again', async () => {
    const get = vi.fn((path: string) => (path === '/users' ? Promise.resolve([]) : new Promise(() => undefined)));
    const c = await tile('todo', { api: { get, post: () => Promise.reject(new DashError('conflict', 'changed')) } });
    const before = get.mock.calls.filter(([p]) => p === '/items').length;
    const box = c.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    box.click();
    await vi.waitFor(() => expect(c.querySelector('[role="status"]')?.textContent).toContain('Someone else changed this item'));
    expect(c.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect(get.mock.calls.filter(([p]) => p === '/items').length).toBe(before + 1);
  });

  test('todo: quick-add posts title, list and assignee', async () => {
    const post = vi.fn(() => Promise.resolve({ epoch: 'x', rev: 1, userId: 'u', items: [] }));
    const c = await tile('todo', { api: { get: () => new Promise(() => undefined), post } });
    const input = c.querySelector<HTMLInputElement>('form input')!;
    input.value = 'Slay dragon @Eli';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    c.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(post).toHaveBeenCalledWith('/items', { list: 'week', title: 'Slay dragon', assigneeHandle: 'eli' });
    await vi.waitFor(() => expect(c.querySelector<HTMLInputElement>('form input')!.value).toBe(''));
  });
  test('splitAssignee takes the first @name', () => {
    expect(splitAssignee('  Bins   out ')).toEqual({ title: 'Bins out', handle: null });
    expect(splitAssignee('a@b.de Bins @Dana out')).toEqual({ title: 'a@b.de Bins out', handle: 'dana' });
  });

  test('calendar: one big numeral per day, events beside it, "+" opens the create pane', async () => {
    const openDetail = vi.fn();
    const c = await tile('calendar', { openDetail });
    expect([...c.querySelectorAll('[data-day]')].map((d) => d.textContent)).toEqual(['1', '2']);
    expect(c.textContent).toContain('Dentist');
    c.querySelector<HTMLButtonElement>('button[data-edit]')!.click();
    expect(openDetail).toHaveBeenCalledWith({ mode: 'create' });
  });
  test('calendar: an all-day event stays on its date in every zone', async () => {
    const c = await tile('calendar', { timeZone: 'Pacific/Honolulu' });
    const holiday = [...c.querySelectorAll('section')].find((s) => s.textContent.includes('Holiday'))!;
    expect(holiday.querySelector('[data-day]')?.textContent).toBe('1');
  });
});
