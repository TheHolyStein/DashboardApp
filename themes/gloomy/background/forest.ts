import { clamp, fillSky, lerp, mix, rainField, wetness, type SceneCreate } from '@dash/ui/scene-kit';
import { fogBands } from './fog.js';

interface Branch { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number; width: number }

/** A bare tree as tapering curved branches, root at 0,0, growing upwards. */
export function bareTree(rand: () => number, height: number): Branch[] {
  const out: Branch[] = [];
  const grow = (x: number, y: number, angle: number, len: number, width: number, depth: number): void => {
    const x1 = x + Math.sin(angle) * len;
    const y1 = y - Math.cos(angle) * len;
    const bend = (rand() - 0.5) * len * 0.25;
    out.push({ x0: x, y0: y, x1, y1, cx: (x + x1) / 2 + bend, cy: (y + y1) / 2, width });
    if (depth === 0) return;
    const n = depth > 3 ? 2 : rand() < 0.45 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const side = n === 2 ? i * 2 - 1 : i - 1;
      grow(x1, y1, angle * 0.85 + side * (0.22 + rand() * 0.36) + (rand() - 0.5) * 0.2, len * (0.62 + rand() * 0.2), width * 0.62, depth - 1);
    }
  };
  grow(0, 0, (rand() - 0.5) * 0.12, height * 0.3, height * 0.032, 6);
  return out;
}

/** Three depths of bare trees; they sway a little, more in rain and storm. Rain and snow fall in front. */
export const createForest: SceneCreate = (setup) => {
  const { w, h, rand, layer } = setup;
  const fog = fogBands(setup, 6, 0.55, 1);
  const rain = rainField(setup, Math.round(Math.min(260, w / 5)));
  const flakes = Array.from({ length: Math.round(Math.min(150, w / 8)) }, () => ({ x: rand() * w, y: rand() * h, r: 0.8 + rand() * 1.9, v: 14 + rand() * 22, p: rand() * 6.28 }));
  const ground = h * 0.93;
  const rows = [
    { n: Math.ceil(w / 95), tall: 0.6, day: '#8f9498', night: '#24272c', base: 0.86 },
    { n: Math.ceil(w / 190), tall: 0.82, day: '#62676b', night: '#15171a', base: 0.9 },
    { n: Math.ceil(w / 420), tall: 1.15, day: '#34373a', night: '#08090a', base: 0.97 },
  ].map((row) => {
    const trees = Array.from({ length: row.n }, (_, i) => ({ x: ((i + 0.2 + rand() * 0.6) / row.n) * w, branches: bareTree(rand, h * row.tall * (0.75 + rand() * 0.4)) }));
    const paint = (colour: string) =>
      layer(w, h, (c) => {
        c.strokeStyle = colour;
        c.lineCap = 'round';
        for (const tree of trees) {
          for (const b of tree.branches) {
            c.lineWidth = Math.max(0.6, b.width);
            c.beginPath();
            c.moveTo(tree.x + b.x0, h * row.base + b.y0);
            c.quadraticCurveTo(tree.x + b.cx, h * row.base + b.cy, tree.x + b.x1, h * row.base + b.y1);
            c.stroke();
          }
        }
      });
    return { ...row, dayImg: paint(row.day), nightImg: paint(row.night), phase: rand() * 6.28 };
  });

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#b3b7bb', '#101114', f.night), mix('#c9cccf', '#1e2025', f.night), mix('#d3d4d5', '#2b2e34', f.night)]);
    const wind = 0.25 + wetness(f) * 0.6 + f.weather.storm * 0.9;
    rows.forEach((row, i) => {
      // The ground of each row hides the feet of its trees, so the sway (a shear around the base) never shows a gap.
      const sway = (Math.sin(f.t * 0.6 + row.phase) + 0.5 * Math.sin(f.t * 1.37 + row.phase * 2)) * 0.008 * wind * (i + 1);
      ctx.save();
      ctx.transform(1, 0, -sway, 1, sway * h * row.base, 0);
      if (row.dayImg && f.night < 1) ctx.drawImage(row.dayImg, 0, 0, w, h);
      if (row.nightImg && f.night > 0) {
        ctx.globalAlpha = f.night;
        ctx.drawImage(row.nightImg, 0, 0, w, h);
      }
      ctx.restore();
      ctx.globalAlpha = 1;
      ctx.fillStyle = mix(row.day, row.night, f.night);
      const top = Math.min(ground, h * row.base) - h * 0.015;
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 16; x += 16) ctx.lineTo(x, top + Math.sin(x * 0.011 + row.phase) * h * 0.012 + Math.sin(x * 0.037 + i) * 2);
      ctx.lineTo(w, h);
      ctx.fill();
      fog(ctx, f.t, f.night, lerp(0.45, 0.95, clamp(f.weather.fog)) - f.weather.clear * 0.25, i * 2, i * 2 + 2);
    });
    rain(ctx, f.t, wetness(f), mix('#5f656b', '#9aa3ad', f.night, 0.4));
    if (f.weather.snow > 0.01) {
      ctx.fillStyle = mix('#ffffff', '#c9ced4', f.night, 0.85);
      ctx.beginPath();
      for (const s of flakes.slice(0, Math.round(flakes.length * f.weather.snow))) {
        const x = s.x + Math.sin(f.t * 0.5 + s.p) * 18;
        const y = (s.y + f.t * s.v) % (h + 8);
        ctx.moveTo(x + s.r, y);
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
      }
      ctx.fill();
    }
  };
};
