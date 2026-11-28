const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));
const hex2 = (n: number): string => Math.round(n).toString(16).padStart(2, '0');

/** Hue 0..360, saturation 0..1, value 1 (brightness is a separate control). */
export function hsToHex(h: number, s: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 1);
  const f = (n: number): number => {
    const k = (n + hue / 60) % 6;
    return 255 * (1 - sat * Math.max(0, Math.min(k, 4 - k, 1)));
  };
  return `#${hex2(f(5))}${hex2(f(3))}${hex2(f(1))}`;
}

export function hexToHs(hex: string): { h: number; s: number } {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return { h: 0, s: 0 };
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h: Math.round(h), s: max === 0 ? 0 : d / max };
}
