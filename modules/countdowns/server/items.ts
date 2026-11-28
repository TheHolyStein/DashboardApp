import type { ModuleDb } from '@dash/contract';
import type { ItemKind, Snapshot, WireItem } from '../manifest.js';

// Calendar dates are `YYYY-MM-DD` strings in the owner's time zone; instants only appear as `Date`s. Date math on the
// strings never touches the clock, so DST cannot shift a day.

export interface Item {
  id: string;
  ownerId: string | null;
  visibility: 'private' | 'shared';
  kind: ItemKind;
  title: string;
  icon: string;
  /** A countdown's day, or a birthday's birth date (its year is the year of birth). */
  date: string;
  yearOfBirth: number | null;
  yearly: boolean;
  sourceKey: string | null;
  createdAt: string;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** A real calendar day in the form `YYYY-MM-DD`. */
export function isDate(s: string): boolean {
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const back = new Date(Date.UTC(y, mo - 1, d));
  return back.getUTCFullYear() === y && back.getUTCMonth() === mo - 1 && back.getUTCDate() === d;
}

/** The day a yearly item falls on in `year`: Feb 29 becomes Feb 28 in a non-leap year. */
function occurrenceIn(year: number, date: string): string {
  const mmdd = date.slice(5);
  if (mmdd === '02-29' && !isLeap(year)) return `${year}-02-28`;
  return `${String(year).padStart(4, '0')}-${mmdd}`;
}

/** The day an item next falls on, counting today. Non-yearly items keep their date (they may have passed). */
export function nextOccurrence(item: { date: string; yearly: boolean }, today: string): string {
  if (!item.yearly) return item.date;
  const year = Number(today.slice(0, 4));
  const thisYear = occurrenceIn(year, item.date);
  return thisYear < today ? occurrenceIn(year + 1, item.date) : thisYear;
}

/** Calendar days from `today` to `dateIso`: 0 for today, negative for the past. */
export function daysUntil(dateIso: string, today: string): number {
  return Math.round((Date.parse(`${dateIso}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/** Local calendar parts of an instant in a zone. An unknown zone falls back to UTC instead of throwing. */
function partsIn(instant: Date, timeZone: string): { date: string; hour: number } {
  const options: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  };
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat('en-CA', { ...options, timeZone });
  } catch {
    fmt = new Intl.DateTimeFormat('en-CA', { ...options, timeZone: 'UTC' });
  }
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(instant)) p[part.type] = part.value;
  return { date: `${p['year']}-${p['month']}-${p['day']}`, hour: Number(p['hour']) };
}

/** The local calendar day of an instant in `timeZone`. */
export function dayOf(instant: Date, timeZone: string): string {
  return partsIn(instant, timeZone).date;
}

/** The local hour (0-23) of an instant in `timeZone`. */
export function localHourAt(instant: Date, timeZone: string): number {
  return partsIn(instant, timeZone).hour;
}

export interface ViewerZone {
  ownerId: string;
  timeZone: string;
  show: 'all' | 'birthdays' | 'countdowns';
  max: number;
}

function visibleTo(item: Pick<Item, 'visibility' | 'ownerId'>, userId: string): boolean {
  return item.visibility === 'shared' || item.ownerId === userId;
}

/** A row in the order the tile lists it: soonest first, then by title. */
export function byNext<T extends { days: number; title: string }>(a: T, b: T): number {
  return a.days - b.days || (a.title < b.title ? -1 : a.title > b.title ? 1 : 0);
}

export function wireOf(item: Item, viewerId: string, today: string): WireItem {
  const nextDate = nextOccurrence(item, today);
  const turns = item.kind === 'birthday' && item.yearOfBirth !== null ? Number(nextDate.slice(0, 4)) - item.yearOfBirth : null;
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    icon: item.icon,
    date: item.date,
    yearly: item.yearly,
    yearOfBirth: item.yearOfBirth,
    visibility: item.visibility,
    mine: item.ownerId === viewerId,
    nextDate,
    days: daysUntil(nextDate, today),
    turns,
  };
}

/**
 * The tile snapshot of one instance, built from its owner's point of view: the owner's own items and shared ones that
 * have not passed yet, soonest first, capped at `max`. Key order is fixed so the pusher can compare JSON text.
 */
export function snapshotFor(items: Item[], viewer: ViewerZone, today: string): Snapshot {
  const rows = items
    .filter((i) => visibleTo(i, viewer.ownerId) && (viewer.show === 'all' || (viewer.show === 'birthdays' ? i.kind === 'birthday' : i.kind === 'countdown')))
    .map((i) => wireOf(i, viewer.ownerId, today))
    .filter((w) => w.days >= 0)
    .sort(byNext)
    .slice(0, viewer.max);
  return {
    items: rows.map((w) => ({
      id: w.id,
      title: w.title,
      icon: w.icon,
      date: w.nextDate,
      days: w.days,
      kind: w.kind,
      turns: w.turns,
    })),
  };
}

interface Row {
  id: string;
  owner_id: string | null;
  visibility: string;
  kind: string;
  title: string;
  icon: string;
  date: string;
  year_of_birth: number | null;
  yearly: number;
  source_key: string | null;
  created_at: string;
}

const COLUMNS = 'id, owner_id, visibility, kind, title, icon, date, year_of_birth, yearly, source_key, created_at';

function itemOf(r: Row): Item {
  return {
    id: r.id,
    ownerId: r.owner_id,
    visibility: r.visibility === 'shared' ? 'shared' : 'private',
    kind: r.kind === 'birthday' ? 'birthday' : 'countdown',
    title: r.title,
    icon: r.icon,
    date: r.date,
    yearOfBirth: r.year_of_birth,
    yearly: r.yearly === 1,
    sourceKey: r.source_key,
    createdAt: r.created_at,
  };
}

/** Everything a caller may see: its own items and shared ones. */
export function visibleItems(db: ModuleDb, userId: string): Item[] {
  return db
    .all<Row>(`SELECT ${COLUMNS} FROM m_countdowns_items WHERE owner_id = ? OR visibility = 'shared' ORDER BY created_at, id`, [userId])
    .map(itemOf);
}

/** Every item of the module, for the refresh job. */
export function allItems(db: ModuleDb): Item[] {
  return db.all<Row>(`SELECT ${COLUMNS} FROM m_countdowns_items ORDER BY created_at, id`).map(itemOf);
}

export function getItem(db: ModuleDb, id: string): Item | undefined {
  const row = db.get<Row>(`SELECT ${COLUMNS} FROM m_countdowns_items WHERE id = ?`, [id]);
  return row ? itemOf(row) : undefined;
}

export interface NewRow {
  id: string;
  ownerId: string | null;
  visibility: 'private' | 'shared';
  kind: ItemKind;
  title: string;
  icon: string;
  date: string;
  yearOfBirth: number | null;
  yearly: boolean;
  sourceKey: string | null;
  createdAt: string;
}

export function insertItem(db: ModuleDb, r: NewRow): void {
  db.run(
    `INSERT INTO m_countdowns_items (id, owner_id, visibility, kind, title, icon, date, year_of_birth, yearly, source_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [r.id, r.ownerId, r.visibility, r.kind, r.title, r.icon, r.date, r.yearOfBirth, r.yearly ? 1 : 0, r.sourceKey, r.createdAt],
  );
}

/** Creates or updates the countdown that a request names. Household items (no owner) are shared. */
export function upsertBySource(db: ModuleDb, r: NewRow): void {
  db.run(
    `INSERT INTO m_countdowns_items (id, owner_id, visibility, kind, title, icon, date, year_of_birth, yearly, source_key, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(source_key) DO UPDATE SET title = excluded.title, date = excluded.date`,
    [r.id, r.ownerId, r.visibility, r.kind, r.title, r.icon, r.date, r.yearOfBirth, r.yearly ? 1 : 0, r.sourceKey, r.createdAt],
  );
}

export function updateItem(db: ModuleDb, id: string, p: { title: string; icon: string; date: string; yearOfBirth: number | null; yearly: boolean; visibility: 'private' | 'shared' }): void {
  db.run('UPDATE m_countdowns_items SET title = ?, icon = ?, date = ?, year_of_birth = ?, yearly = ?, visibility = ? WHERE id = ?', [
    p.title,
    p.icon,
    p.date,
    p.yearOfBirth,
    p.yearly ? 1 : 0,
    p.visibility,
    id,
  ]);
}

export function deleteItem(db: ModuleDb, id: string): void {
  db.run('DELETE FROM m_countdowns_items WHERE id = ?', [id]);
}
