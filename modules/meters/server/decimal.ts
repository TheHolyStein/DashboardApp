/** Exact decimal helpers: values are integers in a fixed scale, never floats. */

const pattern = (maxDecimals: number): RegExp => new RegExp(`^(\\d{1,9})(?:[.,](\\d{1,${maxDecimals}}))?$`);

/** Parses "12.345" or "12,345" into an integer scaled by 10^decimals; null when malformed or too precise. */
export function parseScaled(text: string, decimals: number): number | null {
  const m = pattern(decimals).exec(text.trim());
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? '').padEnd(decimals, '0') || '0');
  return whole * 10 ** decimals + frac;
}

/** Formats a scaled integer as a decimal string, dropping trailing zeros down to `minDecimals`. */
export function formatScaled(n: number, decimals: number, minDecimals = 0): string {
  const neg = n < 0;
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 10 ** decimals);
  let frac = String(abs % 10 ** decimals).padStart(decimals, '0');
  while (frac.length > minDecimals && frac.endsWith('0')) frac = frac.slice(0, -1);
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`;
}

/** round(n / d) for n >= 0, d > 0 (half up), exact for any size. */
export function roundDiv(n: bigint, d: bigint): bigint {
  return (2n * n + d) / (2n * d);
}

/** a * b / c rounded half up, exact (BigInt intermediate). All arguments non-negative integers, c > 0. */
export function mulDiv(a: number, b: number, c: number): number {
  return Number(roundDiv(BigInt(a) * BigInt(b), BigInt(c)));
}

/** Cost in cents of `milli` thousandths of a unit at `priceE4` (1/10000 currency unit per unit). */
export function costCents(milli: number, priceE4: number): number {
  return mulDiv(milli, priceE4, 100_000);
}
