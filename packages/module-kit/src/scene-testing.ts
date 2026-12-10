// Scene tests for themes (`@dash/module-kit/theme`): jsdom has no canvas, so a recorder stands in for the 2D context.
import { flushSync } from 'svelte';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import type { Intensity, Mode, SceneEnv, ThemeManifest } from '@dash/contract';

export interface CanvasCall {
  name: string;
  args: unknown[];
}
export interface RecordingContext {
  ctx: CanvasRenderingContext2D;
  calls: CanvasCall[];
}

const GRADIENTS = new Set(['createLinearGradient', 'createRadialGradient', 'createConicGradient']);

/** A 2D context that draws nothing, records every call, and throws on a number that a real canvas would reject or ignore. */
export function recordingContext(): RecordingContext {
  const calls: CanvasCall[] = [];
  const props: Record<string, unknown> = {};
  const target = new Proxy(props, {
    get(_t, key) {
      if (typeof key !== 'string') return undefined;
      if (key in props) return props[key];
      return (...args: unknown[]): unknown => {
        for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) throw new Error(`${key}(${args.join(', ')}): not a finite number`);
        if ((key === 'arc' || key === 'createRadialGradient') && args.some((a, i) => (key === 'arc' ? i === 2 : i === 2 || i === 5) && (a as number) < 0)) {
          throw new Error(`${key}(${args.join(', ')}): negative radius`);
        }
        calls.push({ name: key, args });
        if (key === 'measureText') return { width: 10 };
        if (key === 'createPattern') return {};
        if (key === 'createImageData') return { data: new Uint8ClampedArray((args[0] as number) * (args[1] as number) * 4) };
        if (GRADIENTS.has(key)) {
          return {
            addColorStop: (at: number, colour: string) => {
              if (!(at >= 0 && at <= 1) || /NaN|undefined/.test(colour)) throw new Error(`addColorStop(${at}, ${colour})`);
            },
          };
        }
        return undefined;
      };
    },
    set(_t, key, value) {
      if (typeof value === 'number' && Number.isNaN(value)) throw new Error(`${String(key)} = NaN`);
      if (typeof value === 'string' && /NaN|undefined/.test(value)) throw new Error(`${String(key)} = ${value}`);
      props[key as string] = value;
      calls.push({ name: `set ${String(key)}`, args: [value] });
      return true;
    },
  });
  return { ctx: target as unknown as CanvasRenderingContext2D, calls };
}

const NOW = new Date('2026-06-21T14:05:09.000Z');
const ENVS: Array<[string, SceneEnv]> = [
  ['no data', { sunAltitudeDeg: null, weather: null, moonPhase: null, now: NOW }],
  ...(['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'] as const).map((weather, i): [string, SceneEnv] => [
    weather,
    { sunAltitudeDeg: 60 - i * 13, weather, moonPhase: i / 6, now: NOW },
  ]),
];

/** The standard scene tests every theme with canvas scenes runs beside `runThemeContractSuite`. */
export function runSceneSuite(theme: ThemeManifest): void {
  describe('scenes', () => {
    afterEach(() => {
      cleanup();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });
    for (const bg of theme.backgrounds) {
      for (const mode of ['day', 'night'] as Mode[]) {
        test(`${bg.id} (${mode}) draws at full and calm, with and without surroundings`, async () => {
          const Scene = (await bg.component()).default;
          for (const [what, env] of ENVS) {
            for (const intensity of ['full', 'calm'] as Intensity[]) {
              const main = recordingContext();
              vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(main.ctx);
              let clock = 0;
              let frames: Array<() => void> = [];
              vi.spyOn(performance, 'now').mockImplementation(() => clock);
              vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f));
              vi.stubGlobal('cancelAnimationFrame', () => undefined);
              const { container } = render(Scene, { props: { mode, intensity, env } });
              flushSync();
              // A minute and a half in steps, so that rare events (shooting stars, gusts) are drawn too.
              for (let i = 0; i < 90; i++) {
                clock += 1000;
                const due = frames;
                frames = [];
                for (const f of due) f();
              }
              expect(container.querySelectorAll('canvas').length, `${what} ${intensity}`).toBe(1);
              expect(main.calls.filter((c) => /^(fill|stroke|drawImage)/.test(c.name)).length, `${what} ${intensity}`).toBeGreaterThan(0);
              cleanup();
            }
          }
        });

        test(`${bg.id} (${mode}) is one image and no canvas at static`, async () => {
          const Scene = (await bg.component()).default;
          for (const [, env] of ENVS) {
            const { container } = render(Scene, { props: { mode, intensity: 'static', env } });
            expect(container.querySelector('img')?.getAttribute('src')).toMatch(new RegExp(`${bg.id}-${mode}[^/]*\\.webp$`));
            expect(container.querySelector('canvas')).toBeNull();
            cleanup();
          }
        });
      }
    }
  });
}
