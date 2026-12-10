import type { RawResponse } from '@dash/contract';
import type { StoredEvent } from '../events-repo.js';
import { cachedResource, seriesIntersects } from '../recurrence.js';
import { calendarFor, getEvent, hrefPath, listEvents, ownOnly, parsePath, type Ctx, type Target } from './paths.js';
import { propReqOf, type PropReq } from './props.js';
import { eventEntry, syncCollection } from './sync.js';
import { DavError, NS, child, childrenOf, errorResponse, multistatus, parseXml, type DavResponse, type XNode } from './xml.js';

const DAY_MS = 86_400_000;
/** Hrefs one multiget may name (RFC 4791: more is answered with 507). */
const MAX_MULTIGET_HREFS = 1000;

/** `20270105T090000Z` or `20270105` as epoch ms. */
function davTime(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(text.trim());
  if (!m) throw new DavError(400, 'bad time-range value');
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number) as [number, number, number, number, number, number];
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

const MIN_MS = -62_135_596_800_000; // 0001-01-01
const MAX_MS = Date.UTC(9999, 11, 31, 23, 59, 59);
/** A recurring series is searched this far past the window start for its first hit; further than that it counts as a match. */
const SEARCH_YEARS = 5;
const ENDLESS_MATCH_MS = 9 * 366 * DAY_MS;

interface IndexRow {
  uid: string;
  has_rrule: number;
  dtstart_utc: string;
  dtend_utc: string;
  all_day: number;
  tzid: string;
  until_utc: string | null;
}

/**
 * UIDs with a component intersecting `[from, to)` (either end may be open), decided in one pass over the stored rows.
 * Nothing is dropped for being cancelled or unreadable (DAVx5 deletes local copies the server does not return), and a
 * match is never missed for being far away: single components are compared by their stored columns, an endless series
 * simply matches an open end, and a bounded window looks for the first intersecting instance of each series.
 */
function uidsInRange(ctx: Ctx, calId: string, fromMs: number | undefined, toMs: number | undefined): Set<string> {
  const lo = fromMs === undefined ? undefined : Math.max(fromMs, MIN_MS);
  const hi = toMs === undefined ? undefined : Math.min(toMs, MAX_MS);
  const where: string[] = ['calendar_id = ?'];
  const params: string[] = [calId];
  // A day of slack: all-day and floating rows sit at midnight UTC whatever zone the viewer is in.
  if (hi !== undefined) {
    where.push('dtstart_utc < ?');
    params.push(new Date(Math.min(hi + DAY_MS, MAX_MS)).toISOString());
  }
  if (lo !== undefined) {
    where.push('(until_utc IS NULL OR until_utc > ?)');
    params.push(new Date(Math.max(lo - DAY_MS, MIN_MS)).toISOString());
  }
  const rows = ctx.db.all<IndexRow>(
    `SELECT uid, has_rrule, dtstart_utc, dtend_utc, all_day, tzid, until_utc FROM m_calendar_events WHERE ${where.join(' AND ')}`,
    params,
  );
  const hits = new Set<string>();
  const search: string[] = [];
  for (const r of rows) {
    if (hits.has(r.uid)) continue;
    const start = Date.parse(r.dtstart_utc);
    const end = Date.parse(r.dtend_utc);
    const slack = r.all_day === 1 || r.tzid === 'floating' ? DAY_MS : 0;
    const own =
      (hi === undefined || start < hi + slack) &&
      (lo === undefined || end > lo - slack || (end === start && start >= lo - slack));
    if (own || (r.has_rrule === 1 && (lo === undefined || hi === undefined))) hits.add(r.uid);
    else if (r.has_rrule === 1) {
      // An endless series meets any window of nine years or more (the longest gap of a real rule is a Feb 29 across a skipped leap year).
      if (r.until_utc === null && hi !== undefined && lo !== undefined && hi - lo >= ENDLESS_MATCH_MS) hits.add(r.uid);
      else search.push(r.uid);
    }
  }
  if (lo === undefined || hi === undefined) return hits;

  const searchTo = Math.min(hi, lo + SEARCH_YEARS * 366 * DAY_MS);
  // Zone tables are built to this year; rounding it up lets the parsed-resource cache serve different windows.
  const toYear = Math.ceil((new Date(searchTo).getUTCFullYear() + 1) / 5) * 5;
  for (const uid of new Set(search)) {
    if (hits.has(uid)) continue;
    const row = ctx.db.get<StoredEvent>("SELECT * FROM m_calendar_events WHERE calendar_id = ? AND uid = ? AND recurrence_id = ''", [calId, uid]);
    const master = row ? cachedResource(row, toYear)?.events.find((e) => e.parsed.recurrenceId === '') : undefined;
    // Unreadable: return it rather than hide it.
    const found = master ? seriesIntersects(master, lo, searchTo) : null;
    if (found === true || found === null || (found === false && hi > searchTo)) hits.add(uid);
  }
  return hits;
}

function multiget(ctx: Ctx, calId: string, access: NonNullable<ReturnType<typeof calendarFor>>, root: XNode, req: PropReq): RawResponse {
  const out: DavResponse[] = [];
  const seen = new Set<string>();
  const hrefs = childrenOf(root, NS.dav, 'href').filter((h) => {
    const key = hrefPath(h.text) ?? h.text.trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (hrefs.length > MAX_MULTIGET_HREFS) return errorResponse(507, NS.dav, 'number-of-matches-within-limits');
  for (const h of hrefs) {
    const path = hrefPath(h.text);
    const t = path === null ? null : parsePath(path);
    const event = t?.kind === 'event' && t.handle === ctx.handle && t.calId === calId ? getEvent(ctx, calId, t.uid) : null;
    out.push(event ? eventEntry(ctx, access, event, req) : { href: h.text.trim(), status: 404 });
  }
  return multistatus(out);
}

function query(ctx: Ctx, calId: string, access: NonNullable<ReturnType<typeof calendarFor>>, root: XNode, req: PropReq): RawResponse {
  // Only a time-range that is a direct child of the VEVENT comp-filter narrows the result; every other filter returns
  // all events and the client filters locally.
  const compFilter = (n: XNode | undefined, name: string): XNode | undefined =>
    n ? childrenOf(n, NS.caldav, 'comp-filter').find((c) => (c.attrs['name'] ?? '').toUpperCase() === name) : undefined;
  const vevent = compFilter(compFilter(child(root, NS.caldav, 'filter'), 'VCALENDAR'), 'VEVENT');
  const timeRange = vevent ? child(vevent, NS.caldav, 'time-range') : undefined;
  const wantsData = req.kind === 'list' && req.props.some((p) => p.ns === NS.caldav && p.name === 'calendar-data');
  let events = listEvents(ctx, calId, wantsData);
  if (timeRange) {
    const from = davTime(timeRange.attrs['start']);
    const to = davTime(timeRange.attrs['end']);
    if (from !== undefined || to !== undefined) {
      const hits = uidsInRange(ctx, calId, from, to);
      events = events.filter((e) => hits.has(e.uid));
    }
  }
  return multistatus(events.map((e) => eventEntry(ctx, access, e, req)));
}

export function report(ctx: Ctx, target: Target, body: Buffer): RawResponse {
  if (target.kind !== 'calendar') {
    if ('handle' in target) ownOnly(ctx, target.handle);
    return errorResponse(403, NS.dav, 'supported-report');
  }
  ownOnly(ctx, target.handle);
  const access = calendarFor(ctx, target.calId);
  if (!access) throw new DavError(404, 'not found');
  const root = parseXml(body);
  const req = root.name === 'sync-collection' ? undefined : propReqOf(child(root, NS.dav, 'prop'));
  if (root.ns === NS.caldav && root.name === 'calendar-multiget' && req) return multiget(ctx, target.calId, access, root, req);
  if (root.ns === NS.caldav && root.name === 'calendar-query' && req) return query(ctx, target.calId, access, root, req);
  if (root.ns === NS.dav && root.name === 'sync-collection') return syncCollection(ctx, access, root);
  return errorResponse(403, NS.dav, 'supported-report');
}
