import { clamp, fillMoon, fillSky, glow, lerp, litFraction, mix, type SceneCreate, type SceneFrame } from '@dash/ui/scene-kit';
import { starLayer } from './stars.js';

/** Lit share of the little moon: the real phase. */
export const moonLit = (f: Pick<SceneFrame, 'moon'>): number => litFraction(f.moon);

/** The limb of a large planet with its atmosphere, and a small moon in its real phase. The light follows the sun's altitude. */
export const createPlanet: SceneCreate = ({ w, h, rand, layer }) => {
  const R = Math.max(w, h) * 0.85;
  const cx = w * 0.72;
  const cy = h * 0.58 + R;
  const stars = starLayer(rand, w, h * 0.8, Math.round(Math.min(260, (w * h) / 5000)), 1.4);
  const moon = { x: w * 0.2, y: h * 0.26, r: clamp(Math.min(w, h) * 0.06, 18, 60) };
  const craters = Array.from({ length: 7 }, () => {
    const a = rand() * 6.28;
    const d = Math.sqrt(rand()) * 0.75;
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: 0.08 + rand() * 0.13 };
  });
  // Cloud bands that follow the curve, only the visible part of the disc. Painted tiny: scaling it up is the blur.
  const bands = layer(w, h, (c) => {
    c.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      const r = R * (1 - 0.012 - rand() * 0.38);
      const a = -Math.PI / 2 + (rand() - 0.6) * 0.9;
      c.strokeStyle = `rgba(255,255,255,${(0.04 + rand() * 0.07).toFixed(3)})`;
      c.lineWidth = h * (0.01 + rand() * 0.035);
      c.beginPath();
      c.arc(cx, cy, r, a, a + 0.1 + rand() * 0.4);
      c.stroke();
    }
  }, 0.06);

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#eef5fd', '#060918', f.night), mix('#d5e4f5', '#0b1233', f.night)]);
    stars(ctx, -f.t * 0.8, f.t, f.night);

    // Light comes from straight above at a high sun and sinks behind the left edge of the limb in the evening.
    const up = clamp((f.sun + 18) / 78);
    const angle = lerp(-Math.PI * 0.93, -Math.PI * 0.55, up);
    const lx = cx + Math.cos(angle) * R;
    const ly = cy + Math.sin(angle) * R;

    glow(ctx, lx, ly, R * 0.75, f.night > 0.5 ? '#2f7fd0' : '#9cc8f2', lerp(0.35, 0.6, up));
    const air = ctx.createRadialGradient(cx, cy, R * 0.985, cx, cy, R * 1.05);
    air.addColorStop(0, mix('#8fc4f4', '#4db8ff', f.night, 0.75));
    air.addColorStop(0.3, mix('#8fc4f4', '#2c6fd0', f.night, 0.3));
    air.addColorStop(1, mix('#8fc4f4', '#2c6fd0', f.night, 0));
    ctx.fillStyle = air;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.05, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = mix('#7fa9d4', '#050a1c', f.night);
    ctx.fillRect(0, 0, w, h);
    const lit = ctx.createRadialGradient(lx, ly, 0, lx, ly, R * lerp(0.7, 1.35, up));
    lit.addColorStop(0, mix('#f2f8ff', '#5fb4ea', f.night, 0.95));
    lit.addColorStop(0.45, mix('#b5d3ef', '#1f4f9a', f.night, 0.7));
    lit.addColorStop(1, mix('#8fb5dc', '#0a1638', f.night, 0));
    ctx.fillStyle = lit;
    ctx.fillRect(0, 0, w, h);
    if (bands) {
      ctx.globalAlpha = lerp(1, 0.5, f.night);
      ctx.drawImage(bands, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    ctx.restore();

    glow(ctx, moon.x, moon.y, moon.r * 3.2, '#cfe2ff', 0.22 * moonLit(f));
    ctx.fillStyle = mix('#b9cce2', '#161d3a', f.night);
    ctx.beginPath();
    ctx.arc(moon.x, moon.y, moon.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = mix('#ffffff', '#dfe8f7', f.night);
    fillMoon(ctx, moon.x, moon.y, moon.r, f.moon);
    ctx.fillStyle = mix('#7d93b0', '#0a1030', f.night, 0.22);
    for (const c of craters) {
      ctx.beginPath();
      ctx.arc(moon.x + c.x * moon.r, moon.y + c.y * moon.r, c.r * moon.r, 0, Math.PI * 2);
      ctx.fill();
    }
  };
};
