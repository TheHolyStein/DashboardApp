import type { SceneSetup } from '@dash/ui/scene-kit';

/** Drifting bands of fog. Two sprites (pale for the day, slate for the night) are painted tiny and scaled up, which blurs them. */
export function fogBands({ w, h, rand, layer }: SceneSetup, count: number, top: number, bottom: number): (ctx: CanvasRenderingContext2D, t: number, night: number, density: number, from?: number, to?: number) => void {
  const [SW, SH] = [128, 32];
  const puffs = Array.from({ length: 46 }, () => ({ x: 14 + rand() * (SW - 28), y: 10 + rand() * (SH - 20), r: 5 + rand() * 9, a: 0.1 + rand() * 0.16 }));
  const sprite = (rgb: string) =>
    layer(SW, SH, (c) => {
      for (const p of puffs) {
        const r = Math.min(p.r, p.y, SH - p.y, p.x, SW - p.x);
        c.save();
        c.translate(p.x, p.y);
        c.scale(Math.min(2.4, p.x / r, (SW - p.x) / r), 1);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, `rgba(${rgb},${p.a.toFixed(3)})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        c.fillStyle = g;
        c.fillRect(-r, -r, 2 * r, 2 * r);
        c.restore();
      }
    }, 1);
  const pale = sprite('236,238,240');
  const slate = sprite('118,124,134');
  const bands = Array.from({ length: count }, (_, i) => ({
    y: h * (top + ((bottom - top) * (i + 0.5)) / count), x: rand(), v: (0.5 + rand()) * (rand() < 0.5 ? -1 : 1) * 6, tall: h * (0.22 + rand() * 0.16), a: 0.6 + rand() * 0.4,
  }));

  return (ctx, t, night, density, from = 0, to = count) => {
    for (const b of bands.slice(from, to)) {
      const bw = Math.max(w, h) * 1.5;
      const x = ((((b.x * bw + t * b.v) % bw) + bw) % bw) - bw;
      for (const [img, share] of [[pale, 1 - night], [slate, night]] as const) {
        const alpha = Math.min(1, density * b.a * share);
        if (!img || alpha < 0.01) continue;
        ctx.globalAlpha = alpha;
        for (const dx of [0, bw * 0.98]) ctx.drawImage(img, x + dx, b.y - b.tall / 2, bw, b.tall);
      }
    }
    ctx.globalAlpha = 1;
  };
}
