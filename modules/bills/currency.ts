let known: Set<string> | undefined;

/** Whether `code` is a currency this runtime knows (upper-case ISO 4217). */
export function isCurrency(code: string): boolean {
  known ??= new Set(Intl.supportedValuesOf('currency'));
  return known.has(code);
}

/** Minor-unit digits of a currency: 2 for EUR, 0 for JPY, 3 for KWD. Unknown codes count as 2. */
export function currencyDigits(code: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
