import { normalizeName } from './category.js';
import { unitFamily, type Unit } from './units.js';

export interface NeedRow {
  name: string;
  qty: number | null;
  qtyMax: number | null;
  unit: Unit | null;
}

export interface MergedNeed<T extends NeedRow> {
  key: string;
  name: string;
  qty: number | null;
  qtyMax: number | null;
  unit: Unit | null;
  parts: T[];
}

const BASE: Partial<Record<Unit, { base: Unit; factor: number }>> = { kg: { base: 'g', factor: 1000 }, l: { base: 'ml', factor: 1000 } };
const BIG: Partial<Record<Unit, Unit>> = { g: 'kg', ml: 'l' };

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

function toBase(qty: number, unit: Unit | null): { qty: number; unit: Unit | null } {
  const b = unit ? BASE[unit] : undefined;
  return b ? { qty: qty * b.factor, unit: b.base } : { qty, unit };
}

/**
 * Sums rows of the same ingredient and unit family (g/kg, ml/l). Rows without a quantity merge only with
 * each other (key family `any`), never into a number.
 */
export function mergeNeeds<T extends NeedRow>(rows: T[]): Array<MergedNeed<T>> {
  const groups = new Map<string, { name: string; unit: Unit | null; qty: number | null; qtyMax: number | null; parts: T[] }>();
  for (const row of rows) {
    const name = normalizeName(row.name);
    const family = row.qty === null ? 'any' : unitFamily(row.unit);
    const key = `${name}|${family}`;
    let g = groups.get(key);
    if (!g) {
      g = { name: row.name.trim(), unit: null, qty: null, qtyMax: null, parts: [] };
      groups.set(key, g);
    }
    g.parts.push(row);
    if (row.qty === null) continue;
    const lo = toBase(row.qty, row.unit);
    const hi = toBase(row.qtyMax ?? row.qty, row.unit);
    g.unit = lo.unit;
    g.qty = (g.qty ?? 0) + lo.qty;
    g.qtyMax = (g.qtyMax ?? 0) + hi.qty;
  }
  return [...groups.entries()].map(([key, g]) => {
    let { qty, qtyMax, unit } = g;
    if (qty !== null && qtyMax !== null) {
      const big = unit ? BIG[unit] : undefined;
      if (unit && big && (qtyMax >= 1000)) {
        qty /= 1000;
        qtyMax /= 1000;
        unit = big;
      }
      qty = round(qty);
      const hi = round(qtyMax);
      qtyMax = hi === qty ? null : hi;
    }
    return { key, name: g.name, qty, qtyMax, unit, parts: g.parts };
  });
}
