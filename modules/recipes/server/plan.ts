import { z } from 'zod';
import { DashError, type ModuleDb } from '@dash/contract';
import { newId } from '@dash/module-kit';
import { imageUrl } from './recipes.js';

export const SLOTS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Slot = (typeof SLOTS)[number];
export const SLOT_HOUR: Record<Slot, number> = { breakfast: 8, lunch: 12, snack: 15, dinner: 18 };
const SLOT_ORDER = "CASE p.slot WHEN 'breakfast' THEN 0 WHEN 'lunch' THEN 1 WHEN 'snack' THEN 2 ELSE 3 END";

// ---- local dates and time zones (the server runs in UTC; a plan date is a calendar day in the household's zone) ----

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Whether `s` is a real `YYYY-MM-DD` calendar day. */
export function isLocalDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  return check.getUTCMonth() === mo - 1 && check.getUTCDate() === d;
}
const LocalDate = z.string().refine(isLocalDate, 'must be a YYYY-MM-DD date');

function formatter(timeZone: string): Intl.DateTimeFormat {
  const make = (tz: string): Intl.DateTimeFormat =>
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
  try {
    return make(timeZone);
  } catch {
    return make('UTC');
  }
}

function wallClock(fmt: Intl.DateTimeFormat, ms: number): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const o = { y: 0, m: 0, d: 0, h: 0, mi: 0, s: 0 };
  for (const p of fmt.formatToParts(new Date(ms))) {
    const v = Number(p.value);
    if (p.type === 'year') o.y = v;
    else if (p.type === 'month') o.m = v;
    else if (p.type === 'day') o.d = v;
    else if (p.type === 'hour') o.h = v;
    else if (p.type === 'minute') o.mi = v;
    else if (p.type === 'second') o.s = v;
  }
  return o;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

/** The calendar day (`YYYY-MM-DD`) that instant `ms` falls on in `timeZone`. */
export function localDateOf(ms: number, timeZone: string): string {
  const p = wallClock(formatter(timeZone), ms);
  return `${pad(p.y, 4)}-${pad(p.m)}-${pad(p.d)}`;
}

/** The UTC instant at which the wall clock in `timeZone` reads `date` `hour`:00. */
export function localToUtc(date: string, hour: number, timeZone: string): number {
  const m = DATE_RE.exec(date) as RegExpExecArray;
  const fmt = formatter(timeZone);
  const asUtc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour);
  const offsetAt = (ms: number): number => {
    const w = wallClock(fmt, ms);
    return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
  };
  let guess = asUtc - offsetAt(asUtc);
  guess = asUtc - offsetAt(guess); // once more across a DST edge
  return guess;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const weekdayOf = (date: string): string => WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';

// ---- plan entries ----

export const MAX_LEFTOVER_DAYS = 3;
export const LEFTOVER_WINDOW = 7;
/** "Also eat on <day>": a linked entry; the slot defaults to the original's. */
export const LeftoverInput = z.object({
  day: LocalDate,
  servings: z.number().int().min(1).max(50),
  slot: z.enum(SLOTS).optional(),
});
export const PlanInput = z.object({
  recipeId: z.string().min(1).max(64),
  date: LocalDate,
  slot: z.enum(SLOTS),
  servings: z.number().int().min(1).max(50),
  note: z.string().trim().max(500).nullable().optional(),
  leftovers: z.array(LeftoverInput).max(MAX_LEFTOVER_DAYS).optional(),
});
export const PlanPatch = PlanInput.omit({ recipeId: true }).partial();

/** Whole days from `a` to `b` (both YYYY-MM-DD). */
function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** `date` plus `n` calendar days. */
export function addLocalDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
export const PlanQuery = z.object({ from: LocalDate, to: LocalDate });

export interface PlanEntry {
  id: string;
  recipeId: string;
  recipeTitle: string;
  imageUrl: string | null;
  date: string;
  slot: Slot;
  servings: number;
  note: string | null;
  createdBy: string;
  createdAt: string;
  /** Id of the entry this one is the leftovers of; null for a planned meal. */
  leftoverOf: string | null;
  /** The linked leftover entries of a planned meal (empty for leftovers themselves). */
  leftovers: Array<{ id: string; day: string; slot: Slot; servings: number }>;
  /** The recipe's stated nutrition per serving, if any. */
  nutrition: Record<string, number> | null;
}

interface PlanRow {
  id: string; recipe_id: string; title: string; image_blob: string | null; nutrition_json: string | null; date: string; slot: Slot; servings: number;
  note: string | null; created_by: string; created_at: string; leftover_of: string | null;
}

const SELECT = `SELECT p.id, p.recipe_id, r.title, r.image_blob, r.nutrition_json, p.date, p.slot, p.servings, p.note, p.created_by, p.created_at, p.leftover_of
  FROM m_recipes_plan p JOIN m_recipes_recipes r ON r.id = p.recipe_id AND r.deleted = 0`;

function parseNutrition(json: string | null): Record<string, number> | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, number>) : null;
  } catch {
    return null;
  }
}

const toEntry = (r: PlanRow, leftovers: PlanEntry['leftovers'] = []): PlanEntry => ({
  id: r.id, recipeId: r.recipe_id, recipeTitle: r.title, imageUrl: imageUrl(r.image_blob), date: r.date, slot: r.slot,
  servings: r.servings, note: r.note, createdBy: r.created_by, createdAt: r.created_at, leftoverOf: r.leftover_of, leftovers,
  nutrition: parseNutrition(r.nutrition_json),
});

/** Leftover entries (any date) grouped by the entry they belong to. */
function leftoversByOriginal(db: ModuleDb, ids: string[]): Map<string, PlanEntry['leftovers']> {
  const out = new Map<string, PlanEntry['leftovers']>();
  if (ids.length === 0) return out;
  const rows = db.all<{ id: string; leftover_of: string; date: string; slot: Slot; servings: number }>(
    `SELECT id, leftover_of, date, slot, servings FROM m_recipes_plan WHERE leftover_of IN (${ids.map(() => '?').join(',')}) ORDER BY date, id`, ids);
  for (const l of rows) out.set(l.leftover_of, [...(out.get(l.leftover_of) ?? []), { id: l.id, day: l.date, slot: l.slot, servings: l.servings }]);
  return out;
}

/** Entries of live recipes with `from <= date <= to` (local dates), in day and meal order. */
export function planBetween(db: ModuleDb, from: string, to: string): PlanEntry[] {
  const rows = db.all<PlanRow>(`${SELECT} WHERE p.date >= ? AND p.date <= ? ORDER BY p.date, ${SLOT_ORDER}, p.created_at, p.id`, [from, to]);
  const linked = leftoversByOriginal(db, rows.filter((r) => r.leftover_of === null).map((r) => r.id));
  return rows.map((r) => toEntry(r, linked.get(r.id)));
}

export function getEntry(db: ModuleDb, id: string): PlanEntry | undefined {
  const r = db.get<PlanRow>(`${SELECT} WHERE p.id = ?`, [id]);
  return r ? toEntry(r, leftoversByOriginal(db, [id]).get(id)) : undefined;
}

/** Total servings eaten from one cooked meal: its own plus every leftover entry. */
export function cookedServings(db: ModuleDb, id: string, own: number): number {
  const r = db.get<{ n: number | null }>('SELECT SUM(servings) AS n FROM m_recipes_plan WHERE leftover_of = ?', [id]);
  return own + (r?.n ?? 0);
}

function checkLeftovers(date: string, leftovers: Array<z.infer<typeof LeftoverInput>>): void {
  const seen = new Set<string>();
  const last = addLocalDays(date, LEFTOVER_WINDOW);
  for (const l of leftovers) {
    if (l.day <= date) throw new DashError('invalid', 'leftovers must fall after the planned day');
    if (l.day > last) throw new DashError('invalid', `leftovers must fall within ${LEFTOVER_WINDOW} days`);
    if (seen.has(l.day)) throw new DashError('invalid', 'one leftover entry per day');
    seen.add(l.day);
  }
}

function insertLeftovers(db: ModuleDb, orig: { id: string; recipeId: string; slot: Slot }, leftovers: Array<z.infer<typeof LeftoverInput>>, userId: string, now: Date): void {
  for (const l of leftovers) {
    db.run('INSERT INTO m_recipes_plan (id, recipe_id, date, slot, servings, note, created_by, created_at, leftover_of) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)', [
      newId(now), orig.recipeId, l.day, l.slot ?? orig.slot, l.servings, userId, now.toISOString(), orig.id,
    ]);
  }
}

export function addEntry(db: ModuleDb, input: z.infer<typeof PlanInput>, userId: string, now: Date): PlanEntry {
  if (!db.get('SELECT 1 AS x FROM m_recipes_recipes WHERE id = ? AND deleted = 0', [input.recipeId])) {
    throw new DashError('not_found', 'recipe not found');
  }
  checkLeftovers(input.date, input.leftovers ?? []);
  const id = newId(now);
  db.transaction(() => {
    db.run('INSERT INTO m_recipes_plan (id, recipe_id, date, slot, servings, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
      id, input.recipeId, input.date, input.slot, input.servings, input.note || null, userId, now.toISOString(),
    ]);
    insertLeftovers(db, { id, recipeId: input.recipeId, slot: input.slot }, input.leftovers ?? [], userId, now);
  });
  return getEntry(db, id) as PlanEntry;
}

/** Updates an entry. `patch.leftovers` (planned meals only) replaces the whole set of leftover entries; moving a meal shifts them by the same number of days. */
export function patchEntry(db: ModuleDb, id: string, patch: z.infer<typeof PlanPatch>, now: Date): PlanEntry {
  const cur = getEntry(db, id);
  if (!cur) throw new DashError('not_found', 'plan entry not found');
  if (patch.leftovers !== undefined && cur.leftoverOf !== null) throw new DashError('invalid', 'leftovers cannot have leftovers');
  const date = patch.date ?? cur.date;
  const note = patch.note === undefined ? cur.note : patch.note || null;
  if (patch.leftovers) checkLeftovers(date, patch.leftovers);
  if (cur.leftoverOf !== null && patch.date !== undefined && patch.date !== cur.date) {
    // A leftover's own date must still fall within the window of its original, on a day no sibling uses.
    const orig = getEntry(db, cur.leftoverOf);
    if (orig) {
      const siblings = (orig.leftovers ?? []).filter((l) => l.id !== id).map((l) => ({ day: l.day, servings: 1 }));
      checkLeftovers(orig.date, [...siblings, { day: patch.date, servings: cur.servings }]);
    }
  }
  const delta = patch.date !== undefined && cur.leftoverOf === null ? daysBetween(cur.date, patch.date) : 0;
  db.transaction(() => {
    db.run('UPDATE m_recipes_plan SET date = ?, slot = ?, servings = ?, note = ? WHERE id = ?', [date, patch.slot ?? cur.slot, patch.servings ?? cur.servings, note, id]);
    if (delta !== 0 && !patch.leftovers) {
      // Moving a meal moves its leftovers by the same number of days (offsets and window stay valid).
      for (const l of cur.leftovers) db.run('UPDATE m_recipes_plan SET date = ? WHERE id = ?', [addLocalDays(l.day, delta), l.id]);
    }
    if (patch.leftovers) {
      db.run('DELETE FROM m_recipes_plan WHERE leftover_of = ?', [id]);
      insertLeftovers(db, { id, recipeId: cur.recipeId, slot: patch.slot ?? cur.slot }, patch.leftovers, cur.createdBy, now);
    }
  });
  return getEntry(db, id) as PlanEntry;
}

/** Deletes an entry; deleting a planned meal deletes its leftovers too. */
export function removeEntry(db: ModuleDb, id: string): void {
  db.transaction(() => {
    db.run('DELETE FROM m_recipes_plan WHERE leftover_of = ?', [id]);
    db.run('DELETE FROM m_recipes_plan WHERE id = ?', [id]);
  });
}
