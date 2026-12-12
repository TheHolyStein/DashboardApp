import { normalizeName, normalizeUnit, unitFamily, type Unit } from '@dash/module-kit/food';
import type { Stock } from './needs.js';

export interface Have {
  qty: number | null;
  unit: Unit | null;
}

export interface Subtracted {
  qty: number | null;
  qtyMax: number | null;
  /** What the pantry holds of it (in the row's unit), null when nothing usable. `qty: null` = the pantry has it, amount unknown. */
  have: Have | null;
  /** The pantry covers the whole need. */
  covered: boolean;
}

const round = (n: number): number => Math.round(n * 100) / 100;
const TO_BASE: Partial<Record<Unit, [Unit, number]>> = { kg: ['g', 1000], l: ['ml', 1000] };

/** `qty` of `from` in `to`; null when they are not the same family (g/kg, ml/l, or the very same unit). */
function convert(qty: number, from: Unit | null, to: Unit | null): number | null {
  if (from === to) return qty;
  if (from === null || to === null || unitFamily(from) !== unitFamily(to)) return null;
  const f = TO_BASE[from];
  const t = TO_BASE[to];
  const base = f ? qty * f[1] : qty;
  return t ? base / t[1] : base;
}

/**
 * Takes the pantry's stock of this ingredient off the need. An unknown pantry quantity ("salt") covers any need; an
 * unquantified need is covered by any stock; a stock in an incompatible unit changes nothing.
 */
export function subtractStock(row: { name: string; qty: number | null; qtyMax: number | null; unit: Unit | null }, stock: Stock[]): Subtracted {
  const none: Subtracted = { qty: row.qty, qtyMax: row.qtyMax, have: null, covered: false };
  const key = normalizeName(row.name);
  const hits = stock.filter((s) => normalizeName(s.name) === key);
  if (hits.length === 0) return none;
  if (hits.some((s) => s.qty === null)) return { ...none, have: { qty: null, unit: null }, covered: true };

  const usable = hits.filter((s) => (s.qty ?? 0) > 0);
  if (row.qty === null) return usable.length > 0 ? { ...none, have: { qty: null, unit: null }, covered: true } : none;

  let have = 0;
  let any = false;
  for (const s of usable) {
    const q = convert(s.qty!, s.unit ? normalizeUnit(s.unit) : null, row.unit);
    if (q === null) continue;
    any = true;
    have += q;
  }
  if (!any || have <= 0) return none;
  const need = row.qtyMax ?? row.qty;
  if (have >= need) return { ...none, have: { qty: round(have), unit: row.unit }, covered: true };
  const qty = round(row.qty - have);
  const hi = row.qtyMax === null ? null : round(row.qtyMax - have);
  return { qty: Math.max(qty, 0), qtyMax: hi === null || hi <= qty ? null : hi, have: { qty: round(have), unit: row.unit }, covered: false };
}
