import { lerp, mix } from '@dash/ui/scene-kit';

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  phase: number;
  /** Shown only at night. */
  nightOnly: boolean;
}
/** A field of stars over `w` x `h`, drawn at an offset that wraps around. */
export function starLayer(rand: () => number, w: number, h: number, count: number, size: number): (ctx: CanvasRenderingContext2D, dx: number, t: number, night: number) => void {
  const stars: Star[] = Array.from({ length: count }, () => ({
    x: rand() * w, y: rand() * h, size: size * (0.8 + rand()), alpha: 0.35 + rand() * 0.65, phase: rand() * 6.28, nightOnly: rand() > 0.4,
  }));
  return (ctx, dx, t, night) => {
    const colour = mix('#3f74b0', '#dcecff', night);
    ctx.fillStyle = colour;
    for (const s of stars) {
      const shown = s.nightOnly ? night : 1;
      if (shown < 0.02) continue;
      const twinkle = 0.8 + 0.2 * Math.sin(t * 1.3 + s.phase);
      ctx.globalAlpha = s.alpha * shown * twinkle * lerp(0.7, 1, night);
      const x = (((s.x + dx) % w) + w) % w;
      ctx.fillRect(x, s.y, s.size, s.size);
    }
    ctx.globalAlpha = 1;
  };
}
