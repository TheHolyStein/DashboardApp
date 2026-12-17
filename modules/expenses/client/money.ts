/** Parses "12", "12.5", "12,50" into integer cents; null for anything else (no thousands separators, max 2 decimals). */
export function parseCents(text: string): number | null {
  const m = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0') || '0');
  return cents > 0 && cents <= 1_000_000_000 ? cents : null;
}

/** Plain decimal text of cents for an input field ("12.50"). */
export const centsText = (cents: number): string => `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

/** Currency text with exactly two decimals; an unknown code falls back to a plain number plus the code. */
export function formatMoney(cents: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(cents / 100);
  } catch {
    return `${centsText(cents)} ${currency}`;
  }
}
