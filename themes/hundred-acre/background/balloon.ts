import { clamp, fillMoon, glow, rng, type SceneCreate } from '@dash/ui/scene-kit';
import { bee, blob, cloud, foliage, hatch, jit, paper, pen, penText, spline, stillLayers, tint, wash, palette, type Pal, type Pt } from './ink.js';

const CLOUD_X = [0.62, 0.05, 0.82, 0.28];

function layout(w: number, h: number): { u: number; T: number } {
  return { u: clamp(Math.min(w / 900, h / 600), 0.55, 1.8), T: Math.min(h, w * 0.85) };
}

/** The pot of honey: a round jar, a paper scrap with a word on it, honey creeping over the lip. */
function pot(c: CanvasRenderingContext2D, x: number, y: number, s: number, rand: () => number, pal: Pal): void {
  const body: Pt[] = spline([[x - 11 * s, y - 20 * s], [x - 17 * s, y - 10 * s], [x - 16 * s, y - 2 * s], [x - 8 * s, y + 1 * s], [x + 8 * s, y + 1 * s], [x + 16 * s, y - 2 * s], [x + 17 * s, y - 10 * s], [x + 11 * s, y - 20 * s]], false, 6);
  wash(c, body, pal.night ? '#a06a2c' : '#d9a24a', 0.85, rand, 1.5);
  pen(c, body, rand, pal, { w: 1.5, amp: 0.5 });
  pen(c, [[x - 12 * s, y - 20 * s], [x - 8 * s, y - 24 * s], [x + 8 * s, y - 24 * s], [x + 12 * s, y - 20 * s], [x - 12 * s, y - 20 * s]], rand, pal, { w: 1.3, amp: 0.4 });
  wash(c, [[x - 12 * s, y - 14 * s], [x + 12 * s, y - 14 * s], [x + 12 * s, y - 5 * s], [x - 12 * s, y - 5 * s]], pal.night ? '#d9c9a0' : '#f8f1df', 0.95, rand, 0.5);
  penText(c, 'HUNNY', x - 11.4 * s, y - 6.4 * s, 4.2 * s, rand, pal, { alpha: 0.85, w: 0.8 });
  pen(c, [[x - 4 * s, y - 24 * s], [x - 5 * s, y - 20 * s], [x - 5 * s, y - 16 * s]], rand, pal, { w: 2, amp: 0.3, passes: 1, colour: pal.amber, alpha: 0.9 });
}

function paintSky(c: CanvasRenderingContext2D, pal: Pal, w: number, h: number): void {
  const rand = rng('hundred-acre/balloon/ink');
  const { u, T } = layout(w, h);
  paper(c, w, h, pal, rand);

  // Sky in broad horizontal strokes of the brush, paler the lower they go.
  for (let i = 0; i < 6; i++) {
    const y0 = h * (-0.05 + i * 0.14);
    const edge = (y: number): Pt[] => Array.from({ length: 9 }, (_, k): Pt => [(k / 8) * w * 1.1 - w * 0.05, y + jit(rand, h * 0.02)]);
    const poly: Pt[] = [...spline(edge(y0), false, 6), ...spline(edge(y0 + h * 0.2), false, 6).reverse()];
    wash(c, poly, pal.sky, (pal.night ? 0.36 : 0.3) * (1 - i * 0.14), rand, 6);
  }
  c.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const y = h * (0.04 + rand() * 0.7);
    const x = rand() * w * 0.9;
    pen(c, [[x, y], [x + w * (0.1 + rand() * 0.2), y + jit(rand, 3)]], rand, pal, { w: 0.9, alpha: 0.14, passes: 1, amp: 1.2, step: 20 });
  }

  // The top of a tree, reaching up at the bottom of the picture with a branch of honey pots.
  const bx = w * 0.86;
  const by = h * 1.02;
  const trunk: Pt[] = spline([[bx - T * 0.05, by], [bx - T * 0.04, h * 0.9], [bx - T * 0.03, h * 0.8]], false, 6);
  const trunkR: Pt[] = spline([[bx + T * 0.05, by], [bx + T * 0.04, h * 0.9], [bx + T * 0.03, h * 0.8]], false, 6);
  wash(c, [...trunk, ...[...trunkR].reverse()], pal.night ? '#6b5a44' : '#c9a77a', 0.5, rand, 2);
  pen(c, trunk, rand, pal, { w: 1.6, amp: 1 });
  pen(c, trunkR, rand, pal, { w: 1.6, amp: 1 });
  const branchY = h * 0.84;
  const tipX = w * 0.5;
  const branch: Pt[] = spline([[bx - T * 0.03, branchY + T * 0.03], [w * 0.74, branchY - T * 0.01], [w * 0.62, branchY - T * 0.05], [tipX, branchY - T * 0.07]], false, 8);
  const branchTop: Pt[] = branch.map((p): Pt => [p[0], p[1] - T * 0.012]);
  wash(c, [...branchTop, ...[...branch].reverse()], pal.night ? '#6b5a44' : '#c9a77a', 0.5, rand, 1.5);
  pen(c, branch, rand, pal, { w: 1.6, amp: 0.8 });
  pen(c, branchTop, rand, pal, { w: 1.4, amp: 0.8 });
  for (const [k, tw] of [[0.6, 1], [0.35, -1]] as const) {
    const p = branch[Math.floor(branch.length * k)] ?? [bx, branchY];
    pen(c, spline([[p[0], p[1]], [p[0] - 24 * u, p[1] - 24 * u * tw], [p[0] - 40 * u, p[1] - 56 * u * tw]], false, 6), rand, pal, { w: 1.2, amp: 0.8, passes: 1 });
  }
  foliage(c, bx, h * 0.84, T * 0.22, rand, pal, { lobes: 7 });
  foliage(c, bx - T * 0.34, h * 1.02, T * 0.19, rand, pal, { lobes: 6 });
  foliage(c, bx + T * 0.2, h * 0.98, T * 0.15, rand, pal, { lobes: 5 });
  foliage(c, w * 0.06, h * 1.04, T * 0.17, rand, pal, { lobes: 6 });
  foliage(c, w * 0.22, h * 1.08, T * 0.13, rand, pal, { lobes: 5 });
  for (const k of [0.18, 0.42, 0.7]) {
    const p = branch[Math.floor(branch.length * k)] ?? [bx, branchY];
    pot(c, p[0], p[1] - T * 0.004, 1.3 * u, rand, pal);
  }
}

function paintBalloon(c: CanvasRenderingContext2D, pal: Pal, bw: number, bh: number, u: number): void {
  const rand = rng('hundred-acre/balloon/body');
  const [cx, cy, rx, ry] = [bw / 2, 62 * u, 46 * u, 58 * u];
  const body = blob(rand, cx, cy, rx, ry, 10, 0.03).map((p): Pt => [p[0], p[1] < cy ? p[1] : p[1] - (p[1] - cy) * 0.18 * (1 - Math.abs(p[0] - cx) / rx)]);
  wash(c, body, pal.night ? '#0b1b24' : '#7ea4c8', pal.night ? 1 : 0.88, rand, 4);
  if (!pal.night) {
    hatch(c, body.filter((p) => p[0] > cx + rx * 0.15), 62, 5 * u, rand, pal, { alpha: 0.28 });
    wash(c, blob(rand, cx - rx * 0.35, cy - ry * 0.35, rx * 0.16, ry * 0.26, 6, 0.1), '#ffffff', 0.55, rand, 1);
  }
  pen(c, body, rand, pal, { closed: true, w: 1.8, amp: 1.1, alpha: pal.night ? 0.55 : 0.9 });
  if (pal.night) {
    c.lineCap = 'round';
    c.strokeStyle = tint('#f3e8c8', 0.85);
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(cx, cy, rx * 0.93, ry * 0.93, 0, Math.PI * 0.62, Math.PI * 1.1);
    c.stroke();
  }
  const kx = cx;
  const ky = cy + ry * 0.86;
  pen(c, [[kx - 5 * u, ky + 6 * u], [kx, ky - 1 * u], [kx + 5 * u, ky + 6 * u], [kx - 5 * u, ky + 6 * u]], rand, pal, { w: 1.3, amp: 0.4, closed: false });
  pen(c, spline([[kx, ky + 6 * u], [kx + 6 * u, ky + 36 * u], [kx - 5 * u, ky + 74 * u], [kx + 4 * u, ky + 116 * u], [kx - 2 * u, bh - 8]], false, 8), rand, pal, { w: 1.1, amp: 0.5, passes: 1, alpha: pal.night ? 0.8 : 0.75 });
}

/** A wide sky, one blue balloon drifting, bees about their business and the top of a tree; the moon and stars by night. */
export const createBalloon: SceneCreate = (setup) => {
  const { w, h } = setup;
  const { u } = layout(w, h);
  const still = stillLayers(setup, (c, pal) => paintSky(c, pal, w, h));
  const [sw, sh] = [100 * u, 270 * u];
  const balloon = stillLayers(setup, (c, pal) => paintBalloon(c, pal, sw, sh, u), sw, sh);
  const clouds = Array.from({ length: 4 }, (_, i) => {
    const [cw, ch] = [(190 + i * 40) * u, (110 + (i % 2) * 24) * u];
    const rand = rng(`hundred-acre/balloon/cloud${i}`);
    return { w: cw, h: ch, y: h * (0.1 + i * 0.13 + (i % 2) * 0.04), x0: (CLOUD_X[i] ?? 0.5) * w, v: 3 + i * 1.2, draw: stillLayers(setup, (c, pal) => cloud(c, cw / 2, ch * 0.58, cw * 0.86, ch * 0.5, rand, pal), cw, ch) };
  });
  const rand = rng('hundred-acre/balloon/life');
  const stars = Array.from({ length: Math.round(clamp((w * h) / 16000, 20, 90)) }, () => ({ x: rand() * w, y: rand() * h * 0.78, s: 0.8 + rand() * 1.6, p: rand() * 6.28 }));
  const bees = Array.from({ length: 4 }, (_, i) => ({ cx: w * (0.5 + i * 0.07), cy: h * (0.48 + (i % 2) * 0.1), rx: (60 + i * 26) * u, ry: (26 + i * 8) * u, v: 0.45 + i * 0.12, p: i * 1.7 }));
  const bee0 = (b: (typeof bees)[number], t: number): Pt => [b.cx + Math.sin(t * b.v + b.p) * b.rx, b.cy + Math.sin(t * b.v * 2.1 + b.p) * b.ry];

  return (ctx, f) => {
    still(ctx, f.night);
    const day = 1 - f.night;
    if (day > 0.02) glow(ctx, w * 0.16, h * 0.08, Math.max(w, h) * 0.45, '#ffe19a', 0.4 * day);
    if (f.night > 0.02) {
      for (const s of stars) {
        ctx.fillStyle = tint('#f3e8c8', f.night * (0.35 + 0.45 * (0.5 + 0.5 * Math.sin(f.t * 0.9 + s.p))));
        ctx.fillRect(s.x, s.y, s.s, s.s);
        if (s.s > 1.9) ctx.fillRect(s.x - 1.5, s.y + s.s / 2 - 0.3, s.s + 3, 0.7);
      }
      const [mx, my, mr] = [w * 0.78, h * 0.2, clamp(Math.min(w, h) * 0.06, 20, 70)];
      glow(ctx, mx, my, mr * 4, '#f2e2a8', 0.35 * f.night);
      ctx.strokeStyle = tint('#eadcb6', 0.35 * f.night);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(mx, my, mr, 0, 6.2832);
      ctx.stroke();
      ctx.fillStyle = tint('#f6ecc6', 0.95 * f.night);
      fillMoon(ctx, mx, my, mr, f.moon);
    }

    for (const cl of clouds) {
      const x = ((((cl.x0 + f.t * cl.v) % (w + cl.w * 2)) + w + cl.w * 2) % (w + cl.w * 2)) - cl.w;
      cl.draw(ctx, f.night, x, cl.y);
    }

    // The balloon drifts a little to and fro and sways on its string.
    const bx = w * 0.4 + Math.sin(f.t * 0.07) * w * 0.07;
    const by = h * 0.2 + Math.sin(f.t * 0.23) * h * 0.02;
    ctx.save();
    ctx.translate(bx, by + 60 * u);
    ctx.rotate(Math.sin(f.t * 0.4) * 0.04);
    balloon(ctx, f.night, -sw / 2, -60 * u);
    ctx.restore();

    if (day > 0.02) {
      const pal = palette(false);
      for (const b of bees) {
        for (let k = 5; k >= 1; k--) {
          const q = bee0(b, f.t - k * 0.22);
          ctx.fillStyle = tint('#3b2d20', day * (0.5 - k * 0.07));
          ctx.fillRect(q[0], q[1], 1.6, 1.6);
        }
        const q = bee0(b, f.t);
        bee(ctx, q[0], q[1], 9 * u, 0.5 + 0.5 * Math.sin(f.t * 40 + b.p), pal, day);
      }
    }
  };
};
