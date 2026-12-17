import type { Cadence, CurrencyTotals } from '../manifest.js';

/** Twelfths of a month's cost per cadence unit: weekly = 52/12, monthly = 1, quarterly = 1/3, yearly = 1/12. */
const TWELFTHS: Record<Cadence, number> = { weekly: 52, monthly: 12, quarterly: 4, yearly: 1 };

export interface MoneyBill {
  amountCents: number;
  currency: string;
  cadence: Cadence;
  category: string;
}

/** One bill's monthly cost, integer cents, rounded half up. */
export const monthlyCents = (amountCents: number, cadence: Cadence): number => Math.round((amountCents * TWELFTHS[cadence]) / 12);

/**
 * Monthly-normalized totals per currency and category. Each category is summed exactly in twelfths, then rounded once;
 * the currency total is the sum of its rounded categories, so the parts always add up to the whole.
 */
export function totalsOf(bills: MoneyBill[]): CurrencyTotals[] {
  const byCurrency = new Map<string, Map<string, number>>();
  for (const b of bills) {
    const cats = byCurrency.get(b.currency) ?? new Map<string, number>();
    cats.set(b.category, (cats.get(b.category) ?? 0) + b.amountCents * TWELFTHS[b.cadence]);
    byCurrency.set(b.currency, cats);
  }
  const out: CurrencyTotals[] = [];
  for (const [currency, cats] of byCurrency) {
    const categories = [...cats].map(([category, twelfths]) => ({ category, cents: Math.round(twelfths / 12) }));
    categories.sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category));
    out.push({ currency, monthlyCents: categories.reduce((s, c) => s + c.cents, 0), categories });
  }
  return out.sort((a, b) => b.monthlyCents - a.monthlyCents || a.currency.localeCompare(b.currency));
}
