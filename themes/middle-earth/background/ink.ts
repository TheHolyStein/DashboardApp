import { glow, lerp, rng, type SceneSetup } from '@dash/ui/scene-kit';

export type Rand = () => number;
export type Pt = [number, number];

/**
 * Paints a still layer once for day and once for night and fades between them. The painter gets a fresh generator seeded
 * the same way each time, so both layers share one layout. Without canvas layers it paints straight, switching at half.
 */
export function twoTone(setup: SceneSetup, seed: string, paint: (c: CanvasRenderingContext2D, night: 0 | 1, rand: Rand) => void): (ctx: CanvasRenderingContext2D, night: number) => void {
  const { w, h, layer } = setup;
  const day = layer(w, h, (c) => paint(c, 0, rng(seed)));
  const night = layer(w, h, (c) => paint(c, 1, rng(seed)));
  return (ctx, n) => {
    if (day && night) {
      if (n < 0.999) ctx.drawImage(day, 0, 0, w, h);
      if (n > 0.001) {
        ctx.globalAlpha = Math.min(1, n);
        ctx.drawImage(night, 0, 0, w, h);
        ctx.globalAlpha = 1;
      }
    } else paint(ctx, n > 0.5 ? 1 : 0, rng(seed));
  };
}

/** Soft elliptical puff of mist. */
export function puff(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, colour: string, alpha: number): void {
  if (rx <= 0 || ry <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / rx);
  glow(ctx, 0, 0, rx, colour, alpha);
  ctx.restore();
}

/** A band of colour fading in over `y0..y1` (alpha 0 at y0, `alpha` at y1) to fog a ridge's foot. */
export function veil(c: CanvasRenderingContext2D, w: number, y0: number, y1: number, rgb: string, alpha: number): void {
  const g = c.createLinearGradient(0, y0, 0, y1);
  const [r, gg, b] = [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16));
  g.addColorStop(0, `rgba(${r},${gg},${b},0)`);
  g.addColorStop(1, `rgba(${r},${gg},${b},${alpha})`);
  c.fillStyle = g;
  c.fillRect(0, y0, w, y1 - y0);
}

/** Fills from a ridge's foot to the bottom, fading in over its first stretch so no hard edge shows between the peaks. */
export function foot(c: CanvasRenderingContext2D, w: number, h: number, y: number, rgb: string): void {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(rgb.slice(i, i + 2), 16));
  const gr = c.createLinearGradient(0, y - h * 0.05, 0, y + h * 0.03);
  gr.addColorStop(0, `rgba(${r},${g},${b},0)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},1)`);
  c.fillStyle = gr;
  c.fillRect(0, y - h * 0.05, w, h * 0.08);
  c.fillStyle = rgb;
  c.fillRect(0, y + h * 0.03 - 1, w, h);
}

/** A pen line through points, a little unsteady. */
export function penLine(c: CanvasRenderingContext2D, rand: Rand, pts: Pt[], width: number, colour: string, wobble = 0.5): void {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  pts.forEach(([x, y], i) => {
    const px = x + (rand() - 0.5) * wobble * 2;
    const py = y + (rand() - 0.5) * wobble * 2;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  });
  c.stroke();
}

/** Smooth curve through points (Catmull-Rom as quadratic mid-points). Starts a new sub-path at the first point. */
export function smooth(c: CanvasRenderingContext2D, pts: Pt[], move = true): void {
  const [first] = pts;
  if (!first) return;
  if (move) c.moveTo(first[0], first[1]);
  else c.lineTo(first[0], first[1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!];
    c.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
  }
  const last = pts[pts.length - 1];
  if (last && pts.length > 1) c.lineTo(last[0], last[1]);
}

export interface PeakStyle {
  /** Outline and hatching. */
  ink: string;
  /** Body, which hides what lies behind. */
  fill: string;
  /** Snow cap colour; the cap is left unhatched. */
  snow?: string;
  /** Row spacing of the hatching. */
  gap: number;
  lw: number;
  /** 0..1 how much of the hatching is drawn (distant peaks are fainter). */
  density: number;
  /** Colour of light catching the left edge. */
  lit?: string;
}

/** One pen-hatched peak: ragged silhouette, a ridge line down from the summit, fall-line strokes on the shaded side. */
export function peak(c: CanvasRenderingContext2D, rand: Rand, x: number, base: number, width: number, height: number, s: PeakStyle): void {
  const n = 22;
  const ax = x + (rand() - 0.5) * width * 0.1;
  const ay = base - height;
  const phase = rand() * 6.28;
  const lean = 0.75 + rand() * 0.5;
  const shoulder = 0.25 + rand() * 0.4;
  const side = (dir: -1 | 1): Pt[] => {
    const own = rand() * 6.28;
    return Array.from({ length: n + 1 }, (_, i) => {
      const p = i / n;
      // Shoulders and notches along the slope, rougher in the middle than at the foot.
      const crag = Math.sin(p * 13 + own) * width * 0.03 * Math.sin(p * Math.PI) + (rand() - 0.5) * width * 0.028 * Math.min(1, p * 4) + (Math.abs(p - shoulder) < 0.06 ? dir * -width * 0.025 : 0);
      const half = (width / 2) * (dir < 0 ? lean : 2 - lean);
      return [ax + dir * (half * Math.pow(p, 0.85) + crag), ay + (base - ay) * Math.pow(p, 1.18)] as Pt;
    });
  };
  const L = side(-1);
  const R = side(1);
  const yAt = (p: number): number => ay + (base - ay) * Math.pow(p, 1.18);

  c.beginPath();
  L.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
  R.slice().reverse().forEach(([px, py]) => c.lineTo(px, py));
  c.closePath();
  c.fillStyle = s.fill;
  c.fill();

  const ridgeX = ax + (rand() - 0.35) * width * 0.14;
  const ridgeAt = (p: number): number => ax + (ridgeX - ax) * Math.pow(p, 1.1) + Math.sin(p * 17 + phase) * width * 0.012;
  const capEnd = s.snow ? 0.3 : 0;
  const k = Math.round(capEnd * n);

  if (s.snow) {
    // The snow: down both flanks to the cap line, which crosses the peak in a ragged zig-zag.
    c.beginPath();
    for (let i = 0; i <= k; i++) c.lineTo(L[i]![0], L[i]![1]);
    const [lx, ly] = L[k]!;
    const [rx, ry] = R[k]!;
    const steps = 7;
    for (let i = 1; i < steps; i++) {
      const q = i / steps;
      c.lineTo(lx + (rx - lx) * q + (rand() - 0.5) * width * 0.02, lerp(ly, ry, q) + (i % 2 ? 1 : -0.3) * height * (0.04 + rand() * 0.07));
    }
    for (let i = k; i >= 0; i--) c.lineTo(R[i]![0], R[i]![1]);
    c.closePath();
    c.fillStyle = s.snow;
    c.fill();
  }

  c.strokeStyle = s.ink;
  c.lineWidth = s.lw;
  c.lineCap = 'round';

  // Right face: fall lines drawn from the silhouette inwards, longer and closer together towards the ridge.
  const topAt = (xx: number): number => {
    for (let i = 1; i <= n; i++) if (R[i]![0] >= xx) return R[i - 1]![1] + ((R[i]![1] - R[i - 1]![1]) * (xx - R[i - 1]![0])) / Math.max(0.001, R[i]![0] - R[i - 1]![0]);
    return base;
  };
  const step = s.gap * 0.85;
  c.beginPath();
  for (let xx = Math.max(ridgeX, ax) + 1; xx < R[n]![0] - 1; xx += step * (0.7 + rand() * 0.6)) {
    if (rand() > s.density) continue;
    const top = Math.max(topAt(xx), s.snow ? yAt(capEnd * 0.9) : ay) + 1.5;
    const reach = base - top;
    if (reach < s.gap) continue;
    const near = 1 - (xx - ridgeX) / Math.max(1, R[n]![0] - ridgeX);
    const strokes = 2 + (near > 0.4 ? 1 : 0);
    for (let q = 0; q < strokes; q++) {
      const y0 = top + reach * Math.pow(rand(), 1.25) * 0.92;
      const len = Math.min(base - y0, reach * (0.1 + near * 0.16) * (0.6 + rand() * 0.9) + s.gap * 2);
      if (len < s.gap) continue;
      c.moveTo(xx + (y0 - top) * 0.03, y0);
      c.lineTo(xx + (y0 - top) * 0.03 + len * 0.14, y0 + len);
    }
  }
  c.stroke();

  // Left face: a few short strokes along the edge, so the lit side is not blank.
  c.beginPath();
  for (let r = 4; r < n - 1; r += 2) {
    const p = r / n;
    if (p < capEnd || rand() > s.density * 0.6) continue;
    const [lx] = L[r]!;
    c.moveTo(lx + 1, yAt(p));
    c.lineTo(lx + 2 + rand() * 5 * (s.gap / 4), yAt(p) + s.gap * (1 + rand()));
  }
  c.stroke();

  // Outline and ridge.
  c.lineWidth = s.lw * 1.35;
  c.beginPath();
  L.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
  c.stroke();
  c.beginPath();
  R.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
  c.stroke();
  c.lineWidth = s.lw;
  c.beginPath();
  for (let i = 0; i <= 12; i++) {
    const p = i / 12;
    if (i === 0) c.moveTo(ridgeAt(p), yAt(p));
    else c.lineTo(ridgeAt(p), yAt(p));
  }
  c.stroke();
  if (s.snow) {
    c.lineWidth = s.lw * 0.8;
    c.beginPath();
    const [lx, ly] = L[k]!;
    const [rx, ry] = R[k]!;
    c.moveTo(lx, ly);
    for (let i = 1; i < 7; i++) c.lineTo(lx + ((rx - lx) * i) / 7, lerp(ly, ry, i / 7) + (i % 2 ? 1 : -0.3) * height * 0.05);
    c.lineTo(rx, ry);
    c.stroke();
  }
  if (s.lit) {
    c.strokeStyle = s.lit;
    c.lineWidth = s.lw * 1.2;
    c.beginPath();
    L.slice(0, 14).forEach(([px, py], i) => (i === 0 ? c.moveTo(px + 1.5, py) : c.lineTo(px + 1.5, py)));
    c.stroke();
  }
}

/** A row of peaks across the width, placed with overlap, drawn lowest base first. */
export function range(c: CanvasRenderingContext2D, rand: Rand, w: number, base: number, wobbleY: number, spacing: number, width: number, height: number, s: PeakStyle, skip?: (x: number) => boolean): void {
  const list: Array<{ x: number; b: number; wd: number; ht: number }> = [];
  for (let x = -width * 0.3; x < w + width * 0.3; x += spacing * (0.7 + rand() * 0.6)) {
    if (skip?.(x)) continue;
    list.push({ x, b: base + (rand() - 0.5) * wobbleY, wd: width * (0.7 + rand() * 0.6), ht: height * (0.45 + rand() * 0.75) });
  }
  list.sort((a, b) => a.b - b.b);
  for (const p of list) peak(c, rand, p.x, p.b, p.wd, p.ht, s);
}

/** Small conifer in pen: three stacked, hatched tiers on a short trunk. */
export function pine(c: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string, fill: string, lw = 1): void {
  c.fillStyle = fill;
  c.strokeStyle = ink;
  c.lineWidth = lw;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const top = y - size * (1 - i * 0.28);
    const bw = size * (0.3 + i * 0.1);
    const yb = y - size * (0.55 - i * 0.2);
    c.beginPath();
    c.moveTo(x, top);
    c.lineTo(x + bw, yb);
    c.lineTo(x - bw, yb);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath();
    for (let k = 1; k <= 3; k++) {
      c.moveTo(x + 1, top + (yb - top) * (k / 4));
      c.lineTo(x + bw * (k / 4) * 0.9, yb - 1);
    }
    c.stroke();
  }
  c.beginPath();
  c.moveTo(x, y - size * 0.2);
  c.lineTo(x, y);
  c.stroke();
}

/** Map-style broad-leaf tree: a bumpy cloud of a crown on a trunk. */
export function oak(c: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string, fill: string, lw = 1): void {
  c.strokeStyle = ink;
  c.fillStyle = fill;
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x, y - size * 0.45);
  c.stroke();
  const r = size * 0.28;
  c.beginPath();
  c.arc(x - r * 0.9, y - size * 0.62, r * 0.8, 0.5 * Math.PI, 1.5 * Math.PI);
  c.arc(x, y - size * 0.85, r, Math.PI, 2 * Math.PI);
  c.arc(x + r * 0.9, y - size * 0.62, r * 0.8, 1.5 * Math.PI, 2.5 * Math.PI);
  c.closePath();
  c.fill();
  c.stroke();
  c.beginPath();
  c.moveTo(x - r * 0.4, y - size * 0.7);
  c.lineTo(x - r * 0.1, y - size * 0.55);
  c.moveTo(x + r * 0.5, y - size * 0.78);
  c.lineTo(x + r * 0.8, y - size * 0.6);
  c.stroke();
}

/** Scatter of stars, twinkling when `t` moves. Draw order matters: before the land, after the sky. */
export function starField(rand: Rand, w: number, h: number, count: number, maxY: number): (ctx: CanvasRenderingContext2D, t: number, amount: number, colour: string) => void {
  const stars = Array.from({ length: count }, () => ({ x: rand() * w, y: Math.pow(rand(), 1.3) * maxY, s: 0.7 + rand() * rand() * 2.4, a: 0.35 + rand() * 0.65, p: rand() * 6.28, f: 0.6 + rand() * 1.6 }));
  return (ctx, t, amount, colour) => {
    if (amount < 0.02) return;
    ctx.fillStyle = colour;
    for (const s of stars) {
      ctx.globalAlpha = s.a * amount * (0.72 + 0.28 * Math.sin(t * s.f + s.p));
      if (s.s > 2.2) {
        // The bright ones get a small cross.
        ctx.fillRect(s.x - s.s * 1.6, s.y - 0.4, s.s * 3.2, 0.8);
        ctx.fillRect(s.x - 0.4, s.y - s.s * 1.6, 0.8, s.s * 3.2);
      }
      ctx.fillRect(s.x - s.s / 2, s.y - s.s / 2, s.s, s.s);
    }
    ctx.globalAlpha = 1;
  };
}
