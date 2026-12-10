import { clamp, fillSky, glow, mix, type SceneCreate } from '@dash/ui/scene-kit';
import { starLayer } from './stars.js';

/** A window of the station: stars turning slowly behind it, light strips in the frame, frost on the glass in dull weather. */
export const createStation: SceneCreate = ({ w, h, rand, layer }) => {
  const b = clamp(Math.min(w, h) * 0.055, 18, 56);
  const cut = b * 2.2;
  const diag = Math.hypot(w, h);
  const stars = starLayer(rand, diag, diag, Math.round(Math.min(520, (diag * diag) / 4200)), 1.6);
  const struts = w > h ? [w / 3, (2 * w) / 3] : [w / 2];
  const rivets = Array.from({ length: 40 }, () => rand());

  const opening = (c: CanvasRenderingContext2D, inset: number): void => {
    const [l, t, r, o] = [inset, inset, w - inset, h - inset];
    c.moveTo(l + cut, t);
    c.lineTo(r - cut, t);
    c.lineTo(r, t + cut);
    c.lineTo(r, o - cut);
    c.lineTo(r - cut, o);
    c.lineTo(l + cut, o);
    c.lineTo(l, o - cut);
    c.lineTo(l, t + cut);
    c.closePath();
  };
  const frame = (wall: string, edge: string, seam: string) =>
    layer(w, h, (c) => {
      c.fillStyle = wall;
      c.beginPath();
      c.rect(0, 0, w, h);
      opening(c, b);
      c.fill('evenodd');
      for (const x of struts) c.fillRect(x - b * 0.22, 0, b * 0.44, h);
      c.strokeStyle = edge;
      c.lineWidth = 2;
      c.beginPath();
      opening(c, b);
      c.stroke();
      c.strokeStyle = seam;
      c.lineWidth = 1;
      c.beginPath();
      for (let x = b * 3; x < w; x += b * 4) {
        c.moveTo(x, 0);
        c.lineTo(x, b);
        c.moveTo(x, h - b);
        c.lineTo(x, h);
      }
      c.stroke();
      c.fillStyle = seam;
      rivets.forEach((p, i) => c.fillRect(p * w, i % 2 ? b * 0.2 : h - b * 0.25, 2, 2));
    });
  const dayFrame = frame('#d3deeb', '#8ea6c2', '#a9bbd0');
  const nightFrame = frame('#121930', '#33457a', '#26335c');

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#dceafa', '#0a0f2a', f.night), mix('#bfd5ee', '#05071a', f.night)]);
    glow(ctx, w * 0.75, h * 0.3, Math.max(w, h) * 0.5, f.night > 0.5 ? '#3a2f8f' : '#ffffff', 0.45);
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate(f.t * 0.004);
    ctx.translate(-diag / 2, -diag / 2);
    stars(ctx, 0, f.t, f.night);
    ctx.restore();

    const frost = clamp(f.weather.fog + f.weather.cloudy * 0.55 + f.weather.snow);
    if (frost > 0.01) {
      const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, diag * 0.52);
      g.addColorStop(0, 'rgba(225,240,255,0)');
      g.addColorStop(0.6, `rgba(225,240,255,${(0.16 * frost).toFixed(3)})`);
      g.addColorStop(1, `rgba(235,246,255,${(0.6 * frost).toFixed(3)})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    if (dayFrame) ctx.drawImage(dayFrame, 0, 0, w, h);
    if (nightFrame && f.night > 0) {
      ctx.globalAlpha = f.night;
      ctx.drawImage(nightFrame, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    // Light strips: white by day, cyan at night; they breathe very slowly.
    const strip = mix('#ffffff', '#4de3ff', f.night, 0.75 + 0.15 * Math.sin(f.t * 0.6));
    for (const y of [b * 0.55, h - b * 0.55]) {
      glow(ctx, w / 2, y, w * 0.3, f.night > 0.5 ? '#4de3ff' : '#ffffff', 0.1);
      ctx.fillStyle = strip;
      ctx.fillRect(cut + b, y - 1.5, w - 2 * (cut + b), 3);
    }
  };
};
