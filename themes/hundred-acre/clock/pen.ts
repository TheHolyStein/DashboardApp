import { rng } from '@dash/ui/scene-kit';
import { spline } from '../background/ink.js';

type Pt = readonly [number, number];

/** A hand-drawn path through points: each stretch bends a little off true, the same way every time for one `seed`. */
export function wobble(pts: readonly Pt[], seed: string, amp = 0.7, closed = false, smooth = true): string {
  const rand = rng(seed);
  const through = smooth && pts.length > 2 ? spline(pts, closed, 6) : pts;
  const p = through.map((q): Pt => [q[0] + (rand() - 0.5) * 2 * amp, q[1] + (rand() - 0.5) * 2 * amp]);
  const first = p[0];
  if (!first) return '';
  let d = `M${first[0].toFixed(2)} ${first[1].toFixed(2)}`;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1];
    const b = p[i];
    if (!a || !b) continue;
    d += `Q${((a[0] + b[0]) / 2 + (rand() - 0.5) * amp).toFixed(2)} ${((a[1] + b[1]) / 2 + (rand() - 0.5) * amp).toFixed(2)} ${b[0].toFixed(2)} ${b[1].toFixed(2)}`;
  }
  return closed ? `${d}Z` : d;
}

/** A not-quite-round ring. */
export function ring(cx: number, cy: number, r: number, seed: string, amp = 0.5, n = 28): string {
  const rand = rng(seed);
  const start = rand() * 6.28;
  const pts = Array.from({ length: n }, (_, i): Pt => {
    const a = start + (i / n) * 6.2832;
    const k = 1 + (rand() - 0.5) * amp * 0.05;
    return [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k];
  });
  return wobble(pts, `${seed}/w`, amp * 0.3, true);
}
