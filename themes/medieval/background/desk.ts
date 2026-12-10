import { clamp, glow, lerp, mix, type SceneCreate } from '@dash/ui/scene-kit';
import { drawFlame } from './flame.js';

const TURN_S = 1.1;

/** A writing desk below shelves of codices: open book, inkwell and quill. The candle burns at night; a page turns when the user changes the page. */
export const createDesk: SceneCreate = ({ w, h, rand, layer }) => {
  const u = clamp(Math.min(w, h) / 800, 0.5, 1.5);
  const top = h * 0.74;
  const room = layer(w, h, (c) => {
    c.fillStyle = '#6b4c2c';
    c.fillRect(0, 0, w, h);
    const shelf = 128 * u;
    for (let y = top - shelf * 0.45; y > -shelf; y -= shelf) {
      c.fillStyle = '#3a2513';
      c.fillRect(0, y - shelf + 12 * u, w, shelf);
      for (let x = rand() * 30 * u; x < w; ) {
        const r = rand();
        if (r < 0.1) {
          // Rolled scrolls.
          for (let i = 0; i < 3; i++) {
            c.fillStyle = '#d9c08a';
            c.beginPath();
            c.arc(x + (14 + i * 22) * u, y - 11 * u, 10 * u, 0, Math.PI * 2);
            c.fill();
            c.strokeStyle = '#7a5a30';
            c.lineWidth = 1.5 * u;
            c.beginPath();
            c.arc(x + (14 + i * 22) * u, y - 11 * u, 5 * u, 0, Math.PI * 1.6);
            c.stroke();
          }
          x += 74 * u;
          continue;
        }
        const [bw, bh] = [(15 + rand() * 24) * u, shelf * (0.55 + rand() * 0.27)];
        c.fillStyle = ['#6b2420', '#2f4f3a', '#7a5524', '#2c3e58', '#553049', '#8a6a3c'][Math.floor(rand() * 6)] ?? '#6b2420';
        c.fillRect(x, y - bh, bw, bh);
        c.fillStyle = 'rgba(255,230,170,0.12)';
        c.fillRect(x + 1, y - bh, 2.5 * u, bh);
        c.fillStyle = 'rgba(217,176,80,0.75)';
        c.fillRect(x, y - bh * 0.84, bw, 2 * u);
        c.fillRect(x, y - bh * 0.18, bw, 2 * u);
        c.fillStyle = 'rgba(0,0,0,0.28)';
        c.fillRect(x + bw - 2 * u, y - bh, 2 * u, bh);
        x += bw + (rand() < 0.12 ? 26 * u : 1);
      }
      c.fillStyle = '#8a6238';
      c.fillRect(0, y, w, 11 * u);
      c.fillStyle = 'rgba(0,0,0,0.3)';
      c.fillRect(0, y + 8 * u, w, 4 * u);
    }
    // The desk top with its grain.
    c.fillStyle = '#9a6d3c';
    c.fillRect(0, top, w, h - top);
    for (let i = 0; i < 70; i++) {
      const y = top + Math.pow(rand(), 1.4) * (h - top);
      c.strokeStyle = `rgba(60,34,12,${(0.08 + rand() * 0.14).toFixed(3)})`;
      c.lineWidth = 1 + rand() * 1.5;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(w * 0.3, y + (rand() - 0.5) * 12, w * 0.6, y + (rand() - 0.5) * 12, w, y + (rand() - 0.5) * 6);
      c.stroke();
    }
    c.fillStyle = '#c08f55';
    c.fillRect(0, top, w, 3 * u);
  });
  const portrait = w < h;
  const book = { x: w * (portrait ? 0.46 : 0.5), y: top + (h - top) * 0.72, half: Math.min(w * 0.3, 270 * u), tall: 74 * u };
  const ink = { x: w * (portrait ? 0.87 : 0.76), y: top + (h - top) * 0.5 };
  const candle = { x: w * (portrait ? 0.1 : 0.22), y: top + (h - top) * 0.45, tall: 92 * u };
  const script = Array.from({ length: 2 }, () => Array.from({ length: 6 }, () => 0.6 + rand() * 0.3));

  /** A page from the spine, `lift` 1 = flat to the right, 0 = upright, -1 = flat to the left. */
  const leaf = (ctx: CanvasRenderingContext2D, lift: number, colour: string): void => {
    const rise = book.tall * (0.25 + 1.7 * (1 - Math.abs(lift)));
    const far = book.x + book.half * lift;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(book.x, book.y);
    ctx.quadraticCurveTo(book.x + book.half * lift * 0.45, book.y - rise * 0.75, far, book.y - rise * 0.35);
    ctx.lineTo(far - book.half * lift * 0.08, book.y - rise * 0.35 - book.tall);
    ctx.quadraticCurveTo(book.x + book.half * lift * 0.4, book.y - rise * 0.75 - book.tall, book.x, book.y - book.tall);
    ctx.fill();
  };

  return (ctx, f) => {
    ctx.fillStyle = '#6b4c2c';
    ctx.fillRect(0, 0, w, h);
    if (room) ctx.drawImage(room, 0, 0, w, h);

    const paper = mix('#f3e5bd', '#e6cf98', f.night);
    const shade = mix('#cdb47c', '#a98a52', f.night);
    ctx.fillStyle = 'rgba(20,10,4,0.35)';
    ctx.beginPath();
    ctx.ellipse(book.x, book.y + 6 * u, book.half * 1.08, 17 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a1c18';
    ctx.fillRect(book.x - book.half * 1.04, book.y - 6 * u, book.half * 2.08, 11 * u);
    for (let i = 3; i >= 0; i--) {
      ctx.save();
      ctx.translate(0, i * 2.4 * u);
      for (const side of [1, -1]) leaf(ctx, side, i % 2 ? shade : paper);
      ctx.restore();
    }
    // Lines of script and an initial.
    ctx.strokeStyle = 'rgba(70,42,20,0.65)';
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    script.forEach((lines, p) => {
      const dir = p === 0 ? -1 : 1;
      lines.forEach((len, i) => {
        const y = book.y - book.tall * (0.98 - i * 0.13) - 9 * u;
        const [a, b] = [book.x + dir * book.half * 0.2, book.x + dir * book.half * (0.2 + len * 0.72)];
        ctx.moveTo(a, y - 5 * u);
        ctx.quadraticCurveTo((a + b) / 2, y - 9 * u, b, y + 3 * u);
      });
    });
    ctx.stroke();
    ctx.fillStyle = '#9c2a24';
    ctx.fillRect(book.x + book.half * 0.12, book.y - book.tall * 1.1 - 10 * u, 18 * u, 20 * u);
    if (f.animate && f.sincePage < TURN_S) {
      const p = f.sincePage / TURN_S;
      for (const lag of [0, 0.16]) {
        const q = clamp((p - lag) / (1 - 0.16));
        leaf(ctx, Math.cos(q * q * (3 - 2 * q) * Math.PI), lag === 0 ? shade : paper);
      }
    }

    // Inkwell and quill.
    const s = 30 * u;
    ctx.strokeStyle = mix('#f6efdd', '#d9c9a4', f.night);
    ctx.lineWidth = 2.4 * u;
    ctx.beginPath();
    ctx.moveTo(ink.x, ink.y - s * 0.8);
    ctx.quadraticCurveTo(ink.x + s * 0.9, ink.y - s * 2.6, ink.x + s * 2.2, ink.y - s * 4.4);
    ctx.stroke();
    ctx.fillStyle = mix('#f6efdd', '#d9c9a4', f.night);
    ctx.beginPath();
    ctx.moveTo(ink.x + s * 0.65, ink.y - s * 2.1);
    ctx.quadraticCurveTo(ink.x + s * 0.5, ink.y - s * 3.8, ink.x + s * 2.3, ink.y - s * 4.6);
    ctx.quadraticCurveTo(ink.x + s * 2.3, ink.y - s * 2.9, ink.x + s * 0.65, ink.y - s * 2.1);
    ctx.fill();
    ctx.fillStyle = '#23303a';
    ctx.beginPath();
    ctx.moveTo(ink.x - s * 0.4, ink.y - s);
    ctx.lineTo(ink.x + s * 0.4, ink.y - s);
    ctx.quadraticCurveTo(ink.x + s * 1.1, ink.y - s * 0.4, ink.x + s * 0.85, ink.y + s * 0.3);
    ctx.lineTo(ink.x - s * 0.85, ink.y + s * 0.3);
    ctx.quadraticCurveTo(ink.x - s * 1.1, ink.y - s * 0.4, ink.x - s * 0.4, ink.y - s);
    ctx.fill();
    ctx.fillStyle = '#4b6170';
    ctx.fillRect(ink.x - s * 0.5, ink.y - s * 1.12, s, s * 0.2);

    // Candle.
    ctx.fillStyle = '#7a6238';
    ctx.beginPath();
    ctx.ellipse(candle.x, candle.y, 34 * u, 9 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#efe0b4';
    ctx.fillRect(candle.x - 12 * u, candle.y - candle.tall, 24 * u, candle.tall);
    ctx.fillStyle = 'rgba(120,84,36,0.3)';
    ctx.fillRect(candle.x + 5 * u, candle.y - candle.tall, 7 * u, candle.tall);

    // Light: daylight from the left, or night with only the candle.
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, mix('#fff0c8', '#120904', f.night, Number(lerp(0.42, 0.62, f.night).toFixed(3))));
    g.addColorStop(1, mix('#8a6638', '#0c0603', f.night, Number(lerp(0.12, 0.78, f.night).toFixed(3))));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (f.night > 0.05) {
      ctx.globalAlpha = f.night;
      glow(ctx, candle.x, candle.y - candle.tall, Math.max(w, h) * 0.6, '#e08a2c', 0.32);
      drawFlame(ctx, candle.x, candle.y - candle.tall - 2 * u, 34 * u, f.animate ? f.t : null, 1, 0.9);
      ctx.globalAlpha = 1;
    }
  };
};
