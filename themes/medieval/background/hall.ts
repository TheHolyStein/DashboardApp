import { clamp, lerp, mix, type SceneCreate } from '@dash/ui/scene-kit';
import { drawFlame } from './flame.js';
import { stoneWall } from './stone.js';

/** A stone wall with two torches and a banner. By day a shaft of light falls in through a slit, as steep as the sun stands. */
export const createHall: SceneCreate = (setup) => {
  const { w, h } = setup;
  const u = clamp(Math.min(w, h) / 800, 0.5, 1.5);
  const wall = stoneWall(setup, 58 * u);
  const torches = [w * 0.17, w * 0.83].map((x, i) => ({ x, y: h * 0.66, phase: i * 2.1 }));
  const banner = { x: w * 0.5, top: h * 0.1, bw: 170 * u, len: h * 0.68 };
  const slit = { x: w * 0.3, y: h * 0.12, bw: 22 * u, len: h * 0.2 };

  return (ctx, f) => {
    ctx.fillStyle = '#6f5f4a';
    ctx.fillRect(0, 0, w, h);
    if (wall) ctx.drawImage(wall, 0, 0, w, h);
    // The room's own light: warm stone by day, near darkness at night.
    ctx.fillStyle = mix('#f0dcae', '#140b05', f.night, Number(lerp(0.35, 0.76, f.night).toFixed(3)));
    ctx.fillRect(0, 0, w, h);

    // The slit window.
    ctx.fillStyle = mix('#3b2c1c', '#0a0603', f.night);
    ctx.beginPath();
    ctx.roundRect(slit.x - slit.bw * 0.9, slit.y - slit.bw * 0.5, slit.bw * 1.8, slit.len + slit.bw, slit.bw * 0.8);
    ctx.fill();
    ctx.fillStyle = mix('#fff6da', '#1c2438', f.night);
    ctx.beginPath();
    ctx.roundRect(slit.x - slit.bw / 2, slit.y, slit.bw, slit.len, slit.bw * 0.5);
    ctx.fill();
    const day = (1 - f.night) * clamp(f.sun / 12) * (1 - 0.65 * clamp(f.weather.cloudy + f.weather.rain + f.weather.storm + f.weather.fog + f.weather.snow + f.weather.drizzle));
    if (day > 0.01) {
      // A low sun throws the light far across the hall, a high one almost straight down.
      const steep = Math.tan((clamp(f.sun, 8, 72) * Math.PI) / 180);
      const reach = (h - slit.y) / steep;
      const g = ctx.createLinearGradient(slit.x, slit.y, slit.x + reach * 0.8, h);
      g.addColorStop(0, `rgba(255,244,208,${(0.6 * day).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,244,208,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(slit.x - slit.bw / 2, slit.y + slit.len);
      ctx.lineTo(slit.x + slit.bw / 2, slit.y);
      ctx.lineTo(slit.x + reach * 1.15 + slit.bw, h);
      ctx.lineTo(slit.x + reach * 0.75 - slit.bw, h);
      ctx.fill();
    }

    // The banner hangs still, except in a storm.
    const gust = f.animate ? f.weather.storm : 0;
    const sway = (p: number): number => Math.sin(f.t * 1.6 - p * 3) * 16 * u * p * gust;
    const [x0, x1] = [banner.x - banner.bw / 2, banner.x + banner.bw / 2];
    const edge = (x: number, from: number, to: number): void => {
      for (let i = 0; i <= 8; i++) {
        const p = lerp(from, to, i / 8);
        ctx.lineTo(x + sway(p), banner.top + banner.len * p);
      }
    };
    ctx.fillStyle = mix('#5a3a1c', '#2a180b', f.night);
    ctx.fillRect(x0 - 18 * u, banner.top - 7 * u, banner.bw + 36 * u, 8 * u);
    for (const [inset, colour] of [[0, mix('#b98a2e', '#7a5218', f.night)], [9 * u, mix('#8c2626', '#4a1210', f.night)]] as const) {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.moveTo(x0 + inset, banner.top);
      edge(x0 + inset, 0, 1 - inset / banner.len);
      ctx.lineTo(banner.x + sway(0.86), banner.top + banner.len * 0.86 - inset);
      edge(x1 - inset, 1 - inset / banner.len, 0);
      ctx.fill();
    }
    // Its charge: a tower.
    const [bx, by, s] = [banner.x + sway(0.5), banner.top + banner.len * 0.52, 30 * u];
    ctx.fillStyle = mix('#d9b04a', '#9c7426', f.night);
    ctx.beginPath();
    for (const [x, y] of [[-1, 2], [-1, -0.6], [-1.4, -0.9], [-1.4, -2], [-0.85, -2], [-0.85, -1.5], [-0.3, -1.5], [-0.3, -2], [0.3, -2], [0.3, -1.5], [0.85, -1.5], [0.85, -2], [1.4, -2], [1.4, -0.9], [1, -0.6], [1, 2], [0.4, 2], [0.4, 1], [-0.4, 1], [-0.4, 2]] as const) ctx.lineTo(bx + x * s, by + y * s);
    ctx.fill();

    for (const t of torches) {
      const size = 46 * u;
      drawFlame(ctx, t.x, t.y, size, f.animate ? f.t : null, t.phase, lerp(0.3, 1, f.night));
      ctx.fillStyle = mix('#4a3018', '#22140a', f.night);
      ctx.beginPath();
      ctx.moveTo(t.x - size * 0.26, t.y - size * 0.08);
      ctx.lineTo(t.x + size * 0.26, t.y - size * 0.08);
      ctx.lineTo(t.x + size * 0.09, t.y + size * 1.5);
      ctx.lineTo(t.x - size * 0.09, t.y + size * 1.5);
      ctx.fill();
      ctx.fillStyle = mix('#2c2621', '#100c09', f.night);
      ctx.fillRect(t.x - size * 0.3, t.y + size * 0.28, size * 0.6, size * 0.12);
      ctx.fillRect(t.x - size * 0.22, t.y + size * 0.85, size * 0.44, size * 0.1);
    }
  };
};
