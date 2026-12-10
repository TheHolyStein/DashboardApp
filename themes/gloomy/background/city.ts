import { clamp, fillSky, lerp, mix, rainField, wetness, type SceneCreate } from '@dash/ui/scene-kit';
import { fogBands } from './fog.js';

interface House { x: number; w: number; top: number; roof: 'flat' | 'gable' | 'spire' | 'stack' }

/** An overcast skyline. Windows are lit one by one as the sun sinks below the horizon; fog swallows the far rows. */
export const createCity: SceneCreate = (setup) => {
  const { w, h, rand } = setup;
  const clouds = fogBands(setup, 4, 0, 0.45);
  const mist = fogBands(setup, 6, 0.55, 1);
  const rain = rainField(setup, Math.round(Math.min(200, w / 6)));
  const unit = clamp(Math.min(w, h) / 900, 0.55, 1.4);
  const rows = [
    { day: '#979ba0', night: '#22252a', base: 0.5, spread: 0.14, wide: 46 },
    { day: '#72777c', night: '#16181c', base: 0.62, spread: 0.16, wide: 66 },
    { day: '#494d52', night: '#0b0c0e', base: 0.78, spread: 0.14, wide: 96 },
  ].map((row, depth) => {
    const houses: House[] = [];
    for (let x = -20; x < w + 20; ) {
      const width = row.wide * unit * (0.6 + rand() * 0.9);
      const r = rand();
      houses.push({ x, w: width + 1, top: h * (row.base - rand() * row.spread), roof: r < 0.1 ? 'spire' : r < 0.45 ? 'gable' : r < 0.65 ? 'stack' : 'flat' });
      x += width;
    }
    const windows = houses.flatMap((b) => {
      const [cw, ch] = [13 * unit * (0.7 + depth * 0.25), 20 * unit * (0.7 + depth * 0.25)];
      const out: Array<{ x: number; y: number; w: number; h: number; at: number }> = [];
      for (let y = b.top + ch; y < h; y += ch) {
        for (let x = b.x + cw * 0.6; x < b.x + b.w - cw * 0.8; x += cw) {
          // `at` is the moment (0 = sunset, 1 = full night) the light goes on; most windows stay dark.
          if (rand() < 0.13) out.push({ x, y, w: cw * 0.42, h: ch * 0.42, at: rand() });
        }
      }
      return out;
    });
    return { ...row, houses, windows };
  });

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#9a9fa5', '#0e0f12', f.night), mix('#b9bdc1', '#1b1d22', f.night), mix('#cccfd1', '#2f3138', f.night)]);
    clouds(ctx, f.t, f.night, 0.6 - f.weather.clear * 0.35 + f.weather.storm * 0.3);
    const dark = clamp(-f.sun / 12);
    const fade = clamp(f.weather.fog + f.weather.snow * 0.3 + wetness(f) * 0.2);
    rows.forEach((row, i) => {
      ctx.globalAlpha = 1 - fade * (0.85 - i * 0.3);
      ctx.fillStyle = mix(row.day, row.night, f.night);
      ctx.beginPath();
      for (const b of row.houses) {
        const mid = b.x + b.w / 2;
        ctx.moveTo(b.x, h);
        ctx.lineTo(b.x, b.top);
        if (b.roof === 'gable') ctx.lineTo(mid, b.top - b.w * 0.45);
        if (b.roof === 'spire') {
          ctx.lineTo(mid - b.w * 0.12, b.top - b.w * 0.3);
          ctx.lineTo(mid, b.top - b.w * 1.5);
          ctx.lineTo(mid + b.w * 0.12, b.top - b.w * 0.3);
        }
        if (b.roof === 'stack') {
          ctx.lineTo(b.x + b.w * 0.6, b.top);
          ctx.lineTo(b.x + b.w * 0.6, b.top - b.w * 0.3);
          ctx.lineTo(b.x + b.w * 0.75, b.top - b.w * 0.3);
          ctx.lineTo(b.x + b.w * 0.75, b.top);
        }
        ctx.lineTo(b.x + b.w, b.top);
        ctx.lineTo(b.x + b.w, h);
      }
      ctx.fill();
      const lit = row.windows.filter((v) => v.at < dark);
      if (lit.length > 0) {
        ctx.fillStyle = mix('#8f7350', '#d9a864', i / 2, lerp(0.55, 0.9, i / 2));
        ctx.beginPath();
        for (const v of lit) ctx.rect(v.x, v.y, v.w, v.h);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      mist(ctx, f.t, f.night, 0.3 + fade * 0.6 - f.weather.clear * 0.15, i * 2, i * 2 + 2);
    });
    rain(ctx, f.t, wetness(f), mix('#5f656b', '#9aa3ad', f.night, 0.35));
  };
};
