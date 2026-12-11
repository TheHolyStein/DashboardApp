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

export const PlanInput = z.object({
  recipeId: z.string().min(1).max(64),
  date: LocalDate,
  slot: z.enum(SLOTS),
  servings: z.number().int().min(1).max(50),
  note: z.string().trim().max(500).nullable().optional(),
});
export const PlanPatch = PlanInput.omit({ recipeId: true }).partial();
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
}

interface PlanRow {
  id: string; recipe_id: string; title: string; image_blob: string | null; date: string; slot: Slot; servings: number;
  note: string | null; created_by: string; created_at: string;
}

const SELECT = `SELECT p.id, p.recipe_id, r.title, r.image_blob, p.date, p.slot, p.servings, p.note, p.created_by, p.created_at
  FROM m_recipes_plan p JOIN m_recipes_recipes r ON r.id = p.recipe_id AND r.deleted = 0`;

const toEntry = (r: PlanRow): PlanEntry => ({
  id: r.id, recipeId: r.recipe_id, recipeTitle: r.title, imageUrl: imageUrl(r.image_blob), date: r.date, slot: r.slot,
  servings: r.servings, note: r.note, createdBy: r.created_by, createdAt: r.created_at,
});

/** Entries of live recipes with `from <= date <= to` (local dates), in day and meal order. */
export function planBetween(db: ModuleDb, from: string, to: string): PlanEntry[] {
  return db
    .all<PlanRow>(`${SELECT} WHERE p.date >= ? AND p.date <= ? ORDER BY p.date, ${SLOT_ORDER}, p.created_at, p.id`, [from, to])
    .map(toEntry);
}

export function getEntry(db: ModuleDb, id: string): PlanEntry | undefined {
  const r = db.get<PlanRow>(`${SELECT} WHERE p.id = ?`, [id]);
  return r ? toEntry(r) : undefined;
}

export function addEntry(db: ModuleDb, input: z.infer<typeof PlanInput>, userId: string, now: Date): PlanEntry {
  if (!db.get('SELECT 1 AS x FROM m_recipes_recipes WHERE id = ? AND deleted = 0', [input.recipeId])) {
    throw new DashError('not_found', 'recipe not found');
  }
  const id = newId(now);
  db.run('INSERT INTO m_recipes_plan (id, recipe_id, date, slot, servings, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    id, input.recipeId, input.date, input.slot, input.servings, input.note || null, userId, now.toISOString(),
  ]);
  return getEntry(db, id) as PlanEntry;
}

export function patchEntry(db: ModuleDb, id: string, patch: z.infer<typeof PlanPatch>): PlanEntry {
  const cur = getEntry(db, id);
  if (!cur) throw new DashError('not_found', 'plan entry not found');
  const note = patch.note === undefined ? cur.note : patch.note || null;
  db.run('UPDATE m_recipes_plan SET date = ?, slot = ?, servings = ?, note = ? WHERE id = ?', [
    patch.date ?? cur.date, patch.slot ?? cur.slot, patch.servings ?? cur.servings, note, id,
  ]);
  return getEntry(db, id) as PlanEntry;
}

export function removeEntry(db: ModuleDb, id: string): void {
  db.run('DELETE FROM m_recipes_plan WHERE id = ?', [id]);
}
