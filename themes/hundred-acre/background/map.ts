import { clamp, glow, lerp, rng, type SceneCreate } from '@dash/ui/scene-kit';
import { bee, blob, hatch, inkTree, jit, paper, palette, pen, penText, penWidth, resample, spline, stillLayers, stipple, tint, wash, type Pal, type Pt } from './ink.js';

// An invented wood, in 0..1 of the page. The path crosses the stream on the bridge and ends at the honey tree.
const STREAM: Pt[] = [[-0.03, 0.36], [0.12, 0.42], [0.26, 0.38], [0.4, 0.43], [0.5, 0.52], [0.6, 0.6], [0.74, 0.62], [0.88, 0.7], [1.03, 0.8]];
const PATH: Pt[] = [[0.1, 0.95], [0.2, 0.85], [0.3, 0.76], [0.4, 0.67], [0.465, 0.59], [0.485, 0.505], [0.5, 0.42], [0.56, 0.36], [0.66, 0.315], [0.76, 0.285], [0.83, 0.29]];
const WOOD: Pt[] = [[0.06, 0.1], [0.12, 0.07], [0.19, 0.11], [0.09, 0.17], [0.16, 0.2], [0.24, 0.16], [0.05, 0.24], [0.13, 0.27], [0.22, 0.25], [0.3, 0.1]];
const LONE: Pt[] = [[0.62, 0.46], [0.69, 0.52], [0.92, 0.47], [0.95, 0.58], [0.08, 0.72], [0.06, 0.58], [0.42, 0.85], [0.56, 0.93], [0.6, 0.8], [0.4, 0.16], [0.47, 0.1]];

function geometry(w: number, h: number): { u: number; at: (p: Pt) => Pt; stream: Pt[]; path: Pt[]; bridge: Pt; tree: Pt } {
  const u = clamp(Math.min(w / 900, h / 600), 0.55, 1.8);
  const [fx, fy, fw, fh] = [w * 0.05, h * 0.06, w * 0.9, h * 0.88];
  const at = (p: Pt): Pt => [fx + p[0] * fw, fy + p[1] * fh];
  return { u, at, stream: spline(STREAM.map(at), false, 10), path: spline(PATH.map(at), false, 10), bridge: at([0.485, 0.505]), tree: at([0.875, 0.31]) };
}

function ribbon(pts: readonly Pt[], half: (i: number) => number): [Pt[], Pt[]] {
  const l: Pt[] = [];
  const r: Pt[] = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)] ?? p;
    const b = pts[Math.min(pts.length - 1, i + 1)] ?? p;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len];
    l.push([p[0] + nx * half(i), p[1] + ny * half(i)]);
    r.push([p[0] - nx * half(i), p[1] - ny * half(i)]);
  });
  return [l, r];
}

function label(c: CanvasRenderingContext2D, text: string, cx: number, y: number, size: number, rand: () => number, pal: Pal): void {
  penText(c, text, cx - penWidth(text, size) / 2, y, size, rand, pal, { alpha: 0.8 });
}

function thistle(c: CanvasRenderingContext2D, x: number, y: number, s: number, rand: () => number, pal: Pal): void {
  pen(c, [[x, y], [x + jit(rand, 3 * s), y - 16 * s], [x + jit(rand, 4 * s), y - 26 * s]], rand, pal, { w: 1.2, amp: 0.6, passes: 1 });
  pen(c, [[x, y - 9 * s], [x - 8 * s, y - 14 * s]], rand, pal, { w: 1, amp: 0.4, passes: 1, alpha: 0.7 });
  const hx = x + jit(rand, 2);
  const hy = y - 29 * s;
  wash(c, blob(rand, hx, hy - 3 * s, 5 * s, 5 * s, 6, 0.1), pal.night ? '#a56f93' : '#c68aa8', 0.85, rand, 1.5);
  c.strokeStyle = tint(pal.ink, 0.75);
  c.lineWidth = 1;
  c.beginPath();
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI + (i / 6) * Math.PI;
    c.moveTo(hx + Math.cos(a) * 4 * s, hy + Math.sin(a) * 3 * s - 1);
    c.lineTo(hx + Math.cos(a) * 8 * s, hy + Math.sin(a) * 7 * s - 2);
  }
  c.stroke();
  pen(c, [[hx - 5 * s, hy + 1 * s], [hx, hy + 5 * s], [hx + 5 * s, hy + 1 * s]], rand, pal, { w: 1, amp: 0.3, passes: 1 });
}

function paintMap(c: CanvasRenderingContext2D, pal: Pal, w: number, h: number): void {
  const rand = rng('hundred-acre/map/ink');
  const { u, at, stream, bridge, tree } = geometry(w, h);
  paper(c, w, h, pal, rand);

  // A hand-ruled frame, drawn twice and not quite closed.
  for (const [i, m] of [0.016, 0.026].entries()) {
    const [x0, y0, x1, y1] = [w * m, h * m * 1.4, w * (1 - m), h * (1 - m * 1.4)];
    pen(c, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], rand, pal, { closed: true, w: i === 0 ? 2.2 : 1, amp: 1.6, alpha: 0.7 });
  }

  // The stream, wider downhill.
  const [sl, sr] = ribbon(stream, (i) => lerp(9, 17, i / stream.length) * u);
  const bank = [...sl, ...[...sr].reverse()];
  wash(c, bank, pal.water, pal.night ? 0.6 : 0.6, rand, 4);
  pen(c, sl, rand, pal, { w: 1.4, amp: 1.2, step: 12 });
  pen(c, sr, rand, pal, { w: 1.4, amp: 1.2, step: 12 });

  // The wood.
  for (const p of WOOD) {
    const [x, y] = at(p);
    inkTree(c, x, y, 62 * u + rand() * 22 * u, rand, pal, { crown: 0.34, width: 0.07, lean: jit(rand, 0.02), detail: 0.7 });
  }
  const wood = at([0.17, 0.33]);
  label(c, 'THE WOOD', wood[0], wood[1], 14 * u, rand, pal);
  for (const p of LONE) {
    const [x, y] = at(p);
    inkTree(c, x, y, 44 * u + rand() * 14 * u, rand, pal, { crown: 0.34, width: 0.07, lean: jit(rand, 0.02), detail: 0.6 });
  }

  // A low hill, hatched on its shady side.
  const [hx, hy] = at([0.52, 0.17]);
  const hill: Pt[] = spline([[hx - 90 * u, hy + 18 * u], [hx - 50 * u, hy - 12 * u], [hx, hy - 24 * u], [hx + 52 * u, hy - 10 * u], [hx + 95 * u, hy + 18 * u]], false, 8);
  wash(c, [...hill, [hx + 95 * u, hy + 20 * u], [hx - 90 * u, hy + 20 * u]], pal.green, 0.35, rand, 3);
  hatch(c, [...hill.filter((p) => p[0] > hx + 8 * u), [hx + 95 * u, hy + 20 * u], [hx + 8 * u, hy + 20 * u]], 70, 5 * u, rand, pal, { alpha: 0.35 });
  pen(c, hill, rand, pal, { w: 1.6, amp: 1.2 });

  // A little house with a chimney, the smoke is drawn live.
  const [ox, oy] = at([0.3, 0.215]);
  const hs = 26 * u;
  wash(c, [[ox - hs, oy], [ox + hs, oy], [ox + hs, oy - hs * 0.8], [ox - hs, oy - hs * 0.8]], pal.rose, 0.55, rand, 2);
  wash(c, [[ox - hs * 1.2, oy - hs * 0.75], [ox, oy - hs * 1.5], [ox + hs * 1.2, oy - hs * 0.75]], pal.amber, 0.6, rand, 2);
  pen(c, [[ox - hs, oy], [ox - hs, oy - hs * 0.8], [ox + hs, oy - hs * 0.8], [ox + hs, oy], [ox - hs, oy]], rand, pal, { w: 1.4, amp: 0.8 });
  pen(c, [[ox - hs * 1.2, oy - hs * 0.75], [ox, oy - hs * 1.5], [ox + hs * 1.2, oy - hs * 0.75]], rand, pal, { w: 1.4, amp: 0.8 });
  pen(c, [[ox + hs * 0.55, oy - hs * 1.1], [ox + hs * 0.55, oy - hs * 1.6], [ox + hs * 0.85, oy - hs * 1.6], [ox + hs * 0.85, oy - hs * 1.0]], rand, pal, { w: 1.2, amp: 0.5 });
  pen(c, [[ox - hs * 0.3, oy], [ox - hs * 0.3, oy - hs * 0.5], [ox + hs * 0.1, oy - hs * 0.5], [ox + hs * 0.1, oy]], rand, pal, { w: 1.2, amp: 0.4 });

  // Sandy pit: a hollow, stippled, shaded along its far lip.
  const [px, py] = at([0.2, 0.63]);
  const pit = blob(rand, px, py, 78 * u, 38 * u, 10, 0.12);
  wash(c, pit, pal.night ? '#a8895a' : '#ecd49a', 0.7, rand, 4);
  stipple(c, px, py + 6 * u, 70 * u, 30 * u, Math.round(170 * u), rand, pal, 0.5);
  hatch(c, pit.filter((p) => p[1] < py - 6 * u), 20, 4 * u, rand, pal, { alpha: 0.3 });
  pen(c, pit, rand, pal, { closed: true, w: 1.5, amp: 1.6 });
  label(c, 'SANDY PIT', px, py + 62 * u, 14 * u, rand, pal);

  // Thistles.
  const [tx, ty] = at([0.74, 0.8]);
  for (let i = 0; i < 7; i++) thistle(c, tx + (i - 3) * 20 * u + jit(rand, 6), ty + jit(rand, 14 * u), u * (0.8 + rand() * 0.4), rand, pal);
  label(c, 'THISTLES', tx, ty + 34 * u, 14 * u, rand, pal);

  // The bridge, laid along the path.
  const [bx, by] = bridge;
  const [bl, bw] = [58 * u, 17 * u];
  const deck: Pt[] = [[bx - bw, by - bl], [bx + bw, by - bl], [bx + bw, by + bl], [bx - bw, by + bl]];
  wash(c, deck, pal.night ? '#8a6a44' : '#d9b27c', 0.85, rand, 2);
  for (let i = 0; i <= 7; i++) pen(c, [[bx - bw, by - bl + (i / 7) * bl * 2], [bx + bw, by - bl + (i / 7) * bl * 2 + jit(rand, 2)]], rand, pal, { w: 1, amp: 0.5, passes: 1, alpha: 0.6 });
  for (const side of [-1, 1]) {
    pen(c, [[bx + side * bw, by - bl], [bx + side * bw, by + bl]], rand, pal, { w: 2, amp: 0.7 });
    for (let i = 0; i <= 4; i++) pen(c, [[bx + side * bw, by - bl + (i / 4) * bl * 2], [bx + side * (bw + 7 * u), by - bl + (i / 4) * bl * 2 - 3 * u]], rand, pal, { w: 1.4, amp: 0.4, passes: 1 });
  }
  label(c, 'BRIDGE', bx - bw - 62 * u, by + 4 * u, 14 * u, rand, pal);

  // The honey tree, taller than the rest, with a dark hollow and a thread of honey.
  inkTree(c, tree[0], tree[1], 150 * u, rand, pal, { crown: 0.33, width: 0.075 });
  const [hx2, hy2] = [tree[0] + 2 * u, tree[1] - 60 * u];
  wash(c, blob(rand, hx2, hy2, 7 * u, 10 * u, 7, 0.1), pal.night ? '#1a0f06' : '#4b3524', 0.85, rand, 1);
  pen(c, [[hx2, hy2 + 10 * u], [hx2 + 2 * u, hy2 + 22 * u], [hx2 + 1 * u, hy2 + 30 * u]], rand, pal, { w: 2.2, amp: 0.6, passes: 1, colour: pal.amber, alpha: 0.95 });
  label(c, 'HONEY TREE', tree[0], tree[1] + 28 * u, 14 * u, rand, pal);

  // Compass rose.
  const [kx, ky] = at([0.915, 0.88]);
  const k = 38 * u;
  pen(c, blob(rand, kx, ky, k, k, 12, 0.03), rand, pal, { closed: true, w: 1.2, amp: 0.8, alpha: 0.6 });
  const star: Pt[] = [[kx, ky - k * 1.25], [kx + k * 0.2, ky - k * 0.2], [kx + k * 0.9, ky], [kx + k * 0.2, ky + k * 0.2], [kx, ky + k * 1.1], [kx - k * 0.2, ky + k * 0.2], [kx - k * 0.9, ky], [kx - k * 0.2, ky - k * 0.2]];
  wash(c, star, pal.amber, 0.55, rand, 2);
  pen(c, star, rand, pal, { closed: true, w: 1.3, amp: 0.7 });
  penText(c, 'N', kx - 6 * u, ky - k * 1.4, 13 * u, rand, pal, { alpha: 0.9 });

  // Title ribbon.
  const [rx, ry] = at([0.17, 0.955]);
  const title = 'A MAP OF THE WOOD';
  const tw = penWidth(title, 12 * u);
  pen(c, [[rx - 14 * u, ry - 20 * u], [rx + tw + 10 * u, ry - 22 * u], [rx + tw + 4 * u, ry - 3 * u], [rx + tw + 10 * u, ry + 12 * u], [rx - 14 * u, ry + 10 * u], [rx - 8 * u, ry - 5 * u]], rand, pal, { closed: true, w: 1.2, amp: 0.8, alpha: 0.6 });
  penText(c, title, rx, ry, 12 * u, rand, pal, { alpha: 0.85 });
}

/** An invented storybook map, drawn on a cream page; the dotted path walks, the smoke rises, bees visit the honey tree. */
export const createMap: SceneCreate = (setup) => {
  const { w, h } = setup;
  const { u, at, stream, path, tree } = geometry(w, h);
  const still = stillLayers(setup, (c, pal) => paintMap(c, pal, w, h));
  const rand = rng('hundred-acre/map/life');
  const dots = resample(path, 5).map((p): Pt => [p[0] + jit(rand, 1.3), p[1] + jit(rand, 1.3)]);
  const ripples = Array.from({ length: 9 }, (_, i) => ({ p: stream[Math.floor(((i + 0.5) / 9) * (stream.length - 2))] ?? [0, 0], phase: rand() * 6.28 }));
  const bees = Array.from({ length: 3 }, (_, i) => ({ rx: (26 + i * 12) * u, ry: (16 + i * 6) * u, v: 0.7 + i * 0.25, p: i * 2.1 }));
  const chimney = at([0.3, 0.215]);

  return (ctx, f) => {
    still(ctx, f.night);
    const inkC = (a: number): string => tint(f.night > 0.5 ? '#eadcb6' : '#3b2d20', a);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 3 * u;
    ctx.strokeStyle = inkC(0.8);
    ctx.setLineDash([0.1, 11 * u]);
    ctx.lineDashOffset = f.animate ? -f.t * 6 * u : 0;
    ctx.beginPath();
    dots.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.stroke();
    ctx.restore();

    ctx.lineWidth = 1;
    for (const r of ripples) {
      const a = 0.25 + 0.3 * (0.5 + 0.5 * Math.sin(f.t * 0.9 + r.phase));
      ctx.strokeStyle = inkC(a);
      ctx.beginPath();
      ctx.moveTo(r.p[0] - 7 * u, r.p[1]);
      ctx.quadraticCurveTo(r.p[0] - 3 * u, r.p[1] - 3 * u, r.p[0], r.p[1]);
      ctx.quadraticCurveTo(r.p[0] + 3 * u, r.p[1] + 3 * u, r.p[0] + 7 * u, r.p[1]);
      ctx.stroke();
    }

    // Smoke from the chimney.
    const sx = chimney[0] + 26 * u * 0.7;
    const sy = chimney[1] - 26 * u * 1.7;
    for (let i = 0; i < 4; i++) {
      const p = ((f.t * 0.12 + i / 4) % 1 + 1) % 1;
      ctx.strokeStyle = inkC(0.5 * (1 - p));
      ctx.beginPath();
      ctx.arc(sx + Math.sin(p * 5 + i) * 6 * u, sy - p * 40 * u, (2 + p * 5) * u, 0, 6.2832);
      ctx.stroke();
    }

    const beePal = f.night > 0.5 ? palette(true) : palette(false);
    for (const b of bees) {
      const a = f.t * b.v + b.p;
      bee(ctx, tree[0] + Math.sin(a) * b.rx, tree[1] - 100 * u + Math.sin(a * 2) * b.ry, 7 * u, 0.5 + 0.5 * Math.sin(f.t * 40 + b.p), beePal, 1);
    }

    if (f.night > 0.02) {
      const flicker = f.animate ? 0.9 + 0.1 * Math.sin(f.t * 2.3) * Math.sin(f.t * 5.1) : 1;
      glow(ctx, w * 0.5, h * 0.5, Math.max(w, h) * 0.55, '#ffb347', 0.2 * f.night * flicker);
    }
  };
};
