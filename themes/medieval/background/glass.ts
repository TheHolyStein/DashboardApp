import { clamp, fillMoon, fillSky, glow, lerp, litFraction, mix, rainField, wetness, type SceneCreate } from '@dash/ui/scene-kit';
import { stoneWall } from './stone.js';

const PANES = ['#a3282a', '#1f4f8c', '#d9a032', '#2f6b45', '#6a3470', '#c9652a', '#2b7a86'];

/** A pointed window of coloured glass. The sun behind it throws patches of colour on the wall; at night the moon stands in it. */
export const createGlass: SceneCreate = (setup) => {
  const { w, h, rand, layer } = setup;
  const u = clamp(Math.min(w, h) / 800, 0.5, 1.5);
  const wall = stoneWall(setup, 52 * u);
  const ww = Math.min(w * 0.62, h * 0.62);
  const win = { x: (w - ww) / 2, y: h * 0.06, w: ww, h: h * 0.86 };
  const mid = win.x + win.w / 2;
  const spring = win.y + win.w * 0.8;
  const arch = (c: CanvasRenderingContext2D, grow = 0): void => {
    const [l, r, b] = [win.x - grow, win.x + win.w + grow, win.y + win.h + grow];
    c.beginPath();
    c.moveTo(l, b);
    c.lineTo(l, spring);
    c.quadraticCurveTo(l, win.y + win.w * 0.28 - grow, mid, win.y - grow * 1.2);
    c.quadraticCurveTo(r, win.y + win.w * 0.28 - grow, r, spring);
    c.lineTo(r, b);
    c.closePath();
  };
  const rose = { x: mid, y: win.y + win.w * 0.56, r: win.w * 0.3 };
  const glass = layer(w, h, (c) => {
    arch(c);
    c.clip();
    c.lineWidth = 3.5 * u;
    c.strokeStyle = '#1a120c';
    // Lozenges below and around the rose.
    const s = win.w / 7;
    for (let row = 0, y = win.y - s; y < win.y + win.h + s; row++, y += s * 0.75) {
      for (let x = win.x - s + (row % 2 ? s / 2 : 0); x < win.x + win.w + s; x += s) {
        const ring = Math.abs(x - mid) > win.w * 0.36 || y > win.y + win.h * 0.92;
        c.fillStyle = (ring ? PANES[1] : PANES[Math.floor(rand() * PANES.length)]) ?? '#a3282a';
        c.globalAlpha = 0.75 + rand() * 0.25;
        c.beginPath();
        c.moveTo(x, y - s * 0.75);
        c.lineTo(x + s / 2, y);
        c.lineTo(x, y + s * 0.75);
        c.lineTo(x - s / 2, y);
        c.closePath();
        c.fill();
        c.globalAlpha = 1;
        c.stroke();
      }
    }
    // The rose: two rings of petals.
    c.lineWidth = 4.5 * u;
    for (const [n, r0, r1, off] of [[12, 0.56, 1, 0], [8, 0.2, 0.56, 3]] as const) {
      for (let i = 0; i < n; i++) {
        const [a0, a1] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
        c.fillStyle = PANES[(i + off) % (n === 12 ? 4 : 3)] ?? '#d9a032';
        c.beginPath();
        c.arc(rose.x, rose.y, rose.r * r1, a0, a1);
        c.arc(rose.x, rose.y, rose.r * r0, a1, a0, true);
        c.closePath();
        c.fill();
        c.stroke();
      }
    }
    // Its centre is clear glass: the moon shines through there.
    c.globalCompositeOperation = 'destination-out';
    c.beginPath();
    c.arc(rose.x, rose.y, rose.r * 0.2, 0, Math.PI * 2);
    c.fill();
    c.globalCompositeOperation = 'source-over';
    c.stroke();
  });
  const patches = Array.from({ length: 16 }, (_, i) => ({ x: rand(), y: rand(), r: (50 + rand() * 90) * u, colour: PANES[i % PANES.length] ?? '#d9a032' }));
  const rain = rainField(setup, Math.round(Math.min(170, w / 7)));

  return (ctx, f) => {
    ctx.fillStyle = '#6f5f4a';
    ctx.fillRect(0, 0, w, h);
    if (wall) ctx.drawImage(wall, 0, 0, w, h);
    ctx.fillStyle = mix('#d9c294', '#0d0805', f.night, Number(lerp(0.3, 0.84, f.night).toFixed(3)));
    ctx.fillRect(0, 0, w, h);

    const dull = clamp(f.weather.cloudy + f.weather.fog + f.weather.snow + wetness(f)) * 0.45;
    const sun = clamp((f.sun + 6) / 40) * (1 - dull) * (1 - f.night * 0.7);
    // Patches of coloured light; the lower the sun, the further they reach across the wall.
    const reach = lerp(0.6, 0.15, clamp(f.sun / 60));
    for (const p of patches) glow(ctx, w * (p.x * 0.9 + reach * 0.3), h * (0.35 + p.y * 0.6), p.r * 1.6, p.colour, 0.5 * sun);

    ctx.fillStyle = mix('#8a7658', '#1d140c', f.night);
    arch(ctx, 20 * u);
    ctx.fill();
    ctx.fillStyle = mix('#57462f', '#0d0805', f.night);
    arch(ctx, 7 * u);
    ctx.fill();

    ctx.save();
    arch(ctx);
    ctx.clip();
    // Outside.
    fillSky(ctx, w, h, [mix('#f7f0dc', '#0f1730', f.night), mix('#fffaf0', '#1a2440', f.night)]);
    if (f.night > 0.01) {
      const lit = litFraction(f.moon);
      glow(ctx, rose.x, rose.y, win.w * 0.6, '#c8d4ee', 0.5 * lit * f.night);
    }
    if (glass) {
      ctx.globalAlpha = lerp(0.88, 0.72, f.night);
      ctx.drawImage(glass, 0, 0, w, h);
      ctx.globalAlpha = 1;
    }
    if (f.night > 0.01) {
      ctx.globalAlpha = f.night;
      ctx.fillStyle = '#e9ecf2';
      fillMoon(ctx, rose.x, rose.y, rose.r * 0.16, f.moon);
      ctx.globalAlpha = 1;
    }
    rain(ctx, f.t, wetness(f), mix('#ffffff', '#a9b6d2', f.night, 0.45));
    ctx.fillStyle = `rgba(13,8,5,${(0.5 * (1 - clamp(sun * 1.6))).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  };
};
