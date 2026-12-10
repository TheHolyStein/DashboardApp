import { render } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SceneEnv } from '@dash/contract';
import { flushSync } from 'svelte';
import { Scene, litFraction, mix, moonPath, rng, type SceneCreate, type SceneFrame } from '../src/scene/index.js';

const NOW = new Date('2026-06-21T14:00:00Z');
const NULL_ENV: SceneEnv = { sunAltitudeDeg: null, weather: null, moonPhase: null, now: NOW };
const images = { day: '/d.webp', night: '/n.webp' };

let clock = 0;
let frames: Array<() => void> = [];
/** Runs the queued animation frames `n` times, `ms` apart. */
function advance(n: number, ms: number): void {
  for (let i = 0; i < n; i++) {
    clock += ms;
    const due = frames;
    frames = [];
    for (const f of due) f();
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 0;
  frames = [];
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
  vi.stubGlobal('cancelAnimationFrame', () => void (frames = []));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({ setTransform: () => undefined, clearRect: () => undefined })) as never);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(over: Record<string, unknown> = {}) {
  const drawn: SceneFrame[] = [];
  const randoms: number[] = [];
  const create: SceneCreate = ({ rand }) => {
    randoms.push(rand());
    return (_ctx, f) => void drawn.push({ ...f, weather: { ...f.weather } });
  };
  const view = render(Scene, { props: { id: 'x/y', mode: 'day', intensity: 'full', env: NULL_ENV, images, create, ...over } });
  flushSync();
  return { drawn, randoms, view };
}

describe('Scene runner', () => {
  it('static renders the image of the mode and no canvas', async () => {
    const { view, drawn } = setup({ intensity: 'static' });
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/d.webp');
    expect(view.container.querySelector('canvas')).toBeNull();
    await view.rerender({ mode: 'night' });
    expect(view.container.querySelector('img')?.getAttribute('src')).toBe('/n.webp');
    expect(drawn).toEqual([]);
  });

  it('full draws at most 30 frames per second', () => {
    const { drawn } = setup();
    const before = drawn.length;
    advance(120, 1000 / 120); // one second on a 120 Hz display
    expect(drawn.length - before).toBeGreaterThan(20);
    expect(drawn.length - before).toBeLessThanOrEqual(31);
    expect(drawn.at(-1)!.animate).toBe(true);
  });

  it('calm draws once, requests no animation frames, and redraws only while the surroundings change', async () => {
    const { drawn, view } = setup({ intensity: 'calm' });
    expect(drawn).toHaveLength(1);
    expect(frames).toHaveLength(0);
    vi.advanceTimersByTime(10_000);
    expect(drawn).toHaveLength(1);
    await view.rerender({ env: { ...NULL_ENV, weather: 'rain' } });
    for (let i = 0; i < 8; i++) {
      clock += 1000;
      vi.advanceTimersByTime(1000);
    }
    expect(drawn.length).toBeGreaterThan(2);
    expect(drawn.length).toBeLessThanOrEqual(9);
    expect(drawn.at(-1)!.weather.rain).toBe(1);
    expect(new Set(drawn.map((d) => d.t)).size).toBe(1); // nothing drifts in calm
    expect(vi.getTimerCount()).toBe(0);
  });

  it('eases weather, sun and mode over at least two seconds', async () => {
    const { drawn, view } = setup();
    expect(drawn[0]!.night).toBe(0);
    await view.rerender({ mode: 'night', env: { ...NULL_ENV, weather: 'storm' } });
    advance(30, 34); // about one second
    expect(drawn.at(-1)!.night).toBeGreaterThan(0.1);
    expect(drawn.at(-1)!.night).toBeLessThan(0.9);
    expect(drawn.at(-1)!.weather.storm).toBeLessThan(0.9);
    advance(90, 34);
    expect(drawn.at(-1)!.night).toBe(1);
    expect(drawn.at(-1)!.weather.storm).toBe(1);
  });

  it('null surroundings give the default look of the mode', () => {
    expect(setup().drawn[0]).toMatchObject({ night: 0, sun: 35, moon: 0.5 });
    expect(setup({ mode: 'night' }).drawn[0]).toMatchObject({ night: 1, sun: -18, moon: 0.5 });
  });

  it('randomness is seeded by the scene id', () => {
    expect(setup().randoms).toEqual(setup().randoms);
    expect(setup({ id: 'x/z' }).randoms).not.toEqual(setup().randoms);
  });

  it('caps the pixel ratio at 1.5', () => {
    vi.stubGlobal('devicePixelRatio', 3);
    vi.stubGlobal('innerWidth', 400);
    vi.stubGlobal('innerHeight', 800);
    const { view } = setup();
    const c = view.container.querySelector('canvas')!;
    expect([c.width, c.height]).toEqual([600, 1200]);
  });

  it('reports the time since the last page change, never for the first page', async () => {
    const { drawn, view } = setup({ page: 'a' });
    advance(5, 40);
    expect(drawn.at(-1)!.sincePage).toBe(Infinity);
    await view.rerender({ page: 'b' });
    advance(5, 40);
    expect(drawn.at(-1)!.sincePage).toBeLessThan(0.5);
  });

  it('stops while the document is hidden and after unmount', () => {
    const { view, drawn } = setup();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    const n = drawn.length;
    advance(20, 40);
    expect(drawn.length).toBe(n);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    advance(5, 40);
    expect(drawn.length).toBeGreaterThan(n);
    view.unmount();
    const m = drawn.length;
    advance(20, 40);
    expect(drawn.length).toBe(m);
  });
});

describe('scene helpers', () => {
  it('rng is deterministic and within 0..1', () => {
    const a = rng('s');
    const b = rng('s');
    const xs = Array.from({ length: 50 }, a);
    expect(xs).toEqual(Array.from({ length: 50 }, b));
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('litFraction maps new, quarter and full', () => {
    expect(litFraction(0)).toBeCloseTo(0);
    expect(litFraction(0.25)).toBeCloseTo(0.5);
    expect(litFraction(0.5)).toBeCloseTo(1);
  });
  it('moonPath lights the right side while waxing and the left while waning', () => {
    expect(moonPath(0.25)).toMatch(/^M 0 -1 A 1 1 0 0 1 0 1/);
    expect(moonPath(0.75)).toMatch(/^M 0 -1 A 1 1 0 0 0 0 1/);
    expect(moonPath(0.25, true)).toBe(moonPath(0.75));
  });
  it('mix blends hex colours and takes an alpha', () => {
    expect(mix('#000000', '#ffffff', 0.5)).toBe('rgba(128,128,128,1)');
    expect(mix('#ff0000', '#ff0000', 0.3, 0.25)).toBe('rgba(255,0,0,0.25)');
  });
});
