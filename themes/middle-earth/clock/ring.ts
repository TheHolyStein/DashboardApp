/** Number of glyph-like marks round the ring. */
export const GLYPHS = 48;

/**
 * An abstract flowing tendril standing on the ring, pointing outwards from radius 35.5: an S-shaped stem that ends in a small
 * spiral. They look like ornament and say nothing: no letters, no language.
 */
export function glyphPath(i: number): string {
  const a = (i * 7 + 3) % 5;
  const b = (i * 5 + 1) % 3;
  const side = i % 2 === 0 ? 1 : -1;
  const len = 5 + a * 1.2;
  const sway = 1.6 + b * 0.8;
  const top = 35.5 + len;
  const n = (v: number): string => String(Math.round(v * 100) / 100);
  // The S-shaped stem, then the spiral: an arc that curls back on itself.
  let d = `M0 -35.5C${n(side * sway)} ${n(-35.5 - len * 0.35)} ${n(-side * sway)} ${n(-35.5 - len * 0.65)} ${n(side * 0.4)} ${n(-top)}`;
  d += `c${n(side * 1.8)} ${n(-1.4)} ${n(side * 3.4)} ${n(-0.2)} ${n(side * 2.6)} ${n(1.6)}c${n(-side * 0.6)} ${n(1)} ${n(-side * 2)} ${n(0.6)} ${n(-side * 1.6)} ${n(-0.6)}`;
  if (a === 1 || a === 4) d += `M${n(side * 0.2)} ${n(-35.5 - len * 0.5)}c${n(-side * 1.6)} ${n(-0.8)} ${n(-side * 2.6)} ${n(-0.2)} ${n(-side * 2.4)} ${n(1.2)}`;
  return d;
}

/** Positions of the minute-progress bead and hands in degrees. */
export const minuteDeg = (m: number, s: number, withSeconds: boolean): number => (m + (withSeconds ? s / 60 : 0)) * 6;
