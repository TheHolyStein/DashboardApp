/** Distance of a blip from the centre (share of the radius): logarithmic, so 10 ms and 50 ms are apart and 2 s still fits. */
export function blipRadius(latencyMs: number): number {
  return Math.min(0.95, 0.15 + 0.24 * Math.log10(1 + Math.max(0, latencyMs) / 4));
}
