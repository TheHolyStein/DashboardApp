// Drawing helpers for background scenes. Plain TypeScript without Svelte, so the still-image tool can bundle it too.
import type { SceneEnv } from '@dash/contract';

export type Weather = NonNullable<SceneEnv['weather']>;
export const WEATHERS: readonly Weather[] = ['clear', 'cloudy', 'fog', 'drizzle', 'rain', 'snow', 'storm'];

/** What a scene draws from. Every value is already eased: a change of mode or weather arrives over `EASE_S` seconds. */
export interface SceneFrame {
  /** Seconds of animation so far; frozen unless `animate`. */
  t: number;
  /** True at `full`; false at `calm` and for still images: draw nothing that only makes sense in motion. */
  animate: boolean;
  /** 0 = day mode, 1 = night mode. */
  night: number;
  /** Sun altitude in degrees; without data 35 by day and -18 by night. */
  sun: number;
  /** Moon phase 0..1, 0.5 = full; without data 0.5. */
  moon: number;
  /** Weight 0..1 per condition; all zero without weather data. */
  weather: Record<Weather, number>;
  /** Seconds since the user switched to another page; Infinity when that has not happened. */
  sincePage: number;
}

export interface SceneSetup {
  w: number;
  h: number;
  /** Seeded from the scene id: the same scene gets the same numbers on every mount and resize. */
  rand: () => number;
  /** Paints once to an offscreen canvas; draw the result with `ctx.drawImage(layer, x, y, w, h)`. Null without canvas support. */
  layer: (w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void, scale?: number) => HTMLCanvasElement | null;
}
export type SceneDraw = (ctx: CanvasRenderingContext2D, frame: SceneFrame) => void;
/** Prepares a scene for one viewport size and returns its draw function. */
export type SceneCreate = (setup: SceneSetup) => SceneDraw;

export const clamp = (n: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, n));
export const lerp = (a: number, b: number, p: number): number => a + (b - a) * p;

/** Deterministic random numbers in 0..1 for a text seed (FNV-1a into mulberry32). */
export function rng(seed: string): () => number {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 16777619);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Blend of two `#rrggbb` colours as `rgba()`. */
export function mix(a: string, b: string, p: number, alpha = 1): string {
  const ch = (i: number): number => Math.round(lerp(parseInt(a.slice(i, i + 2), 16), parseInt(b.slice(i, i + 2), 16), clamp(p)));
  return `rgba(${ch(1)},${ch(3)},${ch(5)},${alpha})`;
}

/** Lit share of the moon's disc for a phase (0 new, 0.25 half, 0.5 full). */
export const litFraction = (phase: number): number => (1 - Math.cos(2 * Math.PI * phase)) / 2;

/** SVG path of the lit part of a unit moon centred on 0,0. Waxing is lit on the right, for southern observers on the left. */
export function moonPath(phase: number, southern = false): string {
  const c = Math.cos(2 * Math.PI * phase);
  const right = phase < 0.5 !== southern;
  const bulge = (right ? 1 : -1) * c > 0 ? 0 : 1;
  return `M 0 -1 A 1 1 0 0 ${right ? 1 : 0} 0 1 A ${Math.abs(c).toFixed(4)} 1 0 0 ${bulge} 0 -1 Z`;
}

/** Fills the lit part of a moon disc on a canvas with the current `fillStyle`. */
export function fillMoon(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, phase: number): void {
  const c = Math.cos(2 * Math.PI * phase);
  const right = phase < 0.5;
  const top = -Math.PI / 2;
  const bottom = Math.PI / 2;
  ctx.beginPath();
  ctx.arc(x, y, r, top, bottom, !right);
  ctx.ellipse(x, y, Math.abs(c) * r, r, 0, bottom, top, right === c > 0);
  ctx.fill();
}

/** Vertical gradient over the whole viewport. */
export function fillSky(ctx: CanvasRenderingContext2D, w: number, h: number, stops: string[]): void {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  stops.forEach((s, i) => g.addColorStop(i / Math.max(1, stops.length - 1), s));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Soft round glow. `colour` is `#rrggbb`. */
export function glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string, alpha: number): void {
  if (alpha <= 0 || r <= 0) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, mix(colour, colour, 0, alpha));
  g.addColorStop(0.4, mix(colour, colour, 0, alpha * 0.4));
  g.addColorStop(1, mix(colour, colour, 0, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** How strongly it is raining (or drizzling, or storming), 0..1. */
export const wetness = (f: SceneFrame): number => clamp(f.weather.drizzle * 0.4 + f.weather.rain * 0.8 + f.weather.storm);

/** Falling rain streaks; `amount` 0..1 of the prepared drops are drawn. */
export function rainField({ w, h, rand }: SceneSetup, count: number): (ctx: CanvasRenderingContext2D, t: number, amount: number, colour: string) => void {
  const drops = Array.from({ length: count }, () => ({ x: rand() * w * 1.1, y: rand() * h, v: 0.7 + rand() * 0.6, l: 10 + rand() * 18 }));
  return (ctx, t, amount, colour) => {
    const n = Math.round(drops.length * clamp(amount));
    if (n === 0) return;
    ctx.strokeStyle = colour;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const d of drops.slice(0, n)) {
      const y = (d.y + t * 620 * d.v) % (h + 40);
      const x = d.x - y * 0.08;
      ctx.moveTo(x, y - d.l);
      ctx.lineTo(x - d.l * 0.08, y);
    }
    ctx.stroke();
  };
}
