import { clamp, fillMoon, glow, lerp, mix, rng, type SceneCreate } from '@dash/ui/scene-kit';
import { blob, drawTuft, foliage, hatch, inkTree, jit, makeTuft, paper, pen, spline, stillLayers, tint, wash, type Pal, type Pt } from './ink.js';

/** Centre line of the path from the bottom edge to the horizon, in 0..1 of the viewport. */
const PATH: Pt[] = [[0.41, 1.04], [0.53, 0.9], [0.45, 0.8], [0.55, 0.72], [0.5, 0.665], [0.535, 0.61]];

function layout(w: number, h: number): { T: number; u: number; horizon: number; win: { x: number; y: number; w: number; h: number } } {
  const T = Math.min(h, w * 0.85);
  const u = clamp(Math.min(w / 900, h / 600), 0.5, 2);
  return { T, u, horizon: h * 0.6, win: { x: w * 0.088, y: h * 0.67, w: T * 0.05, h: T * 0.08 } };
}

/** Half width of the path at a height: a track wide at the bottom, a thread at the horizon. */
const pathHalf = (y: number, h: number, horizon: number): number => lerp(1.2, h * 0.075, clamp((y - horizon) / (h - horizon)) ** 1.4);

function paintWood(c: CanvasRenderingContext2D, pal: Pal, w: number, h: number): void {
  const rand = rng('hundred-acre/wood/ink');
  const { T, u, horizon, win } = layout(w, h);
  paper(c, w, h, pal, rand);

  // The ground, a pale wash that stops where the pencil stopped.
  const edge: Pt[] = Array.from({ length: 9 }, (_, i): Pt => [(i / 8) * w * 1.1 - w * 0.05, horizon + jit(rand, h * 0.012)]);
  const ground: Pt[] = [...spline(edge, false, 6), [w * 1.05, h * 1.05], [-w * 0.05, h * 1.05]];
  wash(c, ground, pal.green, pal.night ? 0.32 : 0.15, rand, 8);
  wash(c, [[-10, h * 0.86], [w * 0.4, h * 0.82], [w * 0.8, h * 0.88], [w + 10, h * 0.84], [w + 10, h + 10], [-10, h + 10]], pal.amber, pal.night ? 0.07 : 0.12, rand, 8);

  // Far trees in haze.
  c.globalAlpha = pal.night ? 0.45 : 0.4;
  for (let i = 0; i < 11; i++) {
    inkTree(c, ((i + 0.3 + rand() * 0.4) / 11) * w, horizon + jit(rand, h * 0.012), T * (0.26 + rand() * 0.12), rand, pal, { crown: 0.26, detail: 0.6 });
  }
  c.globalAlpha = 1;

  // The path.
  const centre = spline(PATH.map((p): Pt => [p[0] * w, p[1] * h]), false, 10);
  const left: Pt[] = centre.map((p): Pt => [p[0] - pathHalf(p[1], h, horizon), p[1]]);
  const right: Pt[] = centre.map((p): Pt => [p[0] + pathHalf(p[1], h, horizon), p[1]]);
  const track = [...left, ...[...right].reverse()];
  wash(c, track, pal.night ? '#7a6548' : '#ecd9a6', pal.night ? 0.3 : 0.6, rand, 5);
  hatch(c, track, 75, 11 * u, rand, pal, { alpha: 0.12 });
  pen(c, left, rand, pal, { alpha: 0.65, w: 1.3, amp: 1.5, step: 14 });
  pen(c, right, rand, pal, { alpha: 0.65, w: 1.3, amp: 1.5, step: 14 });
  for (let i = 0; i < 26; i++) {
    const p = centre[Math.floor(rand() * centre.length)];
    if (!p) continue;
    const half = pathHalf(p[1], h, horizon);
    const s = clamp(half / (h * 0.075), 0.15, 1);
    pen(c, blob(rand, p[0] + jit(rand, half * 0.7), p[1] + jit(rand, 4), 6 * u * s, 3.5 * u * s, 6, 0.2), rand, pal, { closed: true, w: 0.9, amp: 0.4, passes: 1, alpha: 0.6 });
  }

  // Mid trees, either side of the path.
  const mids = [0.26, 0.36, 0.7, 0.8];
  for (const [i, x] of mids.entries()) {
    inkTree(c, x * w + jit(rand, w * 0.02), horizon + h * (0.07 + rand() * 0.07), T * (0.5 + rand() * 0.14), rand, pal, { crown: 0.22, lean: jit(rand, 0.02), width: 0.06 + (i % 2) * 0.01 });
  }

  // Wildflowers off the path.
  const nearest = (y: number): Pt => centre.reduce((best, p) => (Math.abs(p[1] - y) < Math.abs(best[1] - y) ? p : best), centre[0] ?? [w / 2, y]);
  for (let i = 0; i < Math.round(w / 30); i++) {
    const y = horizon + h * (0.06 + rand() * 0.34);
    const x = rand() * w;
    const p = nearest(y);
    if (Math.abs(x - p[0]) < pathHalf(y, h, horizon) * 1.3 + 12) continue;
    const s = lerp(0.5, 1.2, (y - horizon) / (h - horizon)) * u;
    const colour = rand() < 0.5 ? pal.rose : pal.amber;
    wash(c, blob(rand, x, y - 6 * s, 3.6 * s, 3 * s, 6, 0.15), colour, 0.8, rand, 1.5);
    pen(c, [[x, y], [x + jit(rand, 2), y - 6 * s]], rand, pal, { w: 0.9, alpha: 0.6, passes: 1, amp: 0.3 });
  }

  // The big trees at either side, their crowns reaching over the top of the picture.
  const fl = { x: w * 0.085, base: h * 1.04, H: T * 1.15 };
  inkTree(c, fl.x, fl.base, fl.H, rand, pal, { crown: 0.3, width: 0.078, lean: 0.01 });
  inkTree(c, w * 0.95, h * 1.05, T * 1.05, rand, pal, { crown: 0.28, width: 0.07, lean: -0.02 });
  foliage(c, w * 0.3, -h * 0.05, T * 0.17, rand, pal, { lobes: 6 });
  foliage(c, w * 0.66, -h * 0.05, T * 0.17, rand, pal, { lobes: 5 });

  // A little round window in the trunk: shuttered by day, a lantern behind it at night.
  const wx = fl.x + T * 0.012;
  const wy = win.y;
  const arch: Pt[] = [[wx - win.w / 2, wy + win.h / 2], [wx - win.w / 2, wy - win.h * 0.1], [wx - win.w * 0.35, wy - win.h * 0.42], [wx, wy - win.h / 2], [wx + win.w * 0.35, wy - win.h * 0.42], [wx + win.w / 2, wy - win.h * 0.1], [wx + win.w / 2, wy + win.h / 2]];
  const glass = spline(arch, false, 6);
  wash(c, [...glass], pal.night ? '#ffc861' : '#f3e2a4', pal.night ? 0.95 : 0.75, rand, 1);
  pen(c, glass, rand, pal, { closed: true, w: 1.8, amp: 0.8 });
  pen(c, [[wx, wy - win.h / 2], [wx, wy + win.h / 2]], rand, pal, { w: 1.2, amp: 0.5, passes: 1 });
  pen(c, [[wx - win.w / 2, wy + win.h * 0.05], [wx + win.w / 2, wy + win.h * 0.05]], rand, pal, { w: 1.2, amp: 0.5, passes: 1 });
  pen(c, [[wx - win.w * 0.62, wy + win.h * 0.58], [wx + win.w * 0.62, wy + win.h * 0.58]], rand, pal, { w: 2, amp: 0.8 });
  pen(c, [[wx - win.w * 0.2, wy + win.h * 0.7], [wx - win.w * 0.2, wy + win.h * 0.9], [wx + win.w * 0.3, wy + win.h * 0.9]], rand, pal, { w: 1, amp: 0.5, passes: 1, alpha: 0.5 });
}

/** The big wood: ink trees in sage wash with a path winding through; by night a lantern in a trunk and fireflies. */
export const createWood: SceneCreate = (setup) => {
  const { w, h } = setup;
  const { u, horizon, win } = layout(w, h);
  const still = stillLayers(setup, (c, pal) => paintWood(c, pal, w, h));

  const rand = rng('hundred-acre/wood/life');
  const tufts = Array.from({ length: Math.round(Math.min(220, (w * h) / 7000)) }, () => {
    const y = horizon + h * (0.02 + rand() ** 0.8 * 0.4);
    return makeTuft(rand, rand() * w, y, lerp(7, 20, (y - horizon) / (h - horizon)) * u);
  });
  const flies = Array.from({ length: Math.round(clamp((w * h) / 42000, 6, 30)) }, () => ({ x: rand() * w, y: h * (0.3 + rand() * 0.62), r: (14 + rand() * 40) * u, v: 0.25 + rand() * 0.5, p: rand() * 6.28 }));
  const leaves = Array.from({ length: 7 }, () => ({ x: rand() * w, off: rand() * (h + 60), v: 14 + rand() * 14, p: rand() * 6.28, s: (3 + rand() * 2) * u, amber: rand() < 0.5 }));

  return (ctx, f) => {
    still(ctx, f.night);
    ctx.lineCap = 'round';
    const grass = mix('#3b2d20', '#cfe0c0', f.night, 0.7);
    const gust = f.animate ? Math.max(0, Math.sin(f.t * 0.23)) * Math.sin(f.t * 1.4) * 0.05 : 0;
    for (const tf of tufts) drawTuft(ctx, tf, Math.sin(f.t * 1.1 + tf.phase + tf.x * 0.004) * 0.06 + gust, grass);

    const day = 1 - f.night;
    if (day > 0.02) {
      for (const l of leaves) {
        const y = (((l.off + f.t * l.v) % (h + 60)) + h + 60) % (h + 60) - 30;
        const x = l.x + Math.sin(f.t * 0.5 + l.p) * 26 * u;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(Math.sin(f.t * 0.7 + l.p) * 1.2);
        ctx.fillStyle = tint(l.amber ? '#d9a441' : '#8aa263', 0.8 * day);
        ctx.beginPath();
        ctx.ellipse(0, 0, l.s * 1.6, l.s * 0.8, 0, 0, 6.2832);
        ctx.fill();
        ctx.restore();
      }
    }
    if (f.night > 0.02) {
      const [mx, my, mr] = [w * 0.5, h * 0.2, 24 * u];
      glow(ctx, mx, my, mr * 6, '#cfe6d2', 0.3 * f.night);
      ctx.fillStyle = tint('#f4ecc8', 0.92 * f.night);
      fillMoon(ctx, mx, my, mr, f.moon);
      const flicker = f.animate ? 0.88 + 0.12 * Math.sin(f.t * 3.1) * Math.sin(f.t * 1.3) : 1;
      glow(ctx, win.x + w * 0.003, win.y, win.h * 3.4, '#ffb347', 0.5 * f.night * flicker);
      glow(ctx, win.x + w * 0.003, win.y + win.h * 0.2, win.h * 1.1, '#ffe2a0', 0.55 * f.night * flicker);
      for (const fl of flies) {
        const x = fl.x + Math.cos(f.t * fl.v + fl.p) * fl.r;
        const y = fl.y + Math.sin(f.t * fl.v * 1.3 + fl.p * 2) * fl.r * 0.6;
        const p = 0.5 + 0.5 * Math.sin(f.t * 0.9 + fl.p * 3);
        glow(ctx, x, y, 9 * u + p * 5 * u, '#ffe08a', f.night * (0.25 + p * 0.65));
        ctx.fillStyle = tint('#fff4c4', f.night * (0.4 + p * 0.6));
        ctx.fillRect(x - 1, y - 1, 2, 2);
      }
    }
  };
};
