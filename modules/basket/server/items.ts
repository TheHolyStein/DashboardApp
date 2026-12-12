import type { ModuleDb } from '@dash/contract';
import { guessCategory, normalizeUnit, type Unit } from '@dash/module-kit/food';

export interface ItemRow {
  id: string;
  name: string;
  qty: number | null;
  unit: Unit | null;
  category: string;
  note: string | null;
  source_key: string | null;
  created_by: string | null;
  created_at: string;
  done: number;
  done_at: string | null;
  done_by: string | null;
  deleted: number;
}

export interface NewItemInput {
  id: string;
  name: string;
  qty: number | null;
  unit: string | null;
  note: string | null;
  sourceKey: string | null;
  createdBy: string | null;
}

export const MAX_NAME = 120;
const clean = (name: string): string => name.trim().slice(0, MAX_NAME).trim();

/** Free text unit to the known table (EN + DE aliases); unknown text becomes no unit. */
export const unitOf = (unit: string | null | undefined): Unit | null => (unit ? normalizeUnit(unit) : null);

export function liveItems(db: ModuleDb): ItemRow[] {
  return db.all<ItemRow>('SELECT * FROM m_basket_items WHERE deleted = 0 ORDER BY created_at, id');
}

export function getItem(db: ModuleDb, id: string): ItemRow | undefined {
  return db.get<ItemRow>('SELECT * FROM m_basket_items WHERE id = ? AND deleted = 0', [id]);
}

export function insertItem(db: ModuleDb, input: NewItemInput, now: Date): void {
  const name = clean(input.name);
  db.run(
    `INSERT INTO m_basket_items (id, name, qty, unit, category, note, source_key, created_by, created_at, done, deleted)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
    [input.id, name, input.qty, unitOf(input.unit), guessCategory(name), input.note, input.sourceKey, input.createdBy, now.toISOString()],
  );
}

export interface ItemPatch {
  done?: boolean | undefined;
  name?: string | undefined;
  qty?: number | null | undefined;
  unit?: string | null | undefined;
  category?: string | undefined;
}

/** Applies a patch; returns false when the item does not exist (or is deleted). */
export function patchItem(db: ModuleDb, id: string, patch: ItemPatch, userId: string, now: Date): boolean {
  const item = getItem(db, id);
  if (!item) return false;
  const name = patch.name === undefined ? item.name : clean(patch.name) || item.name;
  const qty = patch.qty === undefined ? item.qty : patch.qty;
  const unit = patch.unit === undefined ? item.unit : unitOf(patch.unit);
  const category = patch.category === undefined ? item.category : patch.category;
  db.run('UPDATE m_basket_items SET name = ?, qty = ?, unit = ?, category = ? WHERE id = ?', [name, qty, unit, category, id]);
  if (patch.done !== undefined) setItemDone(db, id, patch.done, userId, now);
  return true;
}

export function setItemDone(db: ModuleDb, id: string, done: boolean, userId: string, now: Date): void {
  db.run('UPDATE m_basket_items SET done = ?, done_at = ?, done_by = ? WHERE id = ? AND deleted = 0', [
    done ? 1 : 0,
    done ? now.toISOString() : null,
    done ? userId : null,
    id,
  ]);
}

export function deleteItem(db: ModuleDb, id: string): void {
  db.run('UPDATE m_basket_items SET deleted = 1 WHERE id = ?', [id]);
}

/**
 * Upserts by `source_key`. An open item follows the request; a done or deleted one is left alone (a deleted row stays
 * as a tombstone, so a request never brings back something the household removed). Returns whether anything changed.
 */
export function applyAddRequest(db: ModuleDb, input: NewItemInput, now: Date): boolean {
  const key = input.sourceKey;
  if (!key || clean(input.name) === '') return false;
  const existing = db.get<ItemRow>('SELECT * FROM m_basket_items WHERE source_key = ?', [key]);
  if (!existing) {
    insertItem(db, input, now);
    return true;
  }
  if (existing.deleted || existing.done) return false;
  const name = clean(input.name);
  const unit = unitOf(input.unit);
  if (existing.name === name && existing.qty === input.qty && existing.unit === unit && existing.note === input.note) return false;
  db.run('UPDATE m_basket_items SET name = ?, qty = ?, unit = ?, note = ? WHERE id = ?', [name, input.qty, unit, input.note, existing.id]);
  return true;
}

export function applyRemoveRequest(db: ModuleDb, sourceKey: string): boolean {
  return db.run('UPDATE m_basket_items SET deleted = 1 WHERE source_key = ? AND deleted = 0', [sourceKey]).changes > 0;
}

// ---- needs state (ticks) and groups switched off ----

export interface StateRow {
  key: string;
  done: number;
  done_by: string | null;
  done_at: string | null;
}

export const stateRows = (db: ModuleDb): StateRow[] => db.all<StateRow>('SELECT key, done, done_by, done_at FROM m_basket_state');
export const offGroups = (db: ModuleDb): string[] => db.all<{ group_id: string }>('SELECT group_id FROM m_basket_off').map((r) => r.group_id);

/** Ticking is an upsert on the key, so two households members ticking at once leave one row. Unticking removes the row. */
export function setNeedDone(db: ModuleDb, keys: string[], done: boolean, userId: string, now: Date): void {
  db.transaction(() => {
    for (const key of keys) {
      if (done) {
        db.run(
          `INSERT INTO m_basket_state (key, done, done_by, done_at) VALUES (?, 1, ?, ?)
           ON CONFLICT(key) DO UPDATE SET done = 1, done_by = excluded.done_by, done_at = excluded.done_at`,
          [key, userId, now.toISOString()],
        );
      } else db.run('DELETE FROM m_basket_state WHERE key = ?', [key]);
    }
  });
}

export const anywayKeys = (db: ModuleDb): string[] => db.all<{ key: string }>('SELECT key FROM m_basket_anyway').map((r) => r.key);

export function setAnyway(db: ModuleDb, key: string, on: boolean): void {
  if (on) db.run('INSERT OR IGNORE INTO m_basket_anyway (key) VALUES (?)', [key]);
  else db.run('DELETE FROM m_basket_anyway WHERE key = ?', [key]);
}

export function setGroupOn(db: ModuleDb, groupId: string, on: boolean): void {
  if (on) db.run('DELETE FROM m_basket_off WHERE group_id = ?', [groupId]);
  else db.run('INSERT OR IGNORE INTO m_basket_off (group_id) VALUES (?)', [groupId]);
}

/** Drops ticks, switch-offs and buy-anyway marks whose key/group is no longer among the current needs. */
export function pruneStale(db: ModuleDb, keys: Set<string>, groups: Set<string>, rowKeys: Set<string> = keys): void {
  db.transaction(() => {
    for (const r of stateRows(db)) if (!keys.has(r.key)) db.run('DELETE FROM m_basket_state WHERE key = ?', [r.key]);
    for (const g of offGroups(db)) if (!groups.has(g)) db.run('DELETE FROM m_basket_off WHERE group_id = ?', [g]);
    // "Buy anyway" is keyed by merged row key, not by need key.
    for (const k of anywayKeys(db)) if (!rowKeys.has(k)) db.run('DELETE FROM m_basket_anyway WHERE key = ?', [k]);
  });
}

// ---- trip ----

export interface TripRow {
  preset: string;
  from_date: string | null;
  to_date: string | null;
  started_at: string;
}

export function getTrip(db: ModuleDb, now: Date): TripRow {
  const row = db.get<TripRow>('SELECT preset, from_date, to_date, started_at FROM m_basket_trip WHERE id = 1');
  if (row) return row;
  const fresh: TripRow = { preset: 'thisWeek', from_date: null, to_date: null, started_at: now.toISOString() };
  db.run('INSERT OR IGNORE INTO m_basket_trip (id, preset, from_date, to_date, started_at) VALUES (1, ?, NULL, NULL, ?)', [fresh.preset, fresh.started_at]);
  return fresh;
}

/** A range change starts a new household trip: ticks and switch-offs go. Manual items stay. */
export function setTrip(db: ModuleDb, trip: { preset: string; from: string | null; to: string | null }, now: Date): void {
  db.transaction(() => {
    db.run(
      `INSERT INTO m_basket_trip (id, preset, from_date, to_date, started_at) VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET preset = excluded.preset, from_date = excluded.from_date, to_date = excluded.to_date, started_at = excluded.started_at`,
      [trip.preset, trip.from, trip.to, now.toISOString()],
    );
    db.run('DELETE FROM m_basket_state');
    db.run('DELETE FROM m_basket_off');
    db.run('DELETE FROM m_basket_anyway');
  });
}

/** "New trip": clears ticks, switch-offs and done manual items; open manual items stay. */
export function newTrip(db: ModuleDb, now: Date): void {
  db.transaction(() => {
    getTrip(db, now);
    db.run('UPDATE m_basket_trip SET started_at = ? WHERE id = 1', [now.toISOString()]);
    db.run('DELETE FROM m_basket_state');
    db.run('DELETE FROM m_basket_off');
    db.run('DELETE FROM m_basket_anyway');
    db.run('UPDATE m_basket_items SET deleted = 1 WHERE done = 1 AND deleted = 0');
  });
}
