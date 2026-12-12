import { clamp, fillMoon, fillSky, glow, lerp, type SceneCreate } from '@dash/ui/scene-kit';
import { foot, peak, penLine, pine, smooth, puff, range, starField, twoTone, veil, type PeakStyle, type Pt } from './ink.js';

/** Pen-hatched ranges in the manner of an old chart: ridges fading into mist, a river in the valley, a lone tower on a far crag. */
export const createMountains: SceneCreate = (setup) => {
  const { w, h, rand } = setup;
  const u = clamp(Math.min(w, h) / 800, 0.6, 1.6);
  const moon = { x: w * 0.74, y: h * 0.19, r: Math.min(w, h) * 0.04 };
  const tower = { x: w * 0.235, base: h * 0.5, height: h * 0.27 };
  const stars = starField(rand, w, h, Math.round((w * h) / 4200), h * 0.46);
  const mist = Array.from({ length: 8 }, (_, i) => ({
    x: rand() * w,
    y: h * (0.46 + i * 0.045 + rand() * 0.03),
    rx: w * (0.14 + rand() * 0.2),
    ry: h * (0.014 + rand() * 0.022),
    v: 4 + rand() * 7,
    a: 0.28 + rand() * 0.3,
  }));
  const birds = Array.from({ length: 5 }, () => ({ x: rand() * w, y: h * (0.12 + rand() * 0.2), v: 14 + rand() * 12, s: (7 + rand() * 6) * u, p: rand() * 6 }));

  const sky = twoTone(setup, 'middle-earth/mountains-sky', (c, night) => {
    if (night) {
      fillSky(c, w, h, ['#040715', '#0a1230', '#17274e', '#2b3d6b']);
      glow(c, w * 0.5, h * 0.56, w * 0.7, '#4f6aa8', 0.35);
    } else {
      fillSky(c, w, h, ['#e2d4ad', '#ebdfbc', '#f2e8cb', '#f0e5c6']);
      glow(c, moon.x, moon.y, w * 0.4, '#d98a5a', 0.3);
      // The sun, a wash of rubric red with a pen ring.
      c.fillStyle = 'rgba(166,46,28,0.72)';
      c.beginPath();
      c.arc(moon.x, moon.y, moon.r * 1.15, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = 'rgba(38,29,20,0.7)';
      c.lineWidth = 1.2 * u;
      for (const k of [1.15, 1.5]) {
        c.beginPath();
        c.arc(moon.x, moon.y, moon.r * k, 0, Math.PI * 2);
        c.stroke();
      }
      // Parchment grain: faint stains.
      for (let i = 0; i < 40; i++) glow(c, rand() * w, rand() * h * 0.7, (60 + rand() * 200) * u, '#b48a4a', 0.05 + rand() * 0.06);
    }
  });

  const land = twoTone(setup, 'middle-earth/mountains-land', (c, night, r) => {
    const style = (k: number): PeakStyle =>
      night
        ? [
            { ink: 'rgba(8,12,30,0.55)', fill: '#2d3f6b', snow: '#9fb4da', gap: 4.2 * u, lw: 0.8 * u, density: 0.7, lit: 'rgba(190,208,238,0.45)' },
            { ink: 'rgba(5,8,22,0.7)', fill: '#1d2c52', snow: '#b8cae8', gap: 4.6 * u, lw: 0.9 * u, density: 0.75, lit: 'rgba(200,216,244,0.55)' },
            { ink: 'rgba(3,5,14,0.9)', fill: '#101b3a', snow: '#d4e0f4', gap: 5 * u, lw: 1 * u, density: 0.85, lit: 'rgba(222,232,250,0.65)' },
          ][k]!
        : [
            { ink: 'rgba(58,44,30,0.5)', fill: '#e8dcba', snow: '#f4ecd2', gap: 4.2 * u, lw: 0.8 * u, density: 0.75 },
            { ink: 'rgba(48,36,24,0.72)', fill: '#ece1c0', snow: '#f6eed6', gap: 4.6 * u, lw: 0.9 * u, density: 0.88 },
            { ink: 'rgba(34,26,18,0.92)', fill: '#f0e6c6', snow: '#f8f1da', gap: 5 * u, lw: 1.05 * u, density: 0.97 },
          ][k]!;
    const fog = night ? '#4a6096' : '#f1e7c9';
    const ink = night ? '#02040c' : '#241b12';

    // Ridge 0, far: one tall crag with a tower, small peaks around it.
    foot(c, w, h, h * 0.5, style(0).fill);
    range(c, r, w, h * 0.5, h * 0.02, w * 0.08, w * 0.17, h * 0.15, style(0), (x) => Math.abs(x - tower.x) < w * 0.07);
    peak(c, r, tower.x, tower.base, w * 0.17, tower.height, style(0));
    veil(c, w, h * 0.38, h * 0.55, fog, night ? 0.38 : 0.55);
    // The tower, far off: a slim keep with a tiny pennant of rubric red.
    {
      const [tx, ty, tw, th] = [tower.x, tower.base - tower.height, w * 0.0075, h * 0.062];
      c.fillStyle = night ? '#16213f' : '#efe4c4';
      c.strokeStyle = ink;
      c.lineWidth = 1.1 * u;
      c.beginPath();
      c.moveTo(tx - tw, ty + th * 0.4);
      c.lineTo(tx - tw, ty - th * 0.6);
      c.lineTo(tx - tw * 1.35, ty - th * 0.6);
      c.lineTo(tx - tw * 1.35, ty - th * 0.78);
      c.lineTo(tx + tw * 1.35, ty - th * 0.78);
      c.lineTo(tx + tw * 1.35, ty - th * 0.6);
      c.lineTo(tx + tw, ty - th * 0.6);
      c.lineTo(tx + tw, ty + th * 0.4);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(tx - tw * 1.35, ty - th * 0.78);
      c.lineTo(tx, ty - th * 1.12);
      c.lineTo(tx + tw * 1.35, ty - th * 0.78);
      c.fillStyle = night ? '#2a3a66' : '#9a2a18';
      c.fill();
      c.stroke();
      c.beginPath();
      c.moveTo(tx, ty - th * 1.12);
      c.lineTo(tx, ty - th * 1.5);
      c.stroke();
      c.fillStyle = night ? '#e2b858' : '#9a2a18';
      c.beginPath();
      c.moveTo(tx, ty - th * 1.5);
      c.lineTo(tx + tw * 3.2, ty - th * 1.4);
      c.lineTo(tx, ty - th * 1.3);
      c.fill();
    }

    // Ridge 1.
    foot(c, w, h, h * 0.6, style(1).fill);
    range(c, r, w, h * 0.6, h * 0.025, w * 0.13, w * 0.27, h * 0.25, style(1), (x) => x > w * 0.13 && x < w * 0.35);
    veil(c, w, h * 0.48, h * 0.66, fog, night ? 0.34 : 0.5);

    // Ridge 2: the great range, with a pass in the middle where the river comes out.
    foot(c, w, h, h * 0.73, style(2).fill);
    range(c, r, w, h * 0.73, h * 0.03, w * 0.16, w * 0.33, h * 0.33, style(2), (x) => (x > w * 0.4 && x < w * 0.6) || (x > w * 0.16 && x < w * 0.31));
    veil(c, w, h * 0.6, h * 0.78, fog, night ? 0.3 : 0.45);

    // Valley floor, grass ticks fading towards the viewer.
    const floor = night ? '#0a1328' : '#eadfbd';
    c.fillStyle = floor;
    c.fillRect(0, h * 0.77, w, h);
    c.strokeStyle = night ? 'rgba(150,172,214,0.28)' : 'rgba(36,27,18,0.5)';
    c.lineWidth = 0.9 * u;
    c.beginPath();
    for (let y = h * 0.775; y < h; y += 6.5 * u) {
      const k = (y - h * 0.775) / (h * 0.225);
      for (let x = r() * 12; x < w; x += (14 - k * 5) * u * (0.6 + r() * 0.8)) {
        c.moveTo(x, y);
        c.lineTo(x + (1 + k * 2) * u, y - (2.2 + k * 3.2) * u);
      }
    }
    c.stroke();
    // Low foothills hide where the range meets the floor.
    range(c, r, w, h * 0.8, h * 0.012, w * 0.11, w * 0.24, h * 0.07, style(2), (x) => x > w * 0.36 && x < w * 0.64);
    veil(c, w, h * 0.7, h * 0.8, fog, night ? 0.22 : 0.4);

    // The river: from the pass, widening as it bends towards us.
    const bank = (side: -1 | 1): Pt[] =>
      Array.from({ length: 48 }, (_, i) => {
        const t = i / 47;
        const x = w * 0.5 + Math.sin(t * 5.4 + 0.5) * w * 0.085 * (0.3 + t) - t * w * 0.05;
        return [x + side * (w * 0.003 + Math.pow(t, 1.5) * w * 0.062), h * 0.705 + t * h * 0.31] as Pt;
      });
    const [lb, rb] = [bank(-1), bank(1)];
    c.beginPath();
    lb.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    rb.slice().reverse().forEach(([x, y]) => c.lineTo(x, y));
    c.closePath();
    c.fillStyle = night ? '#16305c' : '#cbd2bf';
    c.fill();
    penLine(c, r, lb, 1.3 * u, ink, 0.5);
    penLine(c, r, rb, 1.3 * u, ink, 0.5);
    c.strokeStyle = night ? 'rgba(210,224,248,0.55)' : 'rgba(36,27,18,0.45)';
    c.lineWidth = 0.9 * u;
    c.beginPath();
    for (let i = 3; i < 47; i += 2) {
      const [l, rr] = [lb[i]!, rb[i]!];
      for (let k = 0; k < 3; k++) {
        const x = lerp(l[0], rr[0], 0.2 + r() * 0.6);
        const y = l[1] + (r() - 0.5) * 4;
        c.moveTo(x - (3 + i * 0.4) * u, y);
        c.lineTo(x + (3 + i * 0.4) * u, y);
      }
    }
    c.stroke();

    // Foreground slopes either side, wooded with pines.
    const slope = (side: -1 | 1): void => {
      const x0 = side < 0 ? 0 : w;
      const pts: Pt[] = [
        [x0, h * 0.7],
        [x0 - side * w * 0.12, h * 0.76],
        [x0 - side * w * 0.26, h * 0.88],
        [x0 - side * w * 0.34, h * 1.02],
        [x0, h * 1.02],
      ];
      c.beginPath();
      smooth(c, pts.slice(0, 4));
      c.lineTo(x0, h * 1.02);
      c.closePath();
      c.fillStyle = night ? '#070d1e' : '#efe5c5';
      c.fill();
      c.strokeStyle = ink;
      c.lineWidth = 1.4 * u;
      c.beginPath();
      smooth(c, pts.slice(0, 4));
      c.stroke();
      // Hatching down the slope.
      c.strokeStyle = night ? 'rgba(130,152,196,0.25)' : 'rgba(36,27,18,0.45)';
      c.lineWidth = 0.9 * u;
      c.beginPath();
      for (let i = 0; i < 130; i++) {
        const y = h * (0.72 + r() * 0.3);
        const edge = lerp(0, w * 0.34, clamp((y - h * 0.7) / (h * 0.32))) * (0.4 + r() * 0.6);
        const x = x0 - side * edge * r();
        c.moveTo(x, y);
        c.lineTo(x + side * 7 * u, y + 5 * u);
      }
      c.stroke();
      for (let i = 0; i < 16; i++) {
        const y = h * (0.74 + r() * 0.22);
        const reach = lerp(w * 0.04, w * 0.3, clamp((y - h * 0.74) / (h * 0.24)));
        pine(c, x0 - side * (r() * reach), y, (28 + (y / h - 0.7) * 150) * u, ink, night ? '#0c1830' : '#e4d8b2', 1 * u);
      }
    };
    slope(-1);
    slope(1);
    // Vignette of the page.
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.max(w, h) * 0.78);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, night ? 'rgba(0,0,10,0.5)' : 'rgba(110,76,34,0.32)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  });

  return (ctx, f) => {
    sky(ctx, f.night);
    stars(ctx, f.t, f.night, '#e8eefc');
    if (f.night > 0.02) {
      glow(ctx, moon.x, moon.y, moon.r * 7, '#9fb4e6', 0.5 * f.night);
      ctx.fillStyle = `rgba(190,205,235,${(0.18 * f.night).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(moon.x, moon.y, moon.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(238,243,255,${f.night.toFixed(3)})`;
      fillMoon(ctx, moon.x, moon.y, moon.r, f.moon);
    }
    land(ctx, f.night);

    // The tower's one window, lit at night.
    if (f.night > 0.02) {
      const flick = f.animate ? 0.85 + 0.15 * Math.sin(f.t * 3.1) * Math.sin(f.t * 1.3) : 1;
      glow(ctx, tower.x, tower.base - tower.height - h * 0.008, h * 0.05, '#ffcf70', 0.9 * f.night * flick);
    }
    // Mist drifting between the ridges.
    for (const m of mist) {
      const x = (((m.x + f.t * m.v) % (w + m.rx * 2)) + w + m.rx * 2) % (w + m.rx * 2) - m.rx;
      puff(ctx, x, m.y, m.rx, m.ry, f.night > 0.5 ? '#7c92c4' : '#f6eed6', m.a * (f.night > 0.5 ? 0.55 : 0.8));
    }
    // A few birds by day.
    if (f.night < 0.9) {
      ctx.strokeStyle = `rgba(36,27,18,${(0.8 * (1 - f.night)).toFixed(3)})`;
      ctx.lineWidth = 1.2 * u;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const b of birds) {
        const x = (((b.x + f.t * b.v) % (w + 40)) + w + 40) % (w + 40) - 20;
        const y = b.y + Math.sin(f.t * 0.4 + b.p) * 6;
        const flap = f.animate ? Math.sin(f.t * 5 + b.p) * b.s * 0.25 : 0;
        ctx.moveTo(x - b.s, y - b.s * 0.3 + flap);
        ctx.quadraticCurveTo(x - b.s * 0.4, y - b.s * 0.45, x, y);
        ctx.quadraticCurveTo(x + b.s * 0.4, y - b.s * 0.45, x + b.s, y - b.s * 0.3 + flap);
      }
      ctx.stroke();
    }
  };
};
