import { glow } from '@dash/ui/scene-kit';

/** A flame standing on x,y. With `t` null it is drawn still; otherwise it leans and stretches with the seconds. */
export function drawFlame(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, t: number | null, phase: number, light: number): void {
  const wave = (f: number): number => (t === null ? 0 : Math.sin(t * f + phase) * 0.6 + Math.sin(t * f * 2.3 + phase * 3) * 0.4);
  const lean = wave(5.1) * size * 0.14;
  const tall = size * (1 + wave(7.7) * 0.1);
  glow(ctx, x, y - size * 0.5, size * (9 + wave(3.3) * 0.5), '#f0962e', 0.42 * light);
  for (const [k, colour] of [[1, '#d9601c'], [0.72, '#f0a63a'], [0.4, '#ffe9a8']] as const) {
    const [h, r] = [tall * k, size * 0.3 * k];
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(x + lean * k, y - h);
    ctx.bezierCurveTo(x + r * 0.6 + lean * 0.5, y - h * 0.6, x + r * 1.5, y - h * 0.25, x, y);
    ctx.bezierCurveTo(x - r * 1.5, y - h * 0.25, x - r * 0.6 + lean * 0.5, y - h * 0.6, x + lean * k, y - h);
    ctx.fill();
  }
}
