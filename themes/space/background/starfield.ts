import { clamp, fillSky, glow, mix, type SceneCreate } from '@dash/ui/scene-kit';
import { starLayer } from './stars.js';

const SLOT_S = 40;
const FLIGHT_S = 1.1;

/** One shooting star in every 40-second slot, starting in its first half: 20 to 60 seconds apart. Null between flights. */
export function shootingStar(rand: () => number, w: number, h: number): (t: number) => { x: number; y: number; tx: number; ty: number; p: number } | null {
  const slots = Array.from({ length: 48 }, () => ({ at: rand() * (SLOT_S / 2), x: w * (0.15 + rand() * 0.7), y: h * rand() * 0.4, dir: rand() < 0.5 ? -1 : 1 }));
  return (t) => {
    const slot = slots[Math.floor(t / SLOT_S) % slots.length];
    const p = slot ? ((t % SLOT_S) - slot.at) / FLIGHT_S : -1;
    if (!slot || p < 0 || p > 1) return null;
    const len = Math.min(w, h) * 0.5;
    const x = slot.x + slot.dir * len * p;
    const y = slot.y + len * 0.45 * p;
    return { x, y, tx: x - slot.dir * len * 0.28, ty: y - len * 0.126, p };
  };
}

/** Three parallax star layers; shooting stars at night; aurora bands now and then in a storm. */
export const createStarfield: SceneCreate = ({ w, h, rand }) => {
  const n = Math.min(420, (w * h) / 3600);
  const far = starLayer(rand, w, h, Math.round(n * 0.6), 1.1);
  const mid = starLayer(rand, w, h, Math.round(n * 0.3), 1.7);
  const near = starLayer(rand, w, h, Math.round(n * 0.1), 2.6);
  const star = shootingStar(rand, w, h);
  const bands = Array.from({ length: 3 }, (_, i) => ({ y: h * (0.18 + i * 0.1), phase: rand() * 6.28, colour: ['#3ddc97', '#4de3ff', '#b388ff'][i] ?? '#4de3ff' }));

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#f3f8fe', '#0b1030', f.night), mix('#e3edf9', '#070a1a', f.night), mix('#cfdff1', '#0a0d24', f.night)]);
    glow(ctx, w * 0.18, 0, Math.max(w, h) * 0.6, f.night > 0.5 ? '#26408f' : '#ffffff', 0.5);

    const storm = f.weather.storm * (f.animate ? clamp(Math.sin(f.t / 5) * 1.4) : 0.6);
    if (storm > 0.01) {
      for (const b of bands) {
        const g = ctx.createLinearGradient(0, b.y - h * 0.12, 0, b.y + h * 0.16);
        g.addColorStop(0, mix(b.colour, b.colour, 0, 0));
        g.addColorStop(0.7, mix(b.colour, b.colour, 0, 0.22 * storm));
        g.addColorStop(1, mix(b.colour, b.colour, 0, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        const wave = (x: number): number => Math.sin(x * 5 + b.phase + f.t * 0.25) * h * 0.04;
        for (let i = 0; i <= 24; i++) ctx.lineTo((i / 24) * w, b.y - h * 0.12 + wave(i / 24));
        for (let i = 24; i >= 0; i--) ctx.lineTo((i / 24) * w, b.y + h * 0.16 + wave(i / 24));
        ctx.fill();
      }
    }

    far(ctx, -f.t * 1.2, f.t, f.night);
    mid(ctx, -f.t * 2.6, f.t, f.night);
    near(ctx, -f.t * 5, f.t, f.night);

    const s = f.animate && f.night > 0.5 ? star(f.t) : null;
    if (s) {
      const g = ctx.createLinearGradient(s.tx, s.ty, s.x, s.y);
      g.addColorStop(0, 'rgba(230,244,255,0)');
      g.addColorStop(1, `rgba(230,244,255,${(Math.sin(s.p * Math.PI) * 0.9).toFixed(3)})`);
      ctx.strokeStyle = g;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(s.tx, s.ty);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }
  };
};
