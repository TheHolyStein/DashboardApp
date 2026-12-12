import type { ModuleDb } from '@dash/contract';
import { guessCategory, normalizeName, normalizeUnit, unitFamily, type Unit } from '@dash/module-kit/food';

export interface ItemRow {
  id: string;
  name: string;
  key: string;
  qty: number | null;
  unit: Unit | null;
  category: string;
  best_before: string | null;
  created_by: string | null;
  created_at: string;
  updated_by: string | null;
  updated_at: string;
}

export interface ItemInput {
  name: string;
  qty?: number | null | undefined;
  unit?: string | null | undefined;
  bestBefore?: string | null | undefined;
}

export const MAX_NAME = 120;
const clean = (name: string): string => name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME).trim();
const round = (n: number): number => Math.round(n * 1000) / 1000;

export const unitOf = (unit: string | null | undefined): Unit | null => (unit ? normalizeUnit(unit) : null);

const TO_BASE: Partial<Record<Unit, [Unit, number]>> = { kg: ['g', 1000], l: ['ml', 1000] };
const FROM_BASE: Partial<Record<Unit, [Unit, number]>> = { g: ['kg', 1000], ml: ['l', 1000] };

/** `qty` of `from` expressed in `to`; null when the units are not the same family. */
export function convert(qty: number, from: Unit | null, to: Unit | null): number | null {
  if (from === to) return qty;
  if (unitFamily(from) !== unitFamily(to) || from === null || to === null) return null;
  const down = TO_BASE[from];
  const base = down ? qty * down[1] : qty;
  const baseUnit = down ? down[0] : from;
  if (baseUnit === to) return base;
  const up = FROM_BASE[baseUnit];
  return up && up[0] === to ? base / up[1] : null;
}

export const listItems = (db: ModuleDb): ItemRow[] => db.all<ItemRow>('SELECT * FROM m_pantry_items ORDER BY category, key, id');
export const getItem = (db: ModuleDb, id: string): ItemRow | undefined => db.get<ItemRow>('SELECT * FROM m_pantry_items WHERE id = ?', [id]);

const earlier = (a: string | null, b: string | null): string | null => (a && b ? (a < b ? a : b) : (a ?? b));

/**
 * Adds to the stock. The same normalized name with a compatible unit (same unit, or g/kg and ml/l) is merged:
 * quantities add up, the earlier best-before date wins, authorship moves to `by`. An entry without a quantity
 * ("salt") takes the quantity of a quantified add. Returns the id of the row that now holds the item.
 */
export function addItem(db: ModuleDb, id: string, input: ItemInput, by: string | null, now: Date): string {
  const name = clean(input.name);
  const key = normalizeName(name);
  const qty = input.qty ?? null;
  const unit = unitOf(input.unit);
  const same = db.all<ItemRow>('SELECT * FROM m_pantry_items WHERE key = ? ORDER BY created_at, id', [key]);
  const at = now.toISOString();

  const target =
    qty === null
      ? same[0]
      : (same.find((r) => r.qty !== null && convert(qty, unit, r.unit) !== null) ?? same.find((r) => r.qty === null));
  if (target) {
    let nextQty = target.qty;
    let nextUnit = target.unit;
    if (qty !== null) {
      if (target.qty === null) {
        nextQty = qty;
        nextUnit = unit;
      } else nextQty = round(target.qty + (convert(qty, unit, target.unit) ?? 0));
    }
    db.run('UPDATE m_pantry_items SET qty = ?, unit = ?, best_before = ?, updated_by = ?, updated_at = ? WHERE id = ?', [
      nextQty,
      nextUnit,
      earlier(target.best_before, input.bestBefore ?? null),
      by,
      at,
      target.id,
    ]);
    return target.id;
  }
  db.run(
    `INSERT INTO m_pantry_items (id, name, key, qty, unit, category, best_before, created_by, created_at, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, key, qty, unit, guessCategory(name), input.bestBefore ?? null, by, at, by, at],
  );
  return id;
}

export interface ItemPatch {
  name?: string | undefined;
  qty?: number | null | undefined;
  unit?: string | null | undefined;
  category?: string | undefined;
  bestBefore?: string | null | undefined;
}

export function patchItem(db: ModuleDb, id: string, patch: ItemPatch, by: string, now: Date): boolean {
  const item = getItem(db, id);
  if (!item) return false;
  const name = patch.name === undefined ? item.name : clean(patch.name) || item.name;
  db.run('UPDATE m_pantry_items SET name = ?, key = ?, qty = ?, unit = ?, category = ?, best_before = ?, updated_by = ?, updated_at = ? WHERE id = ?', [
    name,
    normalizeName(name),
    patch.qty === undefined ? item.qty : patch.qty,
    patch.unit === undefined ? item.unit : unitOf(patch.unit),
    patch.category ?? item.category,
    patch.bestBefore === undefined ? item.best_before : patch.bestBefore,
    by,
    now.toISOString(),
    id,
  ]);
  return true;
}

/** +/- buttons: never below zero; an item without a quantity starts from zero. */
export function adjustItem(db: ModuleDb, id: string, delta: number, by: string, now: Date): boolean {
  const item = getItem(db, id);
  if (!item) return false;
  db.run('UPDATE m_pantry_items SET qty = ?, updated_by = ?, updated_at = ? WHERE id = ?', [
    Math.max(0, round((item.qty ?? 0) + delta)),
    by,
    now.toISOString(),
    id,
  ]);
  return true;
}

export const deleteItem = (db: ModuleDb, id: string): boolean => db.run('DELETE FROM m_pantry_items WHERE id = ?', [id]).changes > 0;
