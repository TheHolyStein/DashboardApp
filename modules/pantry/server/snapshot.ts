import type { ItemRow } from './items.js';

/** Module-wide push: a change marker plus counts. Household data, nothing per user. */
export interface PantrySnapshot {
  rev: number;
  count: number;
  /** Items past their best-before date (UTC day). */
  expired: number;
}

export interface PantryItem {
  id: string;
  name: string;
  qty: number | null;
  unit: string | null;
  category: string;
  bestBefore: string | null;
  expired: boolean;
  updatedBy: string | null;
  updatedAt: string;
}

export interface PantryView {
  items: PantryItem[];
  today: string;
}

/** The civil date of `now` in the zone, `YYYY-MM-DD`. */
export function todayIn(now: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function safeZone(tz: string | undefined | null): string {
  if (!tz) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return tz;
  } catch {
    return 'UTC';
  }
}

export const isExpired = (r: Pick<ItemRow, 'best_before'>, today: string): boolean => r.best_before !== null && r.best_before < today;

export function buildView(rows: ItemRow[], today: string): PantryView {
  return {
    today,
    items: rows.map((r) => ({
      id: r.id,
      name: r.name,
      qty: r.qty,
      unit: r.unit,
      category: r.category,
      bestBefore: r.best_before,
      expired: isExpired(r, today),
      updatedBy: r.updated_by,
      updatedAt: r.updated_at,
    })),
  };
}
