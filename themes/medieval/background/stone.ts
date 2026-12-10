import type { SceneSetup } from '@dash/ui/scene-kit';

/** A wall of hewn blocks, painted once in a neutral tone; the scene lays its light over it. */
export function stoneWall({ w, h, rand, layer }: SceneSetup, rowHeight: number): HTMLCanvasElement | null {
  return layer(w, h, (c) => {
    c.fillStyle = '#5d4f3e';
    c.fillRect(0, 0, w, h);
    for (let y = 0, row = 0; y < h; y += rowHeight, row++) {
      for (let x = -rand() * rowHeight * 2; x < w; ) {
        const bw = rowHeight * (1.3 + rand() * 1.4);
        const tone = 118 + Math.round(rand() * 34);
        c.fillStyle = `rgb(${tone},${Math.round(tone * 0.89)},${Math.round(tone * 0.74)})`;
        c.beginPath();
        c.roundRect(x + 1.5, y + 1.5, bw - 3, rowHeight - 3, 4);
        c.fill();
        c.fillStyle = 'rgba(255,240,210,0.13)';
        c.fillRect(x + 4, y + 2, bw - 8, 2);
        c.fillStyle = 'rgba(20,12,4,0.2)';
        c.fillRect(x + 4, y + rowHeight - 5, bw - 8, 3);
        for (let i = 0; i < 5; i++) {
          c.fillStyle = `rgba(30,20,10,${(0.05 + rand() * 0.1).toFixed(3)})`;
          c.fillRect(x + 6 + rand() * (bw - 14), y + 6 + rand() * (rowHeight - 14), 2 + rand() * 7, 1 + rand() * 2);
        }
        x += bw;
      }
    }
  });
}
