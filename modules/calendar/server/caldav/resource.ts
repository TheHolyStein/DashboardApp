import { DashError, type RawResponse } from '@dash/contract';
import { deleteEvent, eventRows, upsertEvent } from '../events-repo.js';
import { readResource } from '../ical.js';
import { calendarFor, getEvent, ownOnly, visibleTo, type Ctx, type Target } from './paths.js';
import { DavError, NS } from './xml.js';

/** A calendar object may be at most this large (bytes). */
export const MAX_RESOURCE_BYTES = 256 * 1024;

const validData = (message: string): DavError => new DavError(403, message, { ns: NS.caldav, name: 'valid-calendar-data' });
const validObject = (message: string): DavError => new DavError(403, message, { ns: NS.caldav, name: 'valid-calendar-object-resource' });

/**
 * Publishes, re-derives and refreshes snapshots after the commit, without making the client wait: the work is
 * serialized and logs its own failures, and a failure here must not turn a stored write into an error.
 */
function afterCommit(ctx: Ctx, changes: Parameters<Ctx['afterWrite']>[1]): void {
  ctx.afterWrite(ctx.host, changes).catch((err: unknown) => {
    ctx.host.log.error('calendar: work after a CalDAV write failed', { err: err instanceof Error ? err.message : String(err) });
  });
}

type EventTarget = Extract<Target, { kind: 'event' }>;

/** The calendar the caller may write to; 404 for a stranger, 403 for read-only (also subscriptions, even for their owner). */
function writableCalendar(ctx: Ctx, calId: string): void {
  const access = calendarFor(ctx, calId);
  if (!access) throw new DavError(404, 'not found');
  if (!access.writable) throw new DavError(403, 'this calendar is read-only for you');
}

function get(ctx: Ctx, t: EventTarget): RawResponse {
  if (!calendarFor(ctx, t.calId)) throw new DavError(404, 'not found');
  const event = getEvent(ctx, t.calId, t.uid);
  if (!event?.ics) throw new DavError(404, 'not found');
  return { status: 200, headers: { 'Content-Type': 'text/calendar; charset=utf-8', ETag: event.etag }, body: event.ics };
}

function put(ctx: Ctx, t: EventTarget, headers: Record<string, string>, raw: Buffer): RawResponse {
  // The calendar's rights first: a read-only user learns nothing from the body checks.
  if (!calendarFor(ctx, t.calId)) throw new DavError(404, 'not found');
  writableCalendar(ctx, t.calId);
  if (raw.length > MAX_RESOURCE_BYTES) throw validData('the calendar object is larger than 256 KB');
  let ics: string;
  try {
    // Fatal: a body that is not UTF-8 must not be stored with its bytes silently replaced. A BOM stays as sent.
    ics = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    throw validData('the calendar object is not valid UTF-8');
  }
  let uid: string;
  try {
    const parsed = readResource(ics);
    uid = parsed.uid;
    // Every component (a VTODO beside the VEVENT, say) must belong to this one UID.
    for (const c of parsed.root.getAllSubcomponents()) {
      if (c.name !== 'vtimezone' && c.getFirstPropertyValue('uid') !== uid) throw validObject('every component must carry the resource UID');
    }
  } catch (err) {
    if (err instanceof DavError) throw err;
    if (err instanceof DashError && /exactly one UID/.test(err.message)) throw validObject(err.message);
    throw validData(err instanceof DashError ? err.message : 'not a calendar object');
  }
  if (uid !== t.uid) throw validObject('the UID must equal the resource name');

  const ifMatch = headers['if-match']?.trim();
  // Without If-Match the resource must be new, whether or not the client said so with If-None-Match: *.
  const mustNotExist = ifMatch === undefined || ifMatch === '';
  const now = ctx.host.now();
  let result: { etag: string; created: boolean };
  try {
    result = ctx.db.transaction(() => {
      // A resource private to somebody else exists as far as the write rules go, but is never changed from here.
      const rows = eventRows(ctx.db, t.calId, uid);
      const first = rows[0];
      if (first && !visibleTo({ creatorId: first.creator_id, isPrivate: rows.some((r) => r.is_private === 1) }, ctx.userId)) {
        throw new DashError('conflict', 'precondition failed');
      }
      return upsertEvent(ctx.db, t.calId, ics, { ifMatch: mustNotExist ? null : ifMatch, mustNotExist, creatorId: ctx.userId, now });
    });
  } catch (err) {
    if (err instanceof DashError && err.code === 'conflict') throw new DavError(412, 'precondition failed');
    if (err instanceof DashError && err.code === 'invalid') throw validData(err.message);
    throw err;
  }
  afterCommit(ctx, [{ uid, calendarId: t.calId, kind: result.created ? 'created' : 'updated' }]);
  return { status: result.created ? 201 : 204, headers: { ETag: result.etag } };
}

function remove(ctx: Ctx, t: EventTarget, headers: Record<string, string>): RawResponse {
  if (!calendarFor(ctx, t.calId)) throw new DavError(404, 'not found');
  if (!getEvent(ctx, t.calId, t.uid)) throw new DavError(404, 'not found'); // absent, or private to someone else
  writableCalendar(ctx, t.calId);
  try {
    deleteEvent(ctx.db, t.calId, t.uid, { ifMatch: headers['if-match']?.trim() ?? null, now: ctx.host.now() });
  } catch (err) {
    if (err instanceof DashError && err.code === 'conflict') throw new DavError(412, 'precondition failed');
    throw err;
  }
  afterCommit(ctx, [{ uid: t.uid, calendarId: t.calId, kind: 'deleted' }]);
  return { status: 204 };
}

/** GET, HEAD, PUT and DELETE of one calendar object resource. */
export function resource(ctx: Ctx, target: Target, method: string, headers: Record<string, string>, rawBody: Buffer): RawResponse {
  if (target.kind !== 'event') {
    if ('handle' in target) ownOnly(ctx, target.handle);
    return { status: 405, headers: { Allow: 'OPTIONS, PROPFIND, REPORT' }, body: 'not a calendar object' };
  }
  ownOnly(ctx, target.handle);
  switch (method) {
    case 'PUT':
      return put(ctx, target, headers, rawBody);
    case 'DELETE':
      return remove(ctx, target, headers);
    default:
      return get(ctx, target);
  }
}
