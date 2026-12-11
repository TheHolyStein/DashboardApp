import { createHash } from 'node:crypto';
import { DashError, type ModuleDb, type UserId } from '@dash/contract';
import { readResource, type ResourceEvent } from './ical.js';
import { seriesEnd } from './recurrence.js';
import { eventMarkers } from './commands/parse.js';

/** A row of m_calendar_events. */
export interface StoredEvent {
  uid: string;
  calendar_id: string;
  recurrence_id: string;
  ics: string;
  etag: string;
  summary: string;
  description: string;
  location: string;
  dtstart_utc: string;
  dtend_utc: string;
  all_day: number;
  tzid: string;
  has_rrule: number;
  until_utc: string | null;
  tags: string;
  mentions: string;
  is_private: number;
  creator_id: string;
  modified_at: string;
}

/** `"` + the first 16 hex digits of SHA-256(ics) + `"`. */
export function etagOf(ics: string): string {
  return `"${createHash('sha256').update(ics, 'utf8').digest('hex').slice(0, 16)}"`;
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function checkIfMatch(ifMatch: string | null | undefined, current: string | undefined): void {
  if (ifMatch === null || ifMatch === undefined) return;
  // A weak prefix and the `-gzip`/`-zstd` a compressing proxy (Caddy `encode`) appends inside the quotes do not change which entity is meant.
  const wanted = ifMatch.replace(/^W\//, '').replace(/-(?:gzip|zstd|br)"$/, '"');
  const ok = current !== undefined && (wanted === '*' || wanted === current);
  if (!ok) throw new DashError('conflict', 'the event changed since it was read', { etag: current ?? null });
}

/** Rows kept in a calendar's change log; a sync token older than that is invalid and the client resyncs. */
export const CHANGE_LOG_LIMIT = 10_000;

/** Drops the entries more than `limit` behind `seq`. Seqs are dense and ascend, so this is one indexed range delete. */
export function trimChanges(db: ModuleDb, calendarId: string, seq: number, limit: number = CHANGE_LOG_LIMIT): void {
  if (seq > limit) db.run('DELETE FROM m_calendar_changes WHERE calendar_id = ? AND seq <= ?', [calendarId, seq - limit]);
}

/** Appends to the calendar's change log and bumps its sync token; call inside the writing transaction. */
function logChange(
  db: ModuleDb,
  calendarId: string,
  uid: string,
  deleted: boolean,
  at: string,
  before: { shared: boolean; creatorId: string },
): void {
  db.run('UPDATE m_calendar_calendars SET sync_seq = sync_seq + 1 WHERE id = ?', [calendarId]);
  const seq = db.get<{ sync_seq: number }>('SELECT sync_seq FROM m_calendar_calendars WHERE id = ?', [calendarId])?.sync_seq;
  if (seq === undefined) throw new DashError('not_found', 'calendar not found');
  db.run('INSERT INTO m_calendar_changes (calendar_id, seq, uid, deleted, at, shared_before, creator_id) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    calendarId,
    seq,
    uid,
    deleted ? 1 : 0,
    at,
    before.shared ? 1 : 0,
    before.creatorId,
  ]);
  trimChanges(db, calendarId, seq);
}

function untilOf(ev: ResourceEvent): string | null {
  const end = ev.recurring ? seriesEnd(ev) : ev.endMs;
  return end === null ? null : iso(end);
}

/** The rows of one resource (master first), or [] when it does not exist. */
export function eventRows(db: ModuleDb, calendarId: string, uid: string): StoredEvent[] {
  return db.all<StoredEvent>(
    "SELECT * FROM m_calendar_events WHERE calendar_id = ? AND uid = ? ORDER BY recurrence_id = '' DESC, recurrence_id",
    [calendarId, uid],
  );
}

/**
 * Stores (creates or replaces) one resource. `ics` is kept exactly as received; every other column is derived from it.
 * `ifMatch` (an etag, or `*` for "must exist") makes the write conditional (DashError 'conflict' otherwise). The
 * rows, the change-log entry and the calendar's sync token move together in one transaction.
 * Throws DashError('invalid') for data that is not exactly one event resource, before anything is written.
 */
export function upsertEvent(
  db: ModuleDb,
  calendarId: string,
  ics: string,
  opts: { ifMatch?: string | null; /** The resource must not exist yet (CalDAV `If-None-Match: *`); checked inside the transaction. */ mustNotExist?: boolean; creatorId: UserId; now: Date },
): { uid: string; etag: string; created: boolean } {
  const resource = readResource(ics);
  const etag = etagOf(ics);
  const at = opts.now.toISOString();

  return db.transaction(() => {
    if (!db.get('SELECT 1 AS x FROM m_calendar_calendars WHERE id = ?', [calendarId])) {
      throw new DashError('not_found', 'calendar not found');
    }
    const existing = db.get<{ etag: string; creator_id: string; is_private: number }>(
      'SELECT etag, creator_id, is_private FROM m_calendar_events WHERE calendar_id = ? AND uid = ? ORDER BY is_private DESC LIMIT 1',
      [calendarId, resource.uid],
    );
    if (opts.mustNotExist && existing) throw new DashError('conflict', 'the event already exists', { etag: existing.etag });
    checkIfMatch(opts.ifMatch, existing?.etag);
    // The same bytes again (a re-imported feed, a client re-sending): nothing to rewrite, log or announce.
    if (existing?.etag === etag) return { uid: resource.uid, etag, created: false };

    db.run('DELETE FROM m_calendar_events WHERE calendar_id = ? AND uid = ?', [calendarId, resource.uid]);
    for (const ev of resource.events) {
      const p = ev.parsed;
      const markers = eventMarkers(p.title, p.description);
      db.run(
        `INSERT INTO m_calendar_events
           (uid, calendar_id, recurrence_id, ics, etag, summary, description, location, dtstart_utc, dtend_utc,
            all_day, tzid, has_rrule, until_utc, tags, mentions, is_private, creator_id, modified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          resource.uid,
          calendarId,
          p.recurrenceId,
          ics,
          etag,
          p.title,
          p.description,
          p.location,
          iso(ev.startMs),
          iso(ev.endMs),
          p.allDay ? 1 : 0,
          p.timeZone,
          ev.recurring ? 1 : 0,
          untilOf(ev),
          JSON.stringify(markers.tags),
          JSON.stringify(markers.mentions),
          ev.isPrivate || markers.isPrivate ? 1 : 0,
          existing?.creator_id ?? opts.creatorId,
          at,
        ],
      );
    }
    logChange(db, calendarId, resource.uid, false, at, {
      shared: existing !== undefined && existing.is_private === 0,
      creatorId: existing?.creator_id ?? opts.creatorId,
    });
    return { uid: resource.uid, etag, created: existing === undefined };
  });
}

/** Removes a resource. DashError 'not_found' when it does not exist, 'conflict' when `ifMatch` does not match. */
export function deleteEvent(
  db: ModuleDb,
  calendarId: string,
  uid: string,
  opts: { ifMatch?: string | null; now: Date },
): void {
  db.transaction(() => {
    const existing = db.get<{ etag: string; creator_id: string; is_private: number }>(
      'SELECT etag, creator_id, is_private FROM m_calendar_events WHERE calendar_id = ? AND uid = ? ORDER BY is_private DESC LIMIT 1',
      [calendarId, uid],
    );
    if (!existing) throw new DashError('not_found', 'event not found');
    checkIfMatch(opts.ifMatch, existing.etag);
    db.run('DELETE FROM m_calendar_events WHERE calendar_id = ? AND uid = ?', [calendarId, uid]);
    logChange(db, calendarId, uid, true, opts.now.toISOString(), { shared: existing.is_private === 0, creatorId: existing.creator_id });
  });
}
