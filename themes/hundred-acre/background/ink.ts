// The pen and the paintbox of this theme: scratchy ink lines with a wobble, pale washes that slip past them, hatching and
// hand lettering. Everything draws with a seeded `rand`, so a scene looks the same on every mount and in day and night.
import { lerp, mix, type SceneSetup } from '@dash/ui/scene-kit';

export type Pt = readonly [number, number];
export type Rand = () => number;

export interface Pal {
  night: boolean;
  paper: string;
  paper2: string;
  ink: string;
  amber: string;
  green: string;
  deep: string;
  sky: string;
  rose: string;
  water: string;
}

export const palette = (night: boolean): Pal =>
  night
    ? { night, paper: '#0f1d22', paper2: '#08141a', ink: '#eadcb6', amber: '#f0b04a', green: '#3d6a52', deep: '#24463a', sky: '#24506a', rose: '#8a5a4e', water: '#2f6784' }
    : { night, paper: '#f8f1df', paper2: '#e9dcb8', ink: '#3b2d20', amber: '#e8b04c', green: '#9bae72', deep: '#6f8b55', sky: '#a6c3d8', rose: '#e0a68c', water: '#8fb5cc' };

/** `#rrggbb` with an alpha. */
export const tint = (hex: string, alpha: number): string => mix(hex, hex, 0, alpha);
export const jit = (rand: Rand, amp: number): number => (rand() - 0.5) * 2 * amp;
export const pick = <T>(rand: Rand, items: readonly T[], fallback: T): T => items[Math.floor(rand() * items.length)] ?? fallback;

/** Points every `step` pixels along a polyline. */
export function resample(pts: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (!a || !b) continue;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]);
  }
  const last = pts[pts.length - 1];
  if (last) out.push(last);
  return out;
}

/** A smooth curve through the points (Catmull-Rom), as a dense polyline. */
export function spline(pts: readonly Pt[], closed = false, seg = 8): Pt[] {
  const n = pts.length;
  if (n < 3) return [...pts];
  const at = (i: number): Pt => pts[closed ? ((i % n) + n) % n : Math.min(n - 1, Math.max(0, i))] ?? [0, 0];
  const out: Pt[] = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < seg; k++) {
      const t = k / seg;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  if (!closed) out.push(at(n - 1));
  return out;
}

/** Wobbly closed or open outline of a set of points, ready to stroke or fill. */
function trace(c: CanvasRenderingContext2D, pts: readonly Pt[], rand: Rand, amp: number, step: number, closed: boolean): void {
  const p = resample(closed ? [...pts, pts[0] ?? [0, 0]] : pts, step).map((q): Pt => [q[0] + jit(rand, amp), q[1] + jit(rand, amp)]);
  const first = p[0];
  if (!first) return;
  c.beginPath();
  c.moveTo(first[0], first[1]);
  for (let i = 1; i + 1 < p.length; i++) {
    const a = p[i];
    const b = p[i + 1];
    if (a && b) c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const last = p[p.length - 1];
  if (last && p.length > 1) c.lineTo(last[0], last[1]);
  if (closed) c.closePath();
}

export interface PenOptions {
  /** Wobble in pixels. */
  amp?: number;
  /** Line width. */
  w?: number;
  alpha?: number;
  /** Number of scratchy strokes laid over each other. */
  passes?: number;
  step?: number;
  closed?: boolean;
  colour?: string;
}

/** An ink line through the points: drawn twice or thrice, a little differently each time, like a pen going over it again. */
export function pen(c: CanvasRenderingContext2D, pts: readonly Pt[], rand: Rand, pal: Pal, o: PenOptions = {}): void {
  const { amp = 1.2, w = 1.4, alpha = 0.85, passes = 2, step = 9, closed = false } = o;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  for (let i = 0; i < passes; i++) {
    c.strokeStyle = tint(o.colour ?? pal.ink, alpha * (i === 0 ? 1 : 0.55));
    c.lineWidth = w * (i === 0 ? 1 : 0.7) * (0.85 + rand() * 0.3);
    trace(c, pts, rand, amp, step, closed);
    c.stroke();
  }
}

/** Irregular outline of an ellipse. */
export function blob(rand: Rand, cx: number, cy: number, rx: number, ry: number, n = 10, irregular = 0.16): Pt[] {
  const phase = rand() * 6.28;
  return spline(
    Array.from({ length: n }, (_, i): Pt => {
      const a = phase + (i / n) * 6.2832;
      const k = 1 + jit(rand, irregular);
      return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k];
    }),
    true,
    5,
  );
}

function fillPoly(c: CanvasRenderingContext2D, poly: readonly Pt[]): void {
  c.beginPath();
  poly.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])));
  c.closePath();
  c.fill();
}

/** Watercolour: two glazes that do not quite sit on the line, and a darker pool of pigment along the edge. */
export function wash(c: CanvasRenderingContext2D, poly: readonly Pt[], colour: string, alpha: number, rand: Rand, bleed = 4): void {
  const dx = jit(rand, bleed);
  const dy = jit(rand, bleed);
  c.save();
  c.translate(dx, dy);
  c.fillStyle = tint(colour, alpha);
  fillPoly(c, poly);
  c.translate(-dx * 1.7, -dy * 1.2);
  c.fillStyle = tint(colour, alpha * 0.55);
  fillPoly(c, poly);
  c.restore();
  c.save();
  c.translate(dx * 0.4, dy * 0.4);
  c.strokeStyle = tint(colour, alpha * 0.7);
  c.lineWidth = 1.6;
  c.beginPath();
  poly.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])));
  c.closePath();
  c.stroke();
  c.restore();
}

/** Parallel pen strokes inside a shape. */
export function hatch(c: CanvasRenderingContext2D, poly: readonly Pt[], angleDeg: number, gap: number, rand: Rand, pal: Pal, o: { alpha?: number; w?: number; cross?: boolean } = {}): void {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of poly) [x0, y0, x1, y1] = [Math.min(x0, p[0]), Math.min(y0, p[1]), Math.max(x1, p[0]), Math.max(y1, p[1])];
  if (!(x1 > x0)) return;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const r = Math.hypot(x1 - x0, y1 - y0) / 2;
  c.save();
  c.beginPath();
  poly.forEach((p, i) => (i === 0 ? c.moveTo(p[0], p[1]) : c.lineTo(p[0], p[1])));
  c.closePath();
  c.clip();
  c.lineCap = 'round';
  for (const extra of o.cross ? [0, 70] : [0]) {
    const a = ((angleDeg + extra) * Math.PI) / 180;
    const [ux, uy, vx, vy] = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)];
    c.strokeStyle = tint(pal.ink, o.alpha ?? 0.4);
    c.lineWidth = o.w ?? 0.9;
    c.beginPath();
    for (let d = -r; d < r; d += gap * (0.8 + rand() * 0.4)) {
      const len = r * (0.7 + rand() * 0.3);
      const sx = cx + vx * d + ux * -len + jit(rand, 1);
      const sy = cy + vy * d + uy * -len + jit(rand, 1);
      c.moveTo(sx, sy);
      c.lineTo(cx + vx * d + ux * len + jit(rand, 1), cy + vy * d + uy * len + jit(rand, 1));
    }
    c.stroke();
  }
  c.restore();
}

/** Dots of a sharp pencil, like sand. */
export function stipple(c: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number, count: number, rand: Rand, pal: Pal, alpha = 0.55): void {
  c.fillStyle = tint(pal.ink, alpha);
  for (let i = 0; i < count; i++) {
    const a = rand() * 6.28;
    const d = Math.sqrt(rand());
    c.fillRect(cx + Math.cos(a) * rx * d, cy + Math.sin(a) * ry * d, 1.3, 1.3);
  }
}

/** Cream paper with fibres, a few tea-coloured stains and darker corners. */
export function paper(c: CanvasRenderingContext2D, w: number, h: number, pal: Pal, rand: Rand): void {
  c.fillStyle = pal.paper;
  c.fillRect(0, 0, w, h);
  for (let i = 0; i < 5; i++) {
    const [sx, sy] = [rand() * w, rand() * h];
    const g = c.createRadialGradient(sx, sy, 0, sx, sy, Math.max(w, h) * (0.25 + rand() * 0.25));
    g.addColorStop(0, tint(pal.paper2, pal.night ? 0.5 : 0.4));
    g.addColorStop(1, tint(pal.paper2, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  c.lineWidth = 0.7;
  c.lineCap = 'round';
  const fibres = Math.min(900, Math.round((w * h) / 1800));
  for (let i = 0; i < fibres; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const a = rand() * 6.28;
    c.strokeStyle = tint(pal.night ? '#8fa89a' : '#a58e63', 0.1 + rand() * 0.12);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * (3 + rand() * 6), y + Math.sin(a) * (3 + rand() * 6));
    c.stroke();
  }
  const v = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.62);
  v.addColorStop(0, tint(pal.paper2, 0));
  v.addColorStop(1, tint(pal.paper2, pal.night ? 0.9 : 0.7));
  c.fillStyle = v;
  c.fillRect(0, 0, w, h);
}

/** A cluster of foliage: washes in sage, pen scallops around them with gaps in the line, a few curls inside. */
export function foliage(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, rand: Rand, pal: Pal, o: { lobes?: number; ink?: number; wash?: number } = {}): void {
  const lobes = o.lobes ?? 6;
  const parts = Array.from({ length: lobes }, (_, i) => {
    const a = (i / lobes) * 6.28 + rand();
    const d = i === 0 ? 0 : r * (0.35 + rand() * 0.3);
    return { x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d * 0.75, rx: r * (0.45 + rand() * 0.25), ry: r * (0.38 + rand() * 0.22) };
  });
  for (const [i, p] of parts.entries()) wash(c, blob(rand, p.x, p.y, p.rx, p.ry, 9, 0.12), i % 3 === 2 ? pal.deep : pal.green, o.wash ?? 0.42, rand, r * 0.07);
  for (const p of parts) {
    const n = 12;
    c.lineCap = 'round';
    c.strokeStyle = tint(pal.ink, o.ink ?? 0.8);
    c.lineWidth = 1.2;
    for (let i = 0; i < n; i++) {
      if (rand() < 0.28) continue;
      const a0 = (i / n) * 6.28;
      const a1 = ((i + 1) / n) * 6.28;
      const am = (a0 + a1) / 2;
      const k = 1 + jit(rand, 0.06);
      c.beginPath();
      c.moveTo(p.x + Math.cos(a0) * p.rx * k, p.y + Math.sin(a0) * p.ry * k);
      c.quadraticCurveTo(p.x + Math.cos(am) * p.rx * 1.2 * k, p.y + Math.sin(am) * p.ry * 1.2 * k, p.x + Math.cos(a1) * p.rx * k, p.y + Math.sin(a1) * p.ry * k);
      c.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const x = p.x + jit(rand, p.rx * 0.5);
      const y = p.y + jit(rand, p.ry * 0.5);
      const s = r * (0.08 + rand() * 0.08);
      c.strokeStyle = tint(pal.ink, 0.45);
      c.beginPath();
      c.moveTo(x - s, y);
      c.quadraticCurveTo(x, y - s * 1.2, x + s, y);
      c.stroke();
    }
  }
}

/** A tree in pen and wash: tapering trunk with bark strokes on its shady side, roots, a few branches and a crown. */
export function inkTree(c: CanvasRenderingContext2D, x: number, base: number, h: number, rand: Rand, pal: Pal, o: { crown?: number; width?: number; lean?: number; bare?: boolean; detail?: number } = {}): void {
  const tw = (o.width ?? 0.075) * h;
  const lean = (o.lean ?? 0) * h;
  const top = base - h * 0.62;
  const left: Pt[] = [[x - tw * 1.5, base + 2], [x - tw * 0.55, base - h * 0.08], [x - tw * 0.5 + lean * 0.3, base - h * 0.3], [x - tw * 0.38 + lean, top]];
  const right: Pt[] = [[x + tw * 1.5, base + 2], [x + tw * 0.55, base - h * 0.08], [x + tw * 0.5 + lean * 0.3, base - h * 0.3], [x + tw * 0.38 + lean, top]];
  const body = [...spline(left, false, 6), ...spline([...right].reverse(), false, 6)];
  wash(c, body, pal.night ? '#6b5a44' : '#c9a77a', 0.4, rand, tw * 0.15);
  hatch(c, body, 80, Math.max(3, tw * 0.28) / (o.detail ?? 1), rand, pal, { alpha: 0.32 });
  pen(c, spline(left, false, 6), rand, pal, { amp: tw * 0.05 + 0.6, w: 1.5 });
  pen(c, spline(right, false, 6), rand, pal, { amp: tw * 0.05 + 0.6, w: 1.5 });
  // Knot hole and bark scratches.
  const kx = x + lean * 0.4 + jit(rand, tw * 0.2);
  const ky = base - h * (0.18 + rand() * 0.15);
  pen(c, blob(rand, kx, ky, tw * 0.18, tw * 0.28, 6, 0.1), rand, pal, { closed: true, w: 1, amp: 0.5, passes: 1 });
  const branches = o.bare ? 4 : 3;
  for (let i = 0; i < branches; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const by = top + h * (0.02 + i * 0.07);
    const bx = x + lean;
    pen(c, spline([[bx, by + h * 0.04], [bx + side * h * 0.07, by - h * 0.02], [bx + side * h * 0.14, by - h * (0.07 + rand() * 0.04)]], false, 6), rand, pal, { w: 1.3, amp: 0.8 });
  }
  if (!o.bare) foliage(c, x + lean, top - h * 0.1, h * (o.crown ?? 0.3), rand, pal, { lobes: 7 });
}

/** One tuft of grass: blades as curved strokes. Returns what is needed to draw it again swaying. */
export interface Tuft {
  x: number;
  y: number;
  blades: Array<{ a: number; l: number; bend: number }>;
  phase: number;
}
export function makeTuft(rand: Rand, x: number, y: number, size: number): Tuft {
  const n = 4 + Math.floor(rand() * 3);
  return { x, y, phase: rand() * 6.28, blades: Array.from({ length: n }, (_, i) => ({ a: (i - (n - 1) / 2) * 0.28 + jit(rand, 0.08), l: size * (0.6 + rand() * 0.6), bend: jit(rand, 0.25) })) };
}
export function drawTuft(c: CanvasRenderingContext2D, tf: Tuft, sway: number, colour: string): void {
  c.strokeStyle = colour;
  c.lineWidth = 1.2;
  c.beginPath();
  for (const b of tf.blades) {
    const tipX = tf.x + Math.sin(b.a) * b.l + sway * b.l;
    const tipY = tf.y - Math.cos(b.a) * b.l;
    c.moveTo(tf.x + Math.sin(b.a) * 2, tf.y);
    c.quadraticCurveTo(tf.x + Math.sin(b.a) * b.l * 0.5 + b.bend * b.l * 0.4, tf.y - Math.cos(b.a) * b.l * 0.6, tipX, tipY);
  }
  c.stroke();
}

/** A scalloped, partly open cloud outline with a pale wash and a few strokes of shade underneath. */
export function cloud(c: CanvasRenderingContext2D, cx: number, cy: number, w: number, h: number, rand: Rand, pal: Pal): void {
  const spec: Array<[number, number, number]> = [[-0.4, 0.12, 0.3], [-0.2, -0.05, 0.42], [0.02, -0.16, 0.5], [0.23, -0.02, 0.4], [0.42, 0.12, 0.27]];
  const bumps = spec.map(([k, dy, r]) => ({ x: cx + k * w, y: cy + dy * h, r: r * h }));
  const white = pal.night ? '#3f6d86' : '#fbf8ee';
  const base: Pt[] = [[cx - w * 0.47, cy + h * 0.3], [cx - w * 0.2, cy + h * 0.36], [cx + w * 0.22, cy + h * 0.35], [cx + w * 0.47, cy + h * 0.3]];
  for (const b of bumps) wash(c, blob(rand, b.x, b.y, b.r, b.r, 8, 0.05), white, pal.night ? 0.55 : 0.9, rand, 2);
  wash(c, [...base, [cx + w * 0.47, cy + h * 0.05], [cx - w * 0.47, cy + h * 0.05]], white, pal.night ? 0.55 : 0.9, rand, 2);
  c.lineCap = 'round';
  c.strokeStyle = tint(pal.ink, 0.7);
  c.lineWidth = 1.3;
  for (const b of bumps) {
    const a0 = Math.PI * (1.05 + rand() * 0.15);
    const a1 = Math.PI * (1.95 - rand() * 0.2);
    c.beginPath();
    c.arc(b.x + jit(rand, 1), b.y + jit(rand, 1), b.r, a0, a1);
    c.stroke();
  }
  pen(c, base, rand, pal, { w: 1.2, alpha: 0.6 });
  for (let i = 0; i < 7; i++) {
    const x = cx - w * 0.3 + i * w * 0.1;
    pen(c, [[x, cy + h * 0.38], [x - h * 0.08, cy + h * 0.46]], rand, pal, { w: 0.9, alpha: 0.35, passes: 1, amp: 0.3 });
  }
}

// ------------------------------------------------------------------------------------------ lettering

/** Single-stroke capitals, 0..0.9 wide and 0..1 tall (top to bottom), like the lettering of a hand-drawn map. */
const GLYPHS: Record<string, Pt[][]> = {
  A: [[[0, 1], [0.4, 0], [0.8, 1]], [[0.15, 0.65], [0.65, 0.65]]],
  B: [[[0, 0], [0, 1]], [[0, 0], [0.5, 0], [0.72, 0.12], [0.72, 0.36], [0.5, 0.49], [0, 0.5]], [[0.5, 0.5], [0.76, 0.62], [0.78, 0.86], [0.55, 1], [0, 1]]],
  C: [[[0.8, 0.15], [0.6, 0], [0.3, 0], [0.05, 0.2], [0, 0.5], [0.05, 0.8], [0.3, 1], [0.6, 1], [0.8, 0.85]]],
  D: [[[0, 0], [0, 1]], [[0, 0], [0.4, 0], [0.7, 0.2], [0.8, 0.5], [0.7, 0.8], [0.4, 1], [0, 1]]],
  E: [[[0.75, 0], [0, 0], [0, 1], [0.75, 1]], [[0, 0.5], [0.55, 0.5]]],
  F: [[[0.75, 0], [0, 0], [0, 1]], [[0, 0.5], [0.55, 0.5]]],
  G: [[[0.8, 0.15], [0.6, 0], [0.3, 0], [0.05, 0.2], [0, 0.5], [0.05, 0.8], [0.3, 1], [0.6, 1], [0.8, 0.85], [0.8, 0.55], [0.5, 0.55]]],
  H: [[[0, 0], [0, 1]], [[0.8, 0], [0.8, 1]], [[0, 0.5], [0.8, 0.5]]],
  I: [[[0.15, 0], [0.15, 1]]],
  J: [[[0.6, 0], [0.6, 0.8], [0.4, 1], [0.15, 1], [0, 0.8]]],
  K: [[[0, 0], [0, 1]], [[0.75, 0], [0, 0.6]], [[0.25, 0.45], [0.8, 1]]],
  L: [[[0, 0], [0, 1], [0.7, 1]]],
  M: [[[0, 1], [0, 0], [0.45, 0.6], [0.9, 0], [0.9, 1]]],
  N: [[[0, 1], [0, 0], [0.8, 1], [0.8, 0]]],
  O: [[[0.4, 0], [0.15, 0.1], [0, 0.4], [0, 0.6], [0.15, 0.9], [0.4, 1], [0.65, 0.9], [0.8, 0.6], [0.8, 0.4], [0.65, 0.1], [0.4, 0]]],
  P: [[[0, 1], [0, 0], [0.5, 0], [0.75, 0.15], [0.75, 0.35], [0.5, 0.52], [0, 0.52]]],
  Q: [[[0.4, 0], [0.15, 0.1], [0, 0.4], [0, 0.6], [0.15, 0.9], [0.4, 1], [0.65, 0.9], [0.8, 0.6], [0.8, 0.4], [0.65, 0.1], [0.4, 0]], [[0.5, 0.75], [0.85, 1.05]]],
  R: [[[0, 1], [0, 0], [0.5, 0], [0.75, 0.15], [0.75, 0.35], [0.5, 0.52], [0, 0.52]], [[0.4, 0.52], [0.8, 1]]],
  S: [[[0.75, 0.15], [0.55, 0], [0.25, 0], [0.05, 0.15], [0.05, 0.35], [0.25, 0.5], [0.55, 0.55], [0.75, 0.7], [0.75, 0.87], [0.55, 1], [0.25, 1], [0.05, 0.85]]],
  T: [[[0, 0], [0.8, 0]], [[0.4, 0], [0.4, 1]]],
  U: [[[0, 0], [0, 0.7], [0.15, 0.95], [0.4, 1], [0.65, 0.95], [0.8, 0.7], [0.8, 0]]],
  V: [[[0, 0], [0.4, 1], [0.8, 0]]],
  W: [[[0, 0], [0.2, 1], [0.45, 0.3], [0.7, 1], [0.9, 0]]],
  X: [[[0, 0], [0.8, 1]], [[0.8, 0], [0, 1]]],
  Y: [[[0, 0], [0.4, 0.5], [0.8, 0]], [[0.4, 0.5], [0.4, 1]]],
  Z: [[[0, 0], [0.8, 0], [0, 1], [0.8, 1]]],
};
const GLYPH_WIDTH: Record<string, number> = { I: 0.3, J: 0.7, L: 0.8, M: 1, W: 1, ' ': 0.6 };

/** Width of `text` in `size` pixels of cap height. */
export function penWidth(text: string, size: number): number {
  return [...text.toUpperCase()].reduce((sum, ch) => sum + ((GLYPH_WIDTH[ch] ?? 0.9) + 0.22) * size, 0);
}

/** Hand lettering in capitals; `x` is the left end, `y` the baseline. */
export function penText(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, rand: Rand, pal: Pal, o: { alpha?: number; w?: number } = {}): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    for (const stroke of GLYPHS[ch] ?? []) {
      pen(c, stroke.map((p): Pt => [cx + p[0] * size * 0.9, y - size + p[1] * size]), rand, pal, { amp: size * 0.025, w: o.w ?? Math.max(1.1, size * 0.09), alpha: o.alpha ?? 0.85, passes: 1, step: Math.max(3, size * 0.35) });
    }
    cx += ((GLYPH_WIDTH[ch] ?? 0.9) + 0.22) * size;
  }
}

// ------------------------------------------------------------------------------------------ layers

/**
 * Paints a still part of a scene once for day and once for night, and draws the blend of the two. `paint` must make the
 * same drawing in both modes apart from colour, so a seeded `rand` is created inside it.
 */
export function stillLayers(setup: SceneSetup, paint: (c: CanvasRenderingContext2D, pal: Pal) => void, w = setup.w, h = setup.h): (ctx: CanvasRenderingContext2D, night: number, x?: number, y?: number) => void {
  const day = setup.layer(w, h, (c) => paint(c, palette(false)));
  const dark = setup.layer(w, h, (c) => paint(c, palette(true)));
  return (ctx, night, x = 0, y = 0) => {
    if (!day || !dark) {
      ctx.save();
      ctx.translate(x, y);
      paint(ctx, palette(night > 0.5));
      ctx.restore();
      return;
    }
    if (night < 0.999) ctx.drawImage(day, x, y, w, h);
    if (night > 0.001) {
      ctx.globalAlpha = night;
      ctx.drawImage(dark, x, y, w, h);
      ctx.globalAlpha = 1;
    }
  };
}

/** A small honey bee with ink stripes; `flutter` 0..1 opens and closes the wings. */
export function bee(c: CanvasRenderingContext2D, x: number, y: number, size: number, flutter: number, pal: Pick<Pal, 'night' | 'amber' | 'ink'>, alpha = 1): void {
  c.save();
  c.translate(x, y);
  c.globalAlpha = alpha;
  c.fillStyle = tint('#ffffff', 0.7);
  c.strokeStyle = tint(pal.ink, 0.7);
  c.lineWidth = 0.9;
  for (const side of [-1, 1]) {
    c.beginPath();
    c.ellipse(side * size * 0.25, -size * 0.55, size * 0.3, size * (0.2 + flutter * 0.35), side * 0.5, 0, 6.2832);
    c.fill();
    c.stroke();
  }
  c.fillStyle = tint(pal.amber, 0.95);
  c.beginPath();
  c.ellipse(0, 0, size * 0.55, size * 0.38, 0, 0, 6.2832);
  c.fill();
  c.strokeStyle = tint(pal.night ? '#1a120a' : pal.ink, 0.9);
  c.lineWidth = Math.max(1, size * 0.14);
  c.beginPath();
  c.moveTo(-size * 0.1, -size * 0.3);
  c.lineTo(-size * 0.1, size * 0.3);
  c.moveTo(size * 0.2, -size * 0.28);
  c.lineTo(size * 0.2, size * 0.28);
  c.stroke();
  c.fillStyle = tint(pal.night ? '#1a120a' : pal.ink, 0.9);
  c.beginPath();
  c.arc(-size * 0.55, 0, size * 0.2, 0, 6.2832);
  c.fill();
  c.restore();
}
