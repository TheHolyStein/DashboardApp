import { clamp, fillSky, glow, mix, wetness, type SceneCreate } from '@dash/ui/scene-kit';

type Point = [number, number];

/** A closed, ragged coastline around a centre. */
function coast(rand: () => number, cx: number, cy: number, rx: number, ry: number): Point[] {
  const waves = Array.from({ length: 9 }, (_, k) => ({ f: k + 2, p: rand() * 6.28, a: (0.2 + rand() * 0.16) / (k + 1.2) }));
  return Array.from({ length: 220 }, (_, i) => {
    const a = (i / 220) * Math.PI * 2;
    const r = 1 + waves.reduce((s, v) => s + Math.sin(a * v.f + v.p) * v.a, 0) + (rand() - 0.5) * 0.025;
    return [cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r];
  });
}
const trace = (c: CanvasRenderingContext2D, pts: Point[]): void => {
  c.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.closePath();
};

/** A hand-drawn chart of lands that do not exist. Ink clouds cross it in dull weather; a candle lights it at night. */
export const createMap: SceneCreate = ({ w, h, rand, layer }) => {
  const u = clamp(Math.min(w, h) / 800, 0.5, 1.5);
  const INK = '#5a3a1c';
  const lands = [coast(rand, w * 0.1, h * 0.75, w * 0.27, h * 0.36), coast(rand, w * 0.9, h * 0.3, w * 0.22, h * 0.36), coast(rand, w * 0.5, h * 0.62, w * 0.07, h * 0.09), coast(rand, w * 0.42, h * 0.12, w * 0.09, h * 0.08)];
  const sheet = layer(w, h, (c) => {
    // Stains and fibres of the parchment.
    for (let i = 0; i < 60; i++) glow(c, rand() * w, rand() * h, (40 + rand() * 190) * u, rand() < 0.6 ? '#b48a4a' : '#fff3cf', 0.05 + rand() * 0.07);
    c.strokeStyle = 'rgba(90,58,28,0.07)';
    c.lineWidth = 1;
    c.beginPath();
    for (let i = 0; i < 420; i++) {
      const [x, y, l] = [rand() * w, rand() * h, 6 + rand() * 22];
      c.moveTo(x, y);
      c.lineTo(x + l, y + (rand() - 0.5) * 4);
    }
    c.stroke();

    // Rhumb lines from the compass rose.
    const [rx, ry, rr] = [w * 0.64, h * 0.8, 62 * u];
    c.strokeStyle = 'rgba(90,58,28,0.16)';
    c.beginPath();
    for (let i = 0; i < 16; i++) {
      c.moveTo(rx, ry);
      c.lineTo(rx + Math.cos((i * Math.PI) / 8) * (w + h), ry + Math.sin((i * Math.PI) / 8) * (w + h));
    }
    c.stroke();

    for (const land of lands) {
      // Water lines: the coast drawn again and again, wider and fainter.
      c.lineJoin = 'round';
      for (const [width, alpha] of [[26, 0.07], [17, 0.1], [9, 0.14]] as const) {
        trace(c, land);
        c.strokeStyle = `rgba(60,96,92,${alpha})`;
        c.lineWidth = width * u;
        c.stroke();
      }
      trace(c, land);
      c.fillStyle = '#ead7a6';
      c.fill();
      c.strokeStyle = INK;
      c.lineWidth = 1.8 * u;
      c.stroke();
      c.save();
      trace(c, land);
      c.clip();
      const xs = land.map((p) => p[0]);
      const ys = land.map((p) => p[1]);
      const [x0, x1, y0, y1] = [Math.max(0, Math.min(...xs)), Math.min(w, Math.max(...xs)), Math.max(0, Math.min(...ys)), Math.min(h, Math.max(...ys))];
      const signs = Array.from({ length: Math.round(((x1 - x0) * (y1 - y0)) / (3600 * u * u)) }, () => ({ x: x0 + rand() * (x1 - x0), y: y0 + rand() * (y1 - y0), s: (9 + rand() * 9) * u, k: rand() })).sort((a, b) => a.y - b.y);
      for (const { x, y, s, k } of signs) {
        c.lineWidth = 1.1 * u;
        c.strokeStyle = 'rgba(90,58,28,0.75)';
        c.fillStyle = '#ead7a6';
        c.beginPath();
        if (k < 0.5) {
          c.moveTo(x - s, y);
          c.lineTo(x - s * 0.1, y - s * 1.3);
          c.lineTo(x + s, y);
          c.fill();
          c.moveTo(x - s * 0.1, y - s * 1.3);
          c.lineTo(x + s * 0.15, y - s * 0.3);
          c.moveTo(x + s * 0.25, y - s * 0.85);
          c.lineTo(x + s * 0.45, y - s * 0.2);
        } else if (k < 0.92) {
          c.arc(x, y - s * 0.8, s * 0.38, 0, Math.PI * 2);
          c.fill();
          c.moveTo(x, y - s * 0.42);
          c.lineTo(x, y);
        } else {
          // A walled town.
          c.rect(x - s * 0.8, y - s * 0.6, s * 1.6, s * 0.6);
          c.rect(x - s * 0.25, y - s * 1.2, s * 0.5, s * 1.2);
          c.fill();
          c.moveTo(x - s * 0.4, y - s * 1.2);
          c.lineTo(x, y - s * 1.8);
          c.lineTo(x + s * 0.4, y - s * 1.2);
        }
        c.stroke();
      }
      c.restore();
    }

    // Compass rose.
    for (let i = 0; i < 16; i++) {
      const len = rr * (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.72 : 0.45);
      c.save();
      c.translate(rx, ry);
      c.rotate((i * Math.PI) / 8);
      c.lineWidth = u;
      c.strokeStyle = INK;
      for (const side of [1, -1]) {
        c.fillStyle = side === 1 ? (i % 4 === 0 ? '#7b1e1e' : INK) : '#efe0b6';
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(side * rr * 0.1, -rr * 0.17);
        c.lineTo(0, -len);
        c.closePath();
        c.fill();
        c.stroke();
      }
      c.restore();
    }
    c.beginPath();
    c.arc(rx, ry, rr * 0.56, 0, Math.PI * 2);
    c.stroke();

    // Sea serpents: humps that rise from the water, a head and a tail.
    for (const [sx, sy, s, dir] of [[0.5, 0.36, 1, 1], [0.76, 0.93, 0.75, -1]] as const) {
      c.save();
      c.translate(w * sx, h * sy);
      c.scale(s * u * dir, s * u);
      c.strokeStyle = INK;
      c.lineWidth = 2;
      c.fillStyle = '#b9b88a';
      for (const [x, r] of [[0, 20], [42, 16], [78, 12]] as const) {
        c.beginPath();
        c.arc(x, 0, r, Math.PI, 0);
        c.arc(x, 0, r * 0.45, 0, Math.PI, true);
        c.closePath();
        c.fill();
        c.stroke();
      }
      c.beginPath();
      c.moveTo(-32, 0);
      c.bezierCurveTo(-34, -22, -30, -38, -46, -42);
      c.lineTo(-64, -36);
      c.lineTo(-50, -32);
      c.bezierCurveTo(-44, -26, -46, -14, -46, 0);
      c.closePath();
      c.fill();
      c.stroke();
      c.beginPath();
      c.arc(-50, -38, 1.6, 0, Math.PI * 2);
      c.moveTo(100, 0);
      c.quadraticCurveTo(104, -16, 116, -18);
      c.moveTo(102, -8);
      c.quadraticCurveTo(112, -6, 118, -8);
      c.stroke();
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        c.moveTo(-62 + i * 23, 5 + (i % 2) * 5);
        c.quadraticCurveTo(-56 + i * 23, (i % 2) * 5, -50 + i * 23, 5 + (i % 2) * 5);
      }
      c.stroke();
      c.restore();
    }
  });
  const clouds = Array.from({ length: 7 }, () => ({ x: rand(), y: h * rand(), s: (34 + rand() * 40) * u, v: 5 + rand() * 7 }));

  return (ctx, f) => {
    fillSky(ctx, w, h, ['#ead6a5', '#e2cc9a', '#d8be86']);
    if (sheet) ctx.drawImage(sheet, 0, 0, w, h);
    const ink = clamp(f.weather.cloudy + wetness(f) + f.weather.snow * 0.6 + f.weather.fog * 0.6);
    if (ink > 0.01) {
      ctx.lineWidth = 1.6 * u;
      for (const c of clouds) {
        const span = w + c.s * 8;
        const x = ((c.x * span + f.t * c.v) % span) - c.s * 4;
        ctx.strokeStyle = `rgba(74,48,24,${(0.6 * ink).toFixed(3)})`;
        ctx.fillStyle = `rgba(216,196,150,${(0.75 * ink).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(x - c.s * 1.6, c.y);
        ctx.arc(x - c.s * 1.1, c.y - c.s * 0.1, c.s * 0.5, Math.PI * 0.9, Math.PI * 1.65);
        ctx.arc(x - c.s * 0.3, c.y - c.s * 0.45, c.s * 0.65, Math.PI * 1.1, Math.PI * 1.85);
        ctx.arc(x + c.s * 0.65, c.y - c.s * 0.25, c.s * 0.55, Math.PI * 1.25, Math.PI * 2.05);
        ctx.arc(x + c.s * 1.3, c.y - c.s * 0.02, c.s * 0.35, Math.PI * 1.4, Math.PI * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    if (f.night > 0) {
      ctx.fillStyle = mix('#1d120a', '#1d120a', 0, 0.74 * f.night);
      ctx.fillRect(0, 0, w, h);
      glow(ctx, w * 0.5, h * 0.95, Math.max(w, h) * 0.7, '#e08a2c', 0.3 * f.night);
    }
    const edge = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.56);
    edge.addColorStop(0, mix('#6b4519', '#0c0603', f.night, 0));
    edge.addColorStop(1, mix('#6b4519', '#0c0603', f.night, 0.5));
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, w, h);
  };
};
