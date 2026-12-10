import { fillSky, glow, litFraction, mix, type SceneCreate, type SceneFrame } from '@dash/ui/scene-kit';
import { fogBands } from './fog.js';

/** How thick the fog lies, about 0..1. Without weather data the moor is moderately foggy. */
export function fogDensity(w: SceneFrame['weather']): number {
  return Math.max(0.05, 0.55 - w.clear * 0.4 + w.fog * 0.45 + w.cloudy * 0.05 + w.drizzle * 0.2 + w.rain * 0.15 + w.snow * 0.25 + w.storm * 0.05);
}

/** Low hills fading into the distance, with fog drifting between them and a moon behind the haze. */
export const createMoor: SceneCreate = (setup) => {
  const { w, h, rand } = setup;
  const fog = fogBands(setup, 8, 0.5, 1);
  const hills = Array.from({ length: 4 }, (_, i) => {
    const waves = Array.from({ length: 4 }, (_, k) => ({ f: (k + 1) * (1.2 + rand()), p: rand() * 6.28, a: (h * (0.02 + i * 0.008)) / (k + 1) }));
    const base = h * (0.56 + i * 0.1);
    return { y: (x: number): number => base + waves.reduce((s, v) => s + Math.sin((x / w) * v.f * 3 + v.p) * v.a, 0), shade: i / 3 };
  });
  // Grass and a few standing stones on the nearest ridge.
  const grass = Array.from({ length: Math.round(w / 7) }, () => ({ x: rand() * w, l: 5 + rand() * 13, lean: (rand() - 0.3) * 7 }));
  const stones = Array.from({ length: 3 }, (_, i) => ({ x: w * (0.14 + i * 0.07 + rand() * 0.03), s: Math.min(w, h) * (0.04 + rand() * 0.035), lean: (rand() - 0.5) * 0.3 }));

  return (ctx, f) => {
    const density = fogDensity(f.weather);
    fillSky(ctx, w, h * 0.75, [mix('#a4a9af', '#0d0e11', f.night), mix('#bcc0c4', '#1a1c21', f.night), mix('#cfd1d3', '#292c32', f.night)]);
    const lit = litFraction(f.moon);
    if (f.night > 0) {
      const [mx, my] = [w * 0.72, h * 0.24];
      glow(ctx, mx, my, Math.min(w, h) * (0.16 + 0.4 * lit), '#c8ccd0', 0.4 * f.night * (0.25 + 0.75 * lit));
    }
    hills.forEach((hill, i) => {
      ctx.fillStyle = mix(mix2('#a2a6aa', '#5c6064', hill.shade), mix2('#25282d', '#0b0c0e', hill.shade), f.night);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w + 12; x += 12) ctx.lineTo(x, hill.y(x));
      ctx.lineTo(w, h);
      ctx.fill();
      if (i === 2) {
        for (const s of stones) {
          ctx.save();
          ctx.translate(s.x, hill.y(s.x) + 4);
          ctx.rotate(s.lean);
          ctx.beginPath();
          ctx.moveTo(-s.s * 0.24, 0);
          ctx.lineTo(-s.s * 0.2, -s.s * 0.9);
          ctx.lineTo(s.s * 0.05, -s.s);
          ctx.lineTo(s.s * 0.2, -s.s * 0.8);
          ctx.lineTo(s.s * 0.24, 0);
          ctx.fill();
          ctx.restore();
        }
      }
      if (i === 3) {
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (const g of grass) {
          const y = hill.y(g.x) + 1;
          ctx.moveTo(g.x, y);
          ctx.quadraticCurveTo(g.x, y - g.l * 0.6, g.x + g.lean + Math.sin(f.t * 0.7 + g.x * 0.02) * 1.5, y - g.l);
        }
        ctx.stroke();
      }
      fog(ctx, f.t, f.night, density, i * 2, i * 2 + 2);
    });
  };
};

/** Blend of two `#rrggbb` colours as `#rrggbb`. */
export function mix2(a: string, b: string, p: number): string {
  const ch = (i: number): string => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - p) + parseInt(b.slice(i, i + 2), 16) * p).toString(16).padStart(2, '0');
  return `#${ch(1)}${ch(3)}${ch(5)}`;
}
