import type { RawResponse } from '@dash/contract';
import { rowsInRange } from '../dto.js';
import { MAX_RANGE_DAYS, expand } from '../recurrence.js';
import { calendarFor, getEvent, hrefPath, listEvents, ownOnly, parsePath, type Ctx, type Target } from './paths.js';
import { propReqOf, type PropReq } from './props.js';
import { eventEntry, syncCollection } from './sync.js';
import { DavError, NS, child, childrenOf, errorResponse, multistatus, parseXml, type DavResponse, type XNode } from './xml.js';

const DAY_MS = 86_400_000;
/** Open-ended ranges are read this far (clients that leave one side open want "everything" within reason). */
const OPEN_RANGE_DAYS = 3650;
const MAX_OCCURRENCES_PER_CHUNK = 50_000;

/** `20270105T090000Z` or `20270105` as epoch ms. */
function davTime(text: string | undefined): number | undefined {
  if (text === undefined) return undefined;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(text.trim());
  if (!m) throw new DavError(400, 'bad time-range value');
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4] ?? '0', m[5] ?? '0', m[6] ?? '0'].map(Number) as [number, number, number, number, number, number];
  return Date.UTC(y, mo - 1, d, h, mi, s);
}

function findAll(n: XNode, ns: string, name: string): XNode[] {
  return [...childrenOf(n, ns, name), ...n.children.flatMap((c) => findAll(c, ns, name))];
}

/** UIDs with at least one occurrence (master or overridden instance) intersecting `[from, to)`. */
function uidsInRange(ctx: Ctx, calId: string, fromMs: number | undefined, toMs: number | undefined): Set<string> {
  const to0 = toMs ?? (fromMs ?? 0) + OPEN_RANGE_DAYS * DAY_MS;
  const from0 = fromMs ?? to0 - OPEN_RANGE_DAYS * DAY_MS;
  const uids = new Set<string>();
  // expand() caps a window at MAX_RANGE_DAYS, so a longer range is read in pieces.
  for (let from = from0; from < to0; from += MAX_RANGE_DAYS * DAY_MS) {
    const to = Math.min(to0, from + MAX_RANGE_DAYS * DAY_MS);
    const rows = rowsInRange(ctx.db, [calId], new Date(from), new Date(to));
    for (const o of expand(rows, new Date(from), new Date(to), MAX_OCCURRENCES_PER_CHUNK, { truncated: false, timeZone: ctx.timeZone })) uids.add(o.uid);
  }
  return uids;
}

function multiget(ctx: Ctx, calId: string, access: NonNullable<ReturnType<typeof calendarFor>>, root: XNode, req: PropReq): RawResponse {
  const out: DavResponse[] = [];
  for (const h of childrenOf(root, NS.dav, 'href')) {
    const path = hrefPath(h.text);
    const t = path === null ? null : parsePath(path);
    const event = t?.kind === 'event' && t.handle === ctx.handle && t.calId === calId ? getEvent(ctx, calId, t.uid) : null;
    out.push(event ? eventEntry(ctx, access, event, req) : { href: h.text.trim(), status: 404 });
  }
  return multistatus(out);
}

function query(ctx: Ctx, calId: string, access: NonNullable<ReturnType<typeof calendarFor>>, root: XNode, req: PropReq): RawResponse {
  // Only a VEVENT time-range narrows the result; every other filter returns all events and the client filters locally.
  const range = findAll(child(root, NS.caldav, 'filter') ?? root, NS.caldav, 'time-range')[0];
  const wantsData = req.kind === 'list' && req.props.some((p) => p.ns === NS.caldav && p.name === 'calendar-data');
  let events = listEvents(ctx, calId, wantsData);
  if (range) {
    const from = davTime(range.attrs['start']);
    const to = davTime(range.attrs['end']);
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
