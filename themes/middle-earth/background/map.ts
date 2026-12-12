import { clamp, glow, lerp, type SceneCreate } from '@dash/ui/scene-kit';
import { oak, peak, pine, puff, smooth, starField, twoTone, type PeakStyle, type Pt } from './ink.js';

const FONT = "'EB Garamond', 'Uncial Antiqua', Georgia, serif";

/** An invented chart on aged vellum: hatched mountain chains, forests of little trees, rivers, a compass rose and a dashed journey in red. By night it is lit by starlight: silver ink, gold rubric. */
export const createMap: SceneCreate = (setup) => {
  const { w, h, rand } = setup;
  const u = clamp(Math.min(w, h) / 800, 0.6, 1.6);
  const at = (x: number, y: number): Pt => [w * x, h * y];
  const coastX = (y: number): number => w * 0.15 + Math.sin(y * 9) * w * 0.018 + Math.sin(y * 23 + 1) * w * 0.007 + Math.sin(y * 3.1) * w * 0.02;

  const route: Pt[] = [at(0.27, 0.78), at(0.31, 0.7), at(0.35, 0.63), at(0.4, 0.55), at(0.42, 0.47), at(0.47, 0.4), at(0.54, 0.34), at(0.6, 0.27), at(0.625, 0.205)];
  const smoothRoute = (pts: Pt[], steps = 14): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [p0, p1, p2, p3] = [pts[Math.max(0, i - 1)]!, pts[i]!, pts[i + 1]!, pts[Math.min(pts.length - 1, i + 2)]!];
      for (let k = 0; k < steps; k++) {
        const q = k / steps;
        const cr = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * q + (2 * a - 5 * b + 4 * c - d) * q * q + (-a + 3 * b - 3 * c + d) * q * q * q);
        out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
      }
    }
    out.push(pts[pts.length - 1]!);
    return out;
  };
  const journey = smoothRoute(route);
  const rose = { x: w * 0.83, y: h * 0.79, r: Math.min(w, h) * 0.105 };
  const lamp = { x: w * 0.05, y: h * 0.06 };
  const seaStars = starField(rand, w, h, 60, h);
  const clouds = Array.from({ length: 4 }, () => ({ x: rand() * w, y: h * (0.2 + rand() * 0.6), rx: w * (0.12 + rand() * 0.1), ry: h * (0.05 + rand() * 0.05), v: 2 + rand() * 3 }));

  const paper = twoTone(setup, 'middle-earth/map', (c, night, r) => {
    const P = night
      ? { paper: ['#1a2340', '#141b33', '#0e1426'], ink: '#b9c7e2', inkSoft: 'rgba(185,199,226,0.5)', faint: 'rgba(185,199,226,0.22)', rubric: '#e2b858', fill: '#141c34', water: 'rgba(60,92,160,0.28)', stain: '#3a4c82', leaf: '#101830' }
      : { paper: ['#efe2b8', '#e8d9ac', '#d9c48f'], ink: '#2a2016', inkSoft: 'rgba(42,32,22,0.55)', faint: 'rgba(42,32,22,0.2)', rubric: '#9a2a18', fill: '#ede0b6', water: 'rgba(70,110,110,0.2)', stain: '#b48a4a', leaf: '#e6d7a6' };

    // The sheet, with stains, fibres and burnt edges.
    const g = c.createRadialGradient(w * 0.5, h * 0.45, Math.min(w, h) * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    g.addColorStop(0, P.paper[0]!);
    g.addColorStop(0.65, P.paper[1]!);
    g.addColorStop(1, P.paper[2]!);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) glow(c, r() * w, r() * h, (30 + r() * 170) * u, r() < 0.6 ? P.stain : night ? '#5870b0' : '#fff3cf', night ? 0.05 + r() * 0.06 : 0.06 + r() * 0.08);
    c.strokeStyle = night ? 'rgba(160,180,230,0.07)' : 'rgba(90,58,28,0.08)';
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 500; i++) {
      const [x, y, l] = [r() * w, r() * h, 5 + r() * 20];
      c.moveTo(x, y);
      c.lineTo(x + l, y + (r() - 0.5) * 4);
    }
    c.stroke();

    // The sea: lines running along the coast, fading outwards, and a few small waves.
    const coast: Pt[] = Array.from({ length: 60 }, (_, i) => [coastX((i / 59) * h / h), (i / 59) * h * 1.0] as Pt);
    const coastPts: Pt[] = coast.map(([, y]) => [coastX(y / h), y]);
    c.fillStyle = P.water;
    c.beginPath();
    c.moveTo(0, 0);
    coastPts.forEach(([x, y]) => c.lineTo(x, y));
    c.lineTo(0, h);
    c.closePath();
    c.fill();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (const [off, a, lw] of [[0, 1, 1.8], [9, 0.55, 1.2], [20, 0.4, 1], [34, 0.28, 1], [52, 0.18, 1]] as const) {
      c.strokeStyle = night ? `rgba(185,199,226,${0.7 * a})` : `rgba(42,32,22,${0.8 * a})`;
      c.lineWidth = lw * u;
      c.beginPath();
      smooth(c, coastPts.map(([x, y]) => [x - off * u + Math.sin(y * 0.05 + off) * 1.5 * u, y] as Pt));
      c.stroke();
    }
    c.strokeStyle = P.inkSoft;
    c.lineWidth = 1 * u;
    c.beginPath();
    for (let i = 0; i < 46; i++) {
      const y = h * (0.04 + r() * 0.92);
      const x = r() * Math.max(10, coastX(y / h) - 70 * u);
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 6 * u, y - 5 * u, x + 12 * u, y);
      c.quadraticCurveTo(x + 18 * u, y + 5 * u, x + 24 * u, y);
    }
    c.stroke();

    // A lake and the river from the mountains to the sea.
    c.beginPath();
    c.ellipse(w * 0.585, h * 0.47, w * 0.04, h * 0.045, -0.3, 0, Math.PI * 2);
    c.fillStyle = P.water;
    c.fill();
    c.strokeStyle = P.ink;
    c.lineWidth = 1.5 * u;
    c.stroke();
    c.strokeStyle = P.faint;
    c.lineWidth = 1 * u;
    c.beginPath();
    for (let i = -3; i <= 3; i++) {
      c.moveTo(w * 0.585 - w * 0.028, h * 0.47 + i * 7 * u);
      c.lineTo(w * 0.585 + w * 0.028, h * 0.47 + i * 7 * u - 4 * u);
    }
    c.stroke();
    const riverC = smoothRoute([at(0.74, 0.25), at(0.69, 0.3), at(0.62, 0.38), at(0.585, 0.47), at(0.52, 0.54), at(0.44, 0.58), at(0.34, 0.57), at(0.25, 0.52), [coastX(0.51), h * 0.51]], 10);
    const edges = (side: -1 | 1): Pt[] =>
      riverC.map(([x, y], i) => {
        const [a, b] = [riverC[Math.max(0, i - 1)]!, riverC[Math.min(riverC.length - 1, i + 1)]!];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const half = (1 + (i / riverC.length) * 6) * u;
        return [x + (-(b[1] - a[1]) / len) * half * side, y + ((b[0] - a[0]) / len) * half * side] as Pt;
      });
    c.fillStyle = P.water;
    c.beginPath();
    edges(-1).forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    edges(1).reverse().forEach(([x, y]) => c.lineTo(x, y));
    c.closePath();
    c.fill();
    c.strokeStyle = P.ink;
    c.lineWidth = 1.2 * u;
    for (const side of [-1, 1] as const) {
      c.beginPath();
      smooth(c, edges(side));
      c.stroke();
    }

    // Mountain chains.
    const ps = (_: number, gap: number, d: number): PeakStyle => ({ ink: P.ink, fill: P.fill, gap: gap * u, lw: 1 * u, density: d });
    const chain: Array<{ x: number; b: number; wd: number; ht: number; s: PeakStyle }> = [];
    for (let i = 0; i < 15; i++) {
      const q = i / 14;
      chain.push({ x: w * (0.48 + q * 0.46) + (r() - 0.5) * w * 0.02, b: h * (0.19 + Math.sin(q * 3.2) * 0.035 + r() * 0.03 + 0.03), wd: w * (0.07 + r() * 0.03), ht: h * (0.08 + r() * 0.07 + Math.sin(q * Math.PI) * 0.04), s: ps(0, 3.4, 0.95) });
    }
    for (let i = 0; i < 8; i++) {
      const q = i / 7;
      chain.push({ x: w * (0.5 + q * 0.24), b: h * (0.7 - q * 0.05 + r() * 0.025), wd: w * (0.055 + r() * 0.02), ht: h * (0.05 + r() * 0.04), s: ps(0, 3.2, 0.9) });
    }
    for (let i = 0; i < 4; i++) chain.push({ x: w * (0.21 + i * 0.045), b: h * (0.68 + (i % 2) * 0.03), wd: w * 0.045, ht: h * 0.035, s: ps(0, 3, 0.8) });
    chain.sort((a, b) => a.b - b.b);
    for (const p of chain) peak(c, r, p.x, p.b, p.wd, p.ht, p.s);
    // Foothills as hatched domes.
    for (let i = 0; i < 11; i++) {
      const [x, y] = [w * (0.62 + r() * 0.3), h * (0.38 + r() * 0.2)];
      c.fillStyle = P.fill;
      c.strokeStyle = P.ink;
      c.lineWidth = 1 * u;
      c.beginPath();
      c.arc(x, y, 11 * u, Math.PI, 0);
      c.fill();
      c.stroke();
      c.beginPath();
      for (let k = 1; k < 4; k++) {
        c.moveTo(x + k * 2.6 * u, y - 10 * u + k * 1.2 * u);
        c.lineTo(x + k * 2.6 * u + 1.2 * u, y - 1 * u);
      }
      c.stroke();
    }

    // Forests: little trees in a rough oval, drawn from back to front.
    const forest = (cx: number, cy: number, rx: number, ry: number, n: number, kind: 'oak' | 'pine', size: number): void => {
      const trees: Array<[number, number, number]> = [];
      for (let i = 0; i < n; i++) {
        const a = r() * Math.PI * 2;
        const d = Math.sqrt(r());
        trees.push([cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry, size * (0.8 + r() * 0.5)]);
      }
      trees.sort((a, b) => a[1] - b[1]);
      for (const [x, y, s] of trees) {
        if (x < coastX(y / h) + 10 * u) continue;
        if (kind === 'oak') oak(c, x, y, s, P.ink, P.leaf, 0.9 * u);
        else pine(c, x, y, s, P.ink, P.leaf, 0.8 * u);
      }
    };
    forest(w * 0.37, h * 0.41, w * 0.115, h * 0.16, 95, 'oak', 21 * u);
    forest(w * 0.72, h * 0.54, w * 0.07, h * 0.08, 40, 'pine', 20 * u);
    forest(w * 0.37, h * 0.85, w * 0.05, h * 0.05, 16, 'oak', 17 * u);

    // The Old Forest Road: a double line of fine dashes, black.
    c.strokeStyle = P.ink;
    c.lineWidth = 1.1 * u;
    c.setLineDash([3 * u, 3 * u]);
    for (const off of [-3.5, 3.5]) {
      c.beginPath();
      journey.slice(0, 82).forEach(([x, y], i) => (i ? c.lineTo(x + off * u, y) : c.moveTo(x + off * u, y)));
      c.stroke();
    }
    c.setLineDash([]);
    // A bridge where the road meets the river.
    c.lineWidth = 1.8 * u;
    c.beginPath();
    c.moveTo(w * 0.425 - 10 * u, h * 0.565);
    c.lineTo(w * 0.425 + 10 * u, h * 0.565);
    c.moveTo(w * 0.425 - 10 * u, h * 0.565 + 7 * u);
    c.lineTo(w * 0.425 + 10 * u, h * 0.565 + 7 * u);
    c.stroke();

    // Home: a green hill with a round door, a chimney.
    {
      const [x, y] = route[0]!;
      c.fillStyle = P.fill;
      c.strokeStyle = P.ink;
      c.lineWidth = 1.5 * u;
      c.beginPath();
      c.moveTo(x - 34 * u, y + 8 * u);
      c.quadraticCurveTo(x, y - 46 * u, x + 34 * u, y + 8 * u);
      c.closePath();
      c.fill();
      c.stroke();
      c.fillStyle = P.rubric;
      c.beginPath();
      c.arc(x - 3 * u, y - 4 * u, 7 * u, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = P.ink;
      c.beginPath();
      c.arc(x - 3 * u, y - 4 * u, 1.3 * u, 0, Math.PI * 2);
      c.fill();
      c.strokeRect(x + 14 * u, y - 26 * u, 5 * u, 8 * u);
    }
    // The goal: a slim tower in red ink with a pennant.
    {
      const [x, y] = route[route.length - 1]!;
      c.fillStyle = P.fill;
      c.strokeStyle = P.rubric;
      c.lineWidth = 1.8 * u;
      c.beginPath();
      c.rect(x - 6 * u, y - 24 * u, 12 * u, 26 * u);
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(x - 9 * u, y - 24 * u);
      c.lineTo(x - 9 * u, y - 31 * u);
      c.lineTo(x + 9 * u, y - 31 * u);
      c.lineTo(x + 9 * u, y - 24 * u);
      c.closePath();
      c.moveTo(x - 9 * u, y - 31 * u);
      c.lineTo(x, y - 41 * u);
      c.lineTo(x + 9 * u, y - 31 * u);
      c.moveTo(x, y - 41 * u);
      c.lineTo(x, y - 50 * u);
      c.lineTo(x + 9 * u, y - 47 * u);
      c.lineTo(x, y - 45 * u);
      c.stroke();
    }

    // Labels.
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = (s: string, x: number, y: number, size: number, colour: string, opts: { rot?: number; spacing?: number; italic?: boolean; weight?: string } = {}): void => {
      c.save();
      c.translate(x, y);
      c.rotate(opts.rot ?? 0);
      c.font = `${opts.italic === false ? '' : 'italic '}${opts.weight ?? '400'} ${Math.round(size * u)}px ${FONT}`;
      (c as unknown as { letterSpacing: string }).letterSpacing = `${(opts.spacing ?? 0) * u}px`;
      c.fillStyle = colour;
      c.fillText(s, 0, 0);
      c.restore();
    };
    text('THE WILD', w * 0.3, h * 0.17, 38, P.rubric, { spacing: 14, italic: false });
    text('The Grey Peaks', w * 0.8, h * 0.062, 22, P.ink, { spacing: 5 });
    text('Old Forest Road', w * 0.265, h * 0.57, 19, P.ink, { rot: -1.0, spacing: 2 });
    text('The Long Water', w * 0.38, h * 0.625, 17, P.inkSoft, { rot: -0.05, spacing: 2 });
    text('Greenvale', w * 0.21, h * 0.88, 24, P.ink, { spacing: 4 });
    text('WESTWATER', w * 0.058, h * 0.5, 22, P.rubric, { rot: -Math.PI / 2, spacing: 12, italic: false });
    text('The Hollow Hill', w * 0.215, h * 0.8, 14, P.inkSoft, { spacing: 1 });
    text('Dry Hills', w * 0.64, h * 0.74, 18, P.ink, { spacing: 4 });

    // Compass rose.
    {
      const { x, y, r: R } = rose;
      c.strokeStyle = P.inkSoft;
      c.lineWidth = 1 * u;
      for (const k of [1, 0.84, 0.3]) {
        c.beginPath();
        c.arc(x, y, R * k, 0, Math.PI * 2);
        c.stroke();
      }
      c.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        c.moveTo(x + Math.cos(a) * R * 0.84, y + Math.sin(a) * R * 0.84);
        c.lineTo(x + Math.cos(a) * R * 1.0, y + Math.sin(a) * R * 1.0);
      }
      c.stroke();
      const star = (len: number, wid: number, a0: number, red: boolean): void => {
        for (let k = 0; k < 4; k++) {
          const a = a0 + (k * Math.PI) / 2;
          const [tx, ty] = [x + Math.sin(a) * len, y - Math.cos(a) * len];
          const [lx, ly] = [x + Math.sin(a - 0.5 * Math.PI / 2) * wid, y - Math.cos(a - 0.5 * Math.PI / 2) * wid];
          const [rx, ry] = [x + Math.sin(a + 0.5 * Math.PI / 2) * wid, y - Math.cos(a + 0.5 * Math.PI / 2) * wid];
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(lx, ly);
          c.lineTo(tx, ty);
          c.closePath();
          c.fillStyle = red ? P.rubric : P.ink;
          c.fill();
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(rx, ry);
          c.lineTo(tx, ty);
          c.closePath();
          c.fillStyle = P.fill;
          c.fill();
          c.strokeStyle = red ? P.rubric : P.ink;
          c.lineWidth = 1.2 * u;
          c.stroke();
        }
      };
      star(R * 0.62, R * 0.2, Math.PI / 4, false);
      star(R * 0.98, R * 0.25, 0, true);
      c.fillStyle = P.fill;
      c.strokeStyle = P.ink;
      c.lineWidth = 1.4 * u;
      c.beginPath();
      c.arc(x, y, R * 0.06, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      text('N', x, y - R * 1.2, 24, P.rubric, { italic: false });
      text('E', x + R * 1.2, y, 16, P.ink, { italic: false });
      text('S', x, y + R * 1.2, 16, P.ink, { italic: false });
      text('W', x - R * 1.2, y, 16, P.ink, { italic: false });
    }

    // Title plate and scale bar.
    {
      const [x, y, pw, ph] = [w * 0.54, h * 0.925, w * 0.26, h * 0.05];
      c.strokeStyle = P.ink;
      c.lineWidth = 1.6 * u;
      c.strokeRect(x - pw / 2, y - ph / 2, pw, ph);
      c.lineWidth = 0.9 * u;
      c.strokeRect(x - pw / 2 + 4 * u, y - ph / 2 + 4 * u, pw - 8 * u, ph - 8 * u);
      text('A CHART OF THE WIDE LANDS', x, y, 14, P.ink, { spacing: 3, italic: false });
      const sx = w * 0.18;
      const sy = h * 0.925;
      c.lineWidth = 1.3 * u;
      c.beginPath();
      c.moveTo(sx, sy);
      c.lineTo(sx + 160 * u, sy);
      for (let i = 0; i <= 4; i++) {
        c.moveTo(sx + i * 40 * u, sy - 5 * u);
        c.lineTo(sx + i * 40 * u, sy + 5 * u);
      }
      c.stroke();
      c.fillStyle = P.ink;
      c.fillRect(sx, sy - 2 * u, 40 * u, 4 * u);
      c.fillRect(sx + 80 * u, sy - 2 * u, 40 * u, 4 * u);
      text('leagues', sx + 80 * u, sy + 20 * u, 14, P.inkSoft, { spacing: 2 });
    }

    // Border: a double rule with a knot in each corner.
    c.strokeStyle = P.ink;
    const m = Math.min(w, h) * 0.03;
    c.lineWidth = 2.2 * u;
    c.strokeRect(m, m, w - m * 2, h - m * 2);
    c.lineWidth = 0.9 * u;
    c.strokeRect(m + 7 * u, m + 7 * u, w - (m + 7 * u) * 2, h - (m + 7 * u) * 2);
    for (const [cx, cy] of [[m, m], [w - m, m], [m, h - m], [w - m, h - m]] as const) {
      c.fillStyle = P.paper[0]!;
      c.lineWidth = 1.4 * u;
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 2 + Math.PI / 4;
        c.beginPath();
        c.arc(cx + Math.cos(a) * 7 * u, cy + Math.sin(a) * 7 * u, 8 * u, 0, Math.PI * 2);
        c.fill();
        c.stroke();
      }
      c.fillStyle = P.rubric;
      c.beginPath();
      c.arc(cx, cy, 4 * u, 0, Math.PI * 2);
      c.fill();
    }
    // Edge burn.
    const b = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.46, w / 2, h / 2, Math.max(w, h) * 0.72);
    b.addColorStop(0, 'rgba(0,0,0,0)');
    b.addColorStop(1, night ? 'rgba(0,0,12,0.55)' : 'rgba(100,60,20,0.45)');
    c.fillStyle = b;
    c.fillRect(0, 0, w, h);
  });

  return (ctx, f) => {
    paper(ctx, f.night);
    // Ink stars in the margin of the sea, at night.
    if (f.night > 0.02) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * 0.115, h);
      ctx.clip();
      seaStars(ctx, f.t, f.night * 0.9, '#dfe8fa');
      ctx.restore();
    }
    // The journey, marching.
    ctx.save();
    ctx.setLineDash([11 * u, 8 * u]);
    ctx.lineDashOffset = f.animate ? -f.t * 6 : 0;
    ctx.strokeStyle = f.night > 0.5 ? '#e2b858' : '#9a2a18';
    ctx.lineWidth = 2.8 * u;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    journey.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.restore();
    // Mist or smoke of old fires drifting over the sheet.
    for (const cl of clouds) {
      const span = w + cl.rx * 2;
      const x = (((cl.x + f.t * cl.v) % span) + span) % span - cl.rx;
      puff(ctx, x, cl.y, cl.rx, cl.ry, f.night > 0.5 ? '#6a7fb4' : '#fff6dc', f.night > 0.5 ? 0.12 : 0.32);
    }
    // A candle by the corner.
    const flick = f.animate ? 0.88 + 0.12 * Math.sin(f.t * 3.3) * Math.sin(f.t * 1.1 + 1) : 1;
    if (f.night > 0.02) glow(ctx, lamp.x, lamp.y, Math.max(w, h) * 0.36, '#ffc968', 0.3 * f.night * flick);
    else glow(ctx, w * 0.5, h * 0.5, Math.max(w, h) * 0.5, '#fff0c8', lerp(0.1, 0, f.night));
  };
};
