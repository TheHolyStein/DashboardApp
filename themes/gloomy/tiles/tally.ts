/** Strokes per bundle for 1 to 30 days, five to a bundle; null when a numeral is clearer. */
export function tallyGroups(days: number): number[] | null {
  if (days < 1 || days > 30) return null;
  return Array.from({ length: Math.ceil(days / 5) }, (_, i) => Math.min(5, days - i * 5));
}
