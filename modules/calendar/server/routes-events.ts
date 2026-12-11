import ICAL from 'ical.js';
import type { z } from 'zod';
import { DashError, type HostServices, type ModuleDb, type ModuleRouter, type UserId } from '@dash/contract';
import { newId } from '@dash/module-kit';
import { accessLevel, effectiveRight, getCalendar } from './calendars.js';
import { CHORES_ID, choreEvents, choresEnabled } from './chores.js';
import {
  CreateBody,
  DeleteFields,
  EventInputSchema,
  EventsQuery,
  UpdateBody,
  occurrencesFor,
  type OccurrenceDto,
  type Scope,
} from './dto.js';
import { deleteEvent, eventRows, upsertEvent, type StoredEvent } from './events-repo.js';
import {
  firstKey,
  readResource,
  toVEvent,
  truncatedBefore,
  withExdate,
  withOverride,
  withOverridesOf,
  type EventInput,
  type ResourceEvent,
} from './ical.js';

export type ChangeKind = 'created' | 'updated' | 'deleted';
export interface EventChange {
  uid: string;
  calendarId: string;
  kind: ChangeKind;
}

/** Called after every committed write: publishes `calendar.event.changed`, re-derives, refreshes snapshots. */
export type AfterWrite = (host: HostServices, changes: EventChange[]) => Promise<void>;

export function newUid(now: Date): string {
  return `${newId(now)}@home-dashboard`;
}

/** Throws unless the user may write events of the calendar: not_found for strangers, forbidden for read-only. */
export function requireWritable(db: ModuleDb, calendarId: string, userId: UserId, level: 'view' | 'edit'): void {
  const access = accessLevel(db, calendarId, userId);
  const cal = getCalendar(db, calendarId);
  if (!cal || access === 'none') throw new DashError('not_found', 'calendar not found');
  if (cal.kind !== 'local') throw new DashError('forbidden', 'a subscription calendar is read-only');
  if (effectiveRight(level, access) !== 'edit') throw new DashError('forbidden', 'you may only read this calendar');
}

/** The rows of an event the user may see (private events of others count as missing). */
function visibleRows(db: ModuleDb, calendarId: string, uid: string, userId: UserId): StoredEvent[] {
  const rows = eventRows(db, calendarId, uid);
  const first = rows[0];
  if (!first) throw new DashError('not_found', 'event not found');
  if (first.creator_id !== userId && rows.some((r) => r.is_private === 1)) throw new DashError('not_found', 'event not found');
  return rows;
}

function conflict(rows: StoredEvent[], calendarId: string): DashError {
  const first = rows[0]!;
  let event: unknown;
  try {
    const res = readResource(first.ics);
    const master = res.events.find((e) => e.parsed.recurrenceId === '') ?? res.events[0]!;
    event = { ...master.parsed, calendarId, etag: first.etag };
  } catch {
    event = { uid: first.uid, calendarId, etag: first.etag };
  }
  return new DashError('conflict', 'the event changed since it was read', { etag: first.etag, event });
}

function inputOf(body: z.infer<typeof EventInputSchema>): EventInput {
  const input: EventInput = { title: body.title, start: body.start, end: body.end, allDay: body.allDay, timeZone: body.timeZone };
  if (body.description !== undefined) input.description = body.description;
  if (body.location !== undefined) input.location = body.location;
  if (body.rrule !== undefined) input.rrule = body.rrule;
  if (body.exdates !== undefined) input.exdates = body.exdates;
  return input;
}

function normRule(rule: string | null | undefined): string | null {
  if (!rule) return null;
  try {
    return ICAL.Recur.fromString(rule.replace(/^RRULE:/i, '')).toString();
  } catch {
    return rule;
  }
}

function scopeKey(scope: Scope, occurrenceStart: string | undefined): string {
  if (scope === 'all') return '';
  if (!occurrenceStart) throw new DashError('invalid', `scope "${scope}" needs occurrenceStart`);
  return occurrenceStart;
}

/** The visible stored row the write applies to; throws a conflict unless `etag` (weak or strong) still matches it. */
function currentRow(db: ModuleDb, calendarId: string, uid: string, userId: UserId, etag: string): StoredEvent {
  const rows = visibleRows(db, calendarId, uid, userId);
  const first = rows[0]!;
  if (etag.replace(/^W\//, '') !== first.etag) throw conflict(rows, calendarId);
  return first;
}

/**
 * The scope a write really has and its instance key: a non-recurring event is always written whole, and "this and
 * later" from the series' first instance is the whole series.
 */
function resolveScope(master: ResourceEvent | undefined, requested: Scope, occurrenceStart: string | undefined): { scope: Scope; key: string } {
  if (!master?.recurring) return { scope: 'all', key: '' };
  const key = scopeKey(requested, occurrenceStart);
  if (requested === 'future' && key === firstKey(master)) return { scope: 'all', key };
  return { scope: requested, key };
}

export interface WriteResult {
  uid: string;
  etag: string;
  /** For `scope: 'future'`: the uid of the new series that starts at the occurrence. */
  splitUid?: string;
}

/** PUT: replaces the whole series, one instance, or the instance and all later ones. Synchronous (one transaction). */
export function updateEvent(
  db: ModuleDb,
  uid: string,
  body: z.infer<typeof UpdateBody>,
  ctx: { userId: UserId; now: Date },
): { result: WriteResult; changes: EventChange[] } {
  const { calendarId } = body;
  const input = inputOf(body);
  return db.transaction(() => {
    const first = currentRow(db, calendarId, uid, ctx.userId, body.etag);
    const current = first.ics;
    const master = readResource(current).events.find((e) => e.parsed.recurrenceId === '');
    const { scope, key } = resolveScope(master, body.scope, body.occurrenceStart);
    const opts = { ifMatch: first.etag, creatorId: first.creator_id, now: ctx.now };
    const changes: EventChange[] = [{ uid, calendarId, kind: 'updated' }];

    if (scope === 'this') {
      const res = upsertEvent(db, calendarId, withOverride(current, key, input, ctx.now), opts);
      return { result: { uid, etag: res.etag }, changes };
    }
    if (scope === 'future') {
      const res = upsertEvent(db, calendarId, truncatedBefore(current, key), opts);
      const splitUid = newUid(ctx.now);
      upsertEvent(db, calendarId, toVEvent(input, splitUid, ctx.now), { creatorId: first.creator_id, now: ctx.now });
      changes.push({ uid: splitUid, calendarId, kind: 'created' });
      return { result: { uid, etag: res.etag, splitUid }, changes };
    }
    let next = toVEvent(input, uid, ctx.now);
    // Overrides stay valid while the series keeps its start, zone and rule (their RECURRENCE-IDs still match).
    const sameTiming =
      master?.recurring === true &&
      master.parsed.start === input.start &&
      master.parsed.allDay === input.allDay &&
      master.parsed.timeZone === (input.allDay ? 'floating' : input.timeZone) &&
      normRule(master.parsed.rrule) === normRule(input.rrule);
    if (sameTiming) next = withOverridesOf(current, next);
    const res = upsertEvent(db, calendarId, next, opts);
    return { result: { uid, etag: res.etag }, changes };
  });
}

/** DELETE: the whole series, one instance (EXDATE), or the instance and all later ones (UNTIL). */
export function removeEvent(
  db: ModuleDb,
  uid: string,
  body: { calendarId: string; etag: string; scope: Scope; occurrenceStart?: string | undefined },
  ctx: { userId: UserId; now: Date },
): EventChange[] {
  const { calendarId } = body;
  return db.transaction(() => {
    const first = currentRow(db, calendarId, uid, ctx.userId, body.etag);
    let master: ResourceEvent | undefined;
    try {
      master = readResource(first.ics).events.find((e) => e.parsed.recurrenceId === '');
    } catch (err) {
      // a row stored before a newer parse check refuses it can still be deleted as a whole
      if (body.scope !== 'all') throw err;
    }
    const { scope, key } = resolveScope(master, body.scope, body.occurrenceStart);
    if (scope === 'all') {
      deleteEvent(db, calendarId, uid, { ifMatch: first.etag, now: ctx.now });
      return [{ uid, calendarId, kind: 'deleted' }];
    }
    const next = scope === 'this' ? withExdate(first.ics, key) : truncatedBefore(first.ics, key);
    upsertEvent(db, calendarId, next, { ifMatch: first.etag, creatorId: first.creator_id, now: ctx.now });
    return [{ uid, calendarId, kind: 'updated' }];
  });
}

export function registerEventRoutes(r: ModuleRouter, host: HostServices, afterWrite: AfterWrite): void {
  const db = host.store.db;

  async function remove(uid: string, fields: z.infer<typeof DeleteFields>, user: { id: UserId; level: 'view' | 'edit' }): Promise<undefined> {
    requireWritable(db, fields.calendarId, user.id, user.level);
    const changes = removeEvent(db, uid, fields, { userId: user.id, now: host.now() });
    await afterWrite(host, changes);
    return undefined;
  }

  r.get('/events', { level: 'view', query: EventsQuery }, async (req) => {
    const hostUsers = await host.users();
    const users = hostUsers.map((u) => ({ id: u.id, handle: u.handle }));
    const timeZone = hostUsers.find((u) => u.id === req.user.id)?.timeZone;
    const ids = (req.query.calendarIds ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const seen = occurrencesFor(db, {
      userId: req.user.id,
      level: req.level,
      from: new Date(req.query.from),
      to: new Date(req.query.to),
      calendarIds: ids,
      users,
      log: host.log,
      ...(timeZone === undefined ? {} : { timeZone }),
    });
    const out: Array<OccurrenceDto & { creatorId?: string }> = seen.map((s) => ({ ...s.dto, creatorId: s.creatorId }));
    if ((ids.length === 0 || ids.includes(CHORES_ID)) && (await choresEnabled(host))) {
      out.push(...choreEvents(db, req.user.id, new Date(req.query.from), new Date(req.query.to)));
      out.sort((x, y) => (x.startUtc < y.startUtc ? -1 : x.startUtc > y.startUtc ? 1 : 0));
    }
    return { events: out };
  });

  r.post('/events', { level: 'edit', body: CreateBody }, async (req) => {
    const now = host.now();
    const { calendarId, ...rest } = req.body;
    requireWritable(db, calendarId, req.user.id, req.level);
    const uid = newUid(now);
    const res = upsertEvent(db, calendarId, toVEvent(inputOf(rest), uid, now), { creatorId: req.user.id, now });
    await afterWrite(host, [{ uid, calendarId, kind: 'created' }]);
    return { uid, etag: res.etag };
  });

  r.put('/events/:uid', { level: 'edit', body: UpdateBody }, async (req) => {
    const uid = req.params['uid'] ?? '';
    requireWritable(db, req.body.calendarId, req.user.id, req.level);
    const { result, changes } = updateEvent(db, uid, req.body, { userId: req.user.id, now: host.now() });
    await afterWrite(host, changes);
    return result;
  });

  // The client's ModuleApi.delete can send neither a body nor a query: it deletes through this POST instead.
  r.post('/events/:uid/delete', { level: 'edit', body: DeleteFields }, (req) =>
    remove(req.params['uid'] ?? '', req.body, { id: req.user.id, level: req.level }),
  );

  // For other HTTP clients: the fields in the body or the query.
  r.delete('/events/:uid', { level: 'edit', body: DeleteFields.optional(), query: DeleteFields.partial() }, async (req) => {
    const parsed = DeleteFields.safeParse(req.body ?? req.query);
    if (!parsed.success) throw new DashError('invalid', 'calendarId and etag are required', parsed.error.issues);
    return remove(req.params['uid'] ?? '', parsed.data, { id: req.user.id, level: req.level });
  });
}
