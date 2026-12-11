import type { RawResponse } from '@dash/contract';
import { eventHref, getEvent, listEvents, type CalendarAccess, type Ctx, type EventEntry } from './paths.js';
import { propReqOf, propstatsFor, syncToken, valuesOf, type PropReq } from './props.js';
import { NS, child, errorResponse, esc, multistatus, type DavResponse, type XNode } from './xml.js';

const TOKEN = /^https:\/\/dashboard\.invalid\/([^/]+)\/sync\/(\d+)$/;

/** The sequence number a token names for this calendar, or null when it is not one of ours for it. */
function seqOf(token: string, calId: string): number | null {
  const m = TOKEN.exec(token);
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[1] ?? '');
  } catch {
    return null;
  }
  const seq = Number(m[2]);
  return id === calId && Number.isSafeInteger(seq) ? seq : null;
}

const invalidToken = (): RawResponse => errorResponse(403, NS.dav, 'valid-sync-token');

/** One resource's 200 entry. */
export function eventEntry(ctx: Ctx, access: CalendarAccess, event: EventEntry, req: PropReq): DavResponse {
  return {
    href: eventHref(ctx.handle, access.cal.id, event.uid),
    propstats: propstatsFor(valuesOf(ctx, { kind: 'event', handle: ctx.handle, calId: access.cal.id, access, event }), req),
  };
}

/** RFC 6578 sync-collection: what changed since the client's token, as this user may see it. */
export function syncCollection(ctx: Ctx, access: CalendarAccess, root: XNode): RawResponse {
  const calId = access.cal.id;
  const wanted = child(root, NS.dav, 'sync-token')?.text.trim() ?? '';
  const propNode = child(root, NS.dav, 'prop');
  const req: PropReq = propNode ? propReqOf(propNode) : { kind: 'list', props: [{ ns: NS.dav, name: 'getetag' }] };
  const wantsData = req.kind === 'list' && req.props.some((p) => p.ns === NS.caldav && p.name === 'calendar-data');
  // Read the head inside one synchronous stretch: the token and the entries come from the same state.
  const head = ctx.db.get<{ sync_seq: number }>('SELECT sync_seq FROM m_calendar_calendars WHERE id = ?', [calId]);
  const current = head?.sync_seq ?? access.cal.sync_seq;
  const out: DavResponse[] = [];

  if (wanted === '') {
    for (const e of listEvents(ctx, calId, wantsData)) out.push(eventEntry(ctx, access, e, req));
  } else {
    const since = seqOf(wanted, calId);
    if (since === null || since > current) return invalidToken();
    if (since < current) {
      // The log must still hold every entry after the token; the trim keeps the newest rows only.
      const oldest = ctx.db.get<{ seq: number | null }>('SELECT MIN(seq) AS seq FROM m_calendar_changes WHERE calendar_id = ?', [calId])?.seq ?? null;
      if (oldest === null || oldest > since + 1) return invalidToken();
      const changed = ctx.db.all<{ uid: string; shared: number; mine: number }>(
        `SELECT uid, MAX(shared_before) AS shared, MAX(creator_id = ?) AS mine
           FROM m_calendar_changes WHERE calendar_id = ? AND seq > ? GROUP BY uid ORDER BY MAX(seq)`,
        [ctx.userId, calId, since],
      );
      for (const c of changed) {
        const event = getEvent(ctx, calId, c.uid);
        if (event) {
          if (!wantsData) delete event.ics;
          out.push(eventEntry(ctx, access, event, req));
        } else if (c.shared === 1 || c.mine === 1) {
          // Gone, or private to someone else by now: the client must drop it. A resource this user never could
          // have had (private from the start) is not mentioned at all.
          out.push({ href: eventHref(ctx.handle, calId, c.uid), status: 404 });
        }
      }
    }
  }
  return multistatus(out, `<D:sync-token>${esc(syncToken(calId, current))}</D:sync-token>`);
}
