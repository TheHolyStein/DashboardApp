import { clamp, fillSky, glow, lerp, mix, wetness, type SceneCreate } from '@dash/ui/scene-kit';

/** Seen through a window: blurred lights beyond; running drops in wet weather, condensation on the glass otherwise. */
export const createWindow: SceneCreate = ({ w, h, rand }) => {
  const unit = Math.min(w, h);
  const lights = Array.from({ length: 22 }, () => ({ x: rand() * w, y: h * (0.42 + rand() * 0.45), r: unit * (0.025 + rand() * 0.06), a: 0.25 + rand() * 0.5, warm: rand() }));
  const shapes = Array.from({ length: 7 }, (_, i) => ({ x: (i / 7) * w + rand() * 40 - 40, w: w * (0.12 + rand() * 0.1), h: h * (0.25 + rand() * 0.3) }));
  const drops = Array.from({ length: Math.round(Math.min(230, (w * h) / 4600)) }, () => ({ x: rand() * w, y: rand() * h, r: 1.2 + Math.pow(rand(), 3) * 4.5 }));
  const runners = Array.from({ length: Math.round(Math.min(26, w / 45)) }, () => ({ x: rand() * w, y: rand() * h, v: 14 + rand() * 46, r: 2.4 + rand() * 2.4, tail: h * (0.08 + rand() * 0.2), p: rand() * 6.28 }));
  const bars = w > h ? [w / 3, (2 * w) / 3] : [w / 2];
  const bar = clamp(unit * 0.014, 6, 14);

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#b4b8bc', '#111317', f.night), mix('#c6c9cb', '#1b1d22', f.night), mix('#a9adb0', '#16171a', f.night)]);
    // Houses across the street, out of focus: stacked translucent boxes with soft edges.
    for (const s of shapes) {
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = mix('#7d8286', '#0b0c0e', f.night, 0.14);
        ctx.fillRect(s.x - k * 5, h * 0.86 - s.h - k * 5, s.w + k * 10, s.h + h * 0.2);
      }
    }
    for (const l of lights) glow(ctx, l.x, l.y, l.r * lerp(1.1, 1.7, f.night), f.night > 0.5 ? (l.warm > 0.3 ? '#e0a561' : '#c98078') : '#f1f1ea', l.a * lerp(0.35, 0.85, f.night));

    const wet = wetness(f);
    const dry = 1 - wet;
    if (dry > 0.01) {
      // Condensation gathers towards the sill.
      const haze = clamp(0.55 + f.weather.fog * 0.35 + f.weather.snow * 0.25 - f.weather.clear * 0.25) * dry;
      const g = ctx.createLinearGradient(0, h * 0.25, 0, h);
      g.addColorStop(0, mix('#e6e8e9', '#8b9098', f.night, 0));
      g.addColorStop(1, mix('#e6e8e9', '#8b9098', f.night, Number((haze * lerp(0.7, 0.35, f.night)).toFixed(3))));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    if (wet > 0.01) {
      const body = mix('#5c6267', '#0c0d10', f.night, 0.45);
      const shine = mix('#ffffff', '#d8c9b4', f.night, 0.7);
      const drop = (x: number, y: number, r: number): void => {
        ctx.fillStyle = body;
        ctx.beginPath();
        ctx.ellipse(x, y, r, r * 1.25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = shine;
        ctx.fillRect(x - r * 0.35, y + r * 0.35, r * 0.6, r * 0.35);
      };
      for (const d of drops.slice(0, Math.round(drops.length * wet))) drop(d.x, d.y, d.r);
      for (const r of runners.slice(0, Math.round(runners.length * wet))) {
        // Drops hesitate on their way down.
        const fall = f.t * r.v + Math.sin(f.t * 0.9 + r.p) * r.v * 0.8;
        const y = (((r.y + fall) % (h + r.tail)) + h + r.tail) % (h + r.tail);
        const at = (yy: number): number => r.x + Math.sin(yy * 0.018 + r.p) * 5;
        ctx.strokeStyle = mix('#eceeef', '#8f959d', f.night, 0.3);
        ctx.lineWidth = r.r * 0.9;
        ctx.beginPath();
        ctx.moveTo(at(y - r.tail), y - r.tail);
        for (let k = 1; k <= 8; k++) ctx.lineTo(at(y - r.tail * (1 - k / 8)), y - r.tail * (1 - k / 8));
        ctx.stroke();
        drop(at(y), y, r.r);
      }
    }
    // The window's own bars and sill.
    ctx.fillStyle = mix('#54575b', '#08090a', f.night);
    for (const x of bars) ctx.fillRect(x - bar / 2, 0, bar, h);
    ctx.fillRect(0, h * 0.38 - bar / 2, w, bar);
    ctx.fillRect(0, h - bar * 1.6, w, bar * 1.6);
    ctx.fillStyle = mix('#75797d', '#1d1f23', f.night);
    for (const x of bars) ctx.fillRect(x - bar / 2, 0, 1.5, h);
    ctx.fillRect(0, h * 0.38 - bar / 2, w, 1.5);
    ctx.fillRect(0, h - bar * 1.6, w, 1.5);
  };
};
