import { homeHref, principalHref, type Ctx, type EventEntry } from './paths.js';
import type { CalendarAccess } from './paths.js';
import { NS, esc, el, type PropEntry, type XNode } from './xml.js';

/** What the client asked for: named properties, every property, or just their names. */
export type PropReq = { kind: 'all' } | { kind: 'names' } | { kind: 'list'; props: Array<{ ns: string; name: string }> };

export function propReqOf(prop: XNode | undefined): PropReq {
  if (!prop) return { kind: 'all' };
  return { kind: 'list', props: prop.children.map((c) => ({ ns: c.ns, name: c.name })) };
}

export type PropTarget =
  | { kind: 'root' }
  | { kind: 'principals' }
  | { kind: 'principal'; handle: string; name: string }
  | { kind: 'calendars' }
  | { kind: 'home'; handle: string }
  | { kind: 'calendar'; handle: string; access: CalendarAccess }
  | { kind: 'event'; handle: string; calId: string; access: CalendarAccess; event: EventEntry };

const key = (ns: string, name: string): string => `${ns} ${name}`;
const D = NS.dav;
const C = NS.caldav;

const href = (h: string): string => el(D, 'href', esc(h));
const collection = (...extra: string[]): string => el(D, 'collection') + extra.join('');

/** `<owner>` is the owner's principal; unknown owners (a removed user) are left out. */
function ownerOf(ctx: Ctx, ownerId: string): string | null {
  const u = ctx.users.find((x) => x.id === ownerId);
  return u ? href(principalHref(u.handle)) : null;
}

function privileges(writable: boolean): string {
  const p = (name: string): string => el(D, 'privilege', el(D, name));
  return p('read') + p('read-current-user-privilege-set') + (writable ? p('write') + p('write-content') + p('bind') + p('unbind') : '');
}

/** `#rrggbb` as Apple's `#RRGGBBAA`. */
const appleColor = (c: string): string => `${c.toUpperCase()}FF`;

/** The sync token and ctag of a calendar: one opaque URI that moves with `sync_seq`. */
export const syncToken = (calId: string, seq: number): string => `https://dashboard.invalid/${encodeURIComponent(calId)}/sync/${seq}`;

const REPORTS = ['calendar-multiget', 'calendar-query', 'sync-collection'] as const;
function supportedReports(): string {
  return REPORTS.map((r) => el(D, 'supported-report', el(D, 'report', el(r === 'sync-collection' ? D : C, r)))).join('');
}

/** Property values of one resource, keyed `ns name`; the value is escaped XML. */
export function valuesOf(ctx: Ctx, t: PropTarget): Map<string, string> {
  const v = new Map<string, string>();
  const set = (ns: string, name: string, xml: string): void => void v.set(key(ns, name), xml);
  const myPrincipal = href(principalHref(ctx.handle));

  switch (t.kind) {
    case 'root':
      set(D, 'resourcetype', collection());
      set(D, 'displayname', esc('Dashboard'));
      set(D, 'current-user-principal', myPrincipal);
      set(D, 'principal-URL', myPrincipal);
      break;
    case 'principals':
    case 'calendars':
      set(D, 'resourcetype', collection());
      set(D, 'displayname', esc(t.kind));
      set(D, 'current-user-principal', myPrincipal);
      break;
    case 'principal':
      set(D, 'resourcetype', collection(el(D, 'principal')));
      set(D, 'displayname', esc(t.name));
      set(D, 'current-user-principal', myPrincipal);
      set(D, 'principal-URL', href(principalHref(t.handle)));
      set(C, 'calendar-home-set', href(homeHref(t.handle)));
      break;
    case 'home':
      set(D, 'resourcetype', collection());
      set(D, 'displayname', esc(t.handle));
      set(D, 'current-user-principal', myPrincipal);
      set(D, 'owner', myPrincipal);
      set(D, 'current-user-privilege-set', privileges(false));
      break;
    case 'calendar': {
      const { cal, writable } = t.access;
      set(D, 'resourcetype', collection(el(C, 'calendar')));
      set(D, 'displayname', esc(cal.name));
      set(D, 'current-user-principal', myPrincipal);
      const owner = ownerOf(ctx, cal.owner_id);
      if (owner) set(D, 'owner', owner);
      set(NS.apple, 'calendar-color', esc(appleColor(cal.color)));
      set(C, 'supported-calendar-component-set', `<C:comp name="VEVENT"/>`);
      set(NS.cs, 'getctag', esc(syncToken(cal.id, cal.sync_seq)));
      set(D, 'sync-token', esc(syncToken(cal.id, cal.sync_seq)));
      set(D, 'current-user-privilege-set', privileges(writable));
      set(D, 'supported-report-set', supportedReports());
      break;
    }
    case 'event': {
      set(D, 'resourcetype', '');
      set(D, 'getetag', esc(t.event.etag));
      set(D, 'getcontenttype', esc('text/calendar; charset=utf-8; component=vevent'));
      set(D, 'current-user-privilege-set', privileges(t.access.writable));
      const evOwner = ownerOf(ctx, t.access.cal.owner_id);
      if (evOwner) set(D, 'owner', evOwner);
      if (t.event.ics !== undefined) set(C, 'calendar-data', esc(t.event.ics));
      break;
    }
  }
  return v;
}

const NOT_IN_ALLPROP = new Set([key(C, 'calendar-data')]);

/** The propstat groups for one resource: found properties as 200, the rest as 404 (names only). */
export function propstatsFor(values: Map<string, string>, req: PropReq): Array<{ status: number; props: PropEntry[] }> {
  const found: PropEntry[] = [];
  const missing: PropEntry[] = [];
  const split = (k: string): { ns: string; name: string } => {
    const i = k.indexOf(' ');
    return { ns: k.slice(0, i), name: k.slice(i + 1) };
  };
  if (req.kind === 'list') {
    for (const p of req.props) {
      const xml = values.get(key(p.ns, p.name));
      (xml === undefined ? missing : found).push({ ns: p.ns, name: p.name, xml: xml ?? '' });
    }
  } else {
    for (const [k, xml] of values) {
      if (NOT_IN_ALLPROP.has(k)) continue;
      found.push({ ...split(k), xml: req.kind === 'names' ? '' : xml });
    }
  }
  return [
    { status: 200, props: found },
    { status: 404, props: missing },
  ];
}
