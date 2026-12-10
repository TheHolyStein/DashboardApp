import type { Mode, SceneEnv } from '@dash/contract';
import { WEATHERS, lerp, rng, type SceneCreate, type SceneDraw, type SceneFrame, type Weather } from './kit.js';

/** Changes of mode, weather, sun and moon are blended over this many seconds. */
export const EASE_S = 2.5;
const MAX_DPR = 1.5;
/** 30 fps; a little less than 1/30 s so that a frame arriving just early is not skipped. */
const FRAME_MS = 1000 / 30 - 4;
const CALM_MS = 1000;
/** A phone's address bar sliding away changes the height a little: not worth preparing the scene again. */
const SMALL_HEIGHT_CHANGE = 0.18;

export interface SceneInputs {
  mode: Mode;
  env: Pick<SceneEnv, 'sunAltitudeDeg' | 'weather' | 'moonPhase'>;
  page: string | undefined;
}
interface Look {
  night: number;
  sun: number;
  moon: number;
  weather: Record<Weather, number>;
}

export function lookOf({ mode, env }: SceneInputs): Look {
  const night = mode === 'night' ? 1 : 0;
  return {
    night,
    sun: env.sunAltitudeDeg ?? (night ? -18 : 35),
    moon: env.moonPhase ?? 0.5,
    weather: Object.fromEntries(WEATHERS.map((w) => [w, env.weather === w ? 1 : 0])) as Record<Weather, number>,
  };
}

function blend(a: Look, b: Look, p: number): Look {
  if (p >= 1) return b;
  return {
    night: lerp(a.night, b.night, p),
    sun: lerp(a.sun, b.sun, p),
    moon: lerp(a.moon, b.moon, p),
    weather: Object.fromEntries(WEATHERS.map((w) => [w, lerp(a.weather[w], b.weather[w], p)])) as Record<Weather, number>,
  };
}

export interface SceneRunner {
  /** New inputs; the picture moves there over `EASE_S`. */
  update(inputs: SceneInputs): void;
  /** `full` animates at up to 30 fps; `calm` draws once and then only while the inputs change, once a second. */
  setAnimate(animate: boolean): void;
  stop(): void;
}

export function runScene(canvas: HTMLCanvasElement, id: string, create: SceneCreate, first: SceneInputs, animateFirst: boolean): SceneRunner {
  const ctx = canvas.getContext('2d');
  let animate = animateFirst;
  let target = lookOf(first);
  let from = target;
  let progress = 1;
  let page = first.page;
  let pageAt: number | null = null;
  let t = 0;
  let last = performance.now();
  let size = { w: 0, h: 0 };
  let dpr = 1;
  let draw: SceneDraw | null = null;
  let raf: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const layer = (w: number, h: number, paint: (c: CanvasRenderingContext2D) => void, scale = dpr): HTMLCanvasElement | null => {
    const el = document.createElement('canvas');
    el.width = Math.max(1, Math.ceil(w * scale));
    el.height = Math.max(1, Math.ceil(h * scale));
    const c = el.getContext('2d');
    if (!c) return null;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    paint(c);
    return el;
  };

  function prepare(): void {
    size = { w: window.innerWidth, h: window.innerHeight };
    dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    draw = create({ ...size, rand: rng(id), layer });
  }

  function paint(): void {
    const now = performance.now();
    const dt = Math.min((now - last) / 1000, 1);
    last = now;
    if (animate) t += dt;
    progress = Math.min(1, progress + dt / EASE_S);
    if (!ctx || !draw) return;
    const frame: SceneFrame = { t, animate, ...blend(from, target, progress), sincePage: pageAt === null ? Infinity : t - pageAt };
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    draw(ctx, frame);
  }

  function cancel(): void {
    if (raf !== null) cancelAnimationFrame(raf);
    if (timer !== null) clearTimeout(timer);
    raf = null;
    timer = null;
  }
  function schedule(): void {
    if (stopped || document.hidden || raf !== null || timer !== null) return;
    if (animate) raf = requestAnimationFrame(onFrame);
    else if (progress < 1) timer = setTimeout(onTimer, CALM_MS);
  }
  function onFrame(): void {
    raf = null;
    if (performance.now() - last >= FRAME_MS) paint();
    schedule();
  }
  function onTimer(): void {
    timer = null;
    paint();
    schedule();
  }
  function onResize(): void {
    const sameWidth = window.innerWidth === size.w;
    if (sameWidth && Math.abs(window.innerHeight - size.h) < size.h * SMALL_HEIGHT_CHANGE) return;
    prepare();
    paint();
  }
  function onVisibility(): void {
    cancel();
    last = performance.now();
    schedule();
  }

  prepare();
  paint();
  schedule();
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisibility);

  return {
    update(inputs) {
      if (inputs.page !== page) {
        if (page !== undefined) pageAt = t;
        page = inputs.page;
      }
      const next = lookOf(inputs);
      if (JSON.stringify(next) === JSON.stringify(target)) return;
      from = blend(from, target, progress);
      target = next;
      progress = 0;
      if (!animate && timer === null) last = performance.now();
      schedule();
    },
    setAnimate(next) {
      if (next === animate) return;
      animate = next;
      cancel();
      last = performance.now();
      paint();
      schedule();
    },
    stop() {
      stopped = true;
      cancel();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
