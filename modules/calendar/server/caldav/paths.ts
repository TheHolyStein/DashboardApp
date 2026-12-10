import type { HostServices, ModuleDb, UserId } from '@dash/contract';
import { accessLevel, effectiveRight, getCalendar, type Access, type CalendarRow } from '../calendars.js';
import type { AfterWrite } from '../routes-events.js';
import { DavError } from './xml.js';

export interface DavDeps {
  host: HostServices;
  afterWrite: AfterWrite;
}

/** Everything a request handler needs about the caller. */
export interface Ctx extends DavDeps {
  db: ModuleDb;
  userId: UserId;
  level: 'view' | 'edit';
  handle: string;
  timeZone: string;
  users: Array<{ id: string; name: string; handle: string }>;
}

export const DAV_ROOT = '/dav/';
const seg = (s: string): string => encodeURIComponent(s);

export const principalHref = (handle: string): string => `/dav/principals/${seg(handle)}/`;
export const homeHref = (handle: string): string => `/dav/calendars/${seg(handle)}/`;
export const calendarHref = (handle: string, calId: string): string => `${homeHref(handle)}${seg(calId)}/`;
export const eventHref = (handle: string, calId: string, uid: string): string => `${calendarHref(handle, calId)}${seg(uid)}.ics`;

export type Target =
  | { kind: 'root' }
  | { kind: 'principals' }
  | { kind: 'principal'; handle: string }
  | { kind: 'calendars' }
  | { kind: 'home'; handle: string }
  | { kind: 'calendar'; handle: string; calId: string }
  | { kind: 'event'; handle: string; calId: string; uid: string };

/** Splits a request path (still percent-encoded) below `/dav`; null when it names nothing this server has. */
export function parsePath(path: string): Target | null {
  const m = /^\/dav(?:\/(.*))?$/.exec(path);
  if (!m) return null;
  let parts: string[];
  try {
    parts = (m[1] ?? '').split('/').filter((p) => p !== '').map(decodeURIComponent);
  } catch {
    throw new DavError(400, 'bad percent-encoding in the path');
  }
  const [a, handle, calId, name, ...rest] = parts;
  if (rest.length > 0) return null;
  if (a === undefined) return { kind: 'root' };
  if (a === 'principals') {
    if (handle === undefined) return { kind: 'principals' };
    return calId === undefined ? { kind: 'principal', handle } : null;
  }
  if (a === 'calendars') {
    if (handle === undefined) return { kind: 'calendars' };
    if (calId === undefined) return { kind: 'home', handle };
    if (name === undefined) return { kind: 'calendar', handle, calId };
    if (!name.toLowerCase().endsWith('.ics') || name.length <= 4) return null;
    return { kind: 'event', handle, calId, uid: name.slice(0, -4) };
  }
  return null;
}

/** The href of a multiget entry (relative or absolute URL, encoded or not) as a path, or null. */
export function hrefPath(href: string): string | null {
  try {
    return new URL(href.trim(), 'http://dav.invalid').pathname;
  } catch {
    return null;
  }
}

export interface CalendarAccess {
  cal: CalendarRow;
  access: Exclude<Access, 'none'>;
  writable: boolean;
}

/** The calendar when the caller may see it; null for a stranger or a missing id (the two look the same). */
export function calendarFor(ctx: Ctx, calId: string): CalendarAccess | null {
  const cal = getCalendar(ctx.db, calId);
  if (!cal) return null;
  const access = accessLevel(ctx.db, calId, ctx.userId);
  if (access === 'none') return null;
  // A subscription is read-only for everybody, its owner included.
  const writable = cal.kind === 'local' && effectiveRight(ctx.level, access) === 'edit';
  return { cal, access, writable };
}

/** Everything except the caller's own principal is "not found". */
export function ownOnly(ctx: Ctx, handle: string): void {
  if (handle !== ctx.handle) throw new DavError(404, 'not found');
}

export interface EventEntry {
  uid: string;
  etag: string;
  creatorId: string;
  isPrivate: boolean;
  ics?: string;
}

/** Private events belong to their creator alone. */
export const visibleTo = (e: { creatorId: string; isPrivate: boolean }, userId: string): boolean => !e.isPrivate || e.creatorId === userId;

/** The calendar's resources the caller may see (with the ICS when asked). */
export function listEvents(ctx: Ctx, calId: string, withIcs: boolean): EventEntry[] {
  const rows = ctx.db.all<{ uid: string; etag: string; creator_id: string; priv: number; ics?: string }>(
    `SELECT uid, MIN(etag) AS etag, MIN(creator_id) AS creator_id, MAX(is_private) AS priv${withIcs ? ', MIN(ics) AS ics' : ''}
       FROM m_calendar_events WHERE calendar_id = ? GROUP BY uid ORDER BY uid`,
    [calId],
  );
  return rows
    .map((r): EventEntry => ({ uid: r.uid, etag: r.etag, creatorId: r.creator_id, isPrivate: r.priv === 1, ...(r.ics === undefined ? {} : { ics: r.ics }) }))
    .filter((e) => visibleTo(e, ctx.userId));
}

/** One resource, or null when it does not exist or is private to somebody else. */
export function getEvent(ctx: Ctx, calId: string, uid: string): EventEntry | null {
  const row = ctx.db.get<{ etag: string; creator_id: string; priv: number; ics: string }>(
    `SELECT MIN(etag) AS etag, MIN(creator_id) AS creator_id, MAX(is_private) AS priv, MIN(ics) AS ics
       FROM m_calendar_events WHERE calendar_id = ? AND uid = ? HAVING COUNT(*) > 0`,
    [calId, uid],
  );
  if (!row) return null;
  const e: EventEntry = { uid, etag: row.etag, creatorId: row.creator_id, isPrivate: row.priv === 1, ics: row.ics };
  return visibleTo(e, ctx.userId) ? e : null;
}
