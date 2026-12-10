import { readFileSync } from 'node:fs';
import type { RawResponse, RouteRequest } from '@dash/contract';
import type { MockHost, MockRouter } from '@dash/module-kit/testing';
import server from '../../server/index.js';
import { NS, child, childrenOf, parseXml, type XNode } from '../../server/caldav/xml.js';
import { personal, setup } from '../api-helpers.js';

export { NS };

type RawHandler = (req: RouteRequest & { method: string; path: string; rawBody: Buffer }) => Promise<RawResponse>;

export interface Dav {
  host: MockHost;
  router: MockRouter;
  /** The module's real raw handler (the one mounted at /dav), called as the core would. */
  call: (userId: string | null, method: string, path: string, opts?: { headers?: Record<string, string>; body?: string | Buffer; level?: 'view' | 'edit' }) => Promise<RawResponse>;
}

export const USER_NAMES: Record<string, string> = { u1: 'Dana', u2: 'Eli', u3: 'Fay' };

export async function davSetup(): Promise<Dav> {
  const { host, router } = await setup();
  const raw = new Map<string, RawHandler>();
  const noop = (): void => undefined;
  server.routes?.({ get: noop, post: noop, put: noop, patch: noop, delete: noop, raw: (prefix, h) => void raw.set(prefix, h) }, host);
  return {
    host,
    router,
    call: (userId, method, path, opts = {}) => {
      const prefix = path.startsWith('/.well-known/caldav') ? '/.well-known/caldav' : '/dav';
      const h = raw.get(prefix);
      if (!h) throw new Error(`no raw handler for ${prefix}`);
      const body = typeof opts.body === 'string' ? Buffer.from(opts.body, 'utf8') : (opts.body ?? Buffer.alloc(0));
      return h({
        // The core passes a user for authenticated requests; null stands for a failed Basic login in these tests.
        user: userId === null ? (null as never) : { id: userId, name: USER_NAMES[userId] ?? userId, role: 'member' },
        level: opts.level ?? 'edit',
        params: {},
        query: {},
        body,
        headers: opts.headers ?? {},
        instance: null,
        raw: null,
        method,
        path,
        rawBody: body,
      });
    },
  };
}

export { personal };

export const fixtureXml = (name: string): string => readFileSync(`${import.meta.dirname}/fixtures/${name}.xml`, 'utf8');

export const bodyOf = (res: RawResponse): string => (typeof res.body === 'string' ? res.body : (res.body?.toString('utf8') ?? ''));

export interface MsResponse {
  href: string;
  status: number | null;
  /** Properties by `ns name`, from every propstat, with the propstat's status. */
  props: Map<string, { status: number; node: XNode }>;
}

const statusOf = (n: XNode | undefined): number | null => {
  const m = n ? /\s(\d{3})\b/.exec(n.text) : null;
  return m ? Number(m[1]) : null;
};

/** Reads a 207 body. */
export function multistatus(res: RawResponse): MsResponse[] {
  if (res.status !== 207) throw new Error(`expected 207, got ${res.status}: ${bodyOf(res)}`);
  const root = parseXml(Buffer.from(bodyOf(res)));
  return childrenOf(root, NS.dav, 'response').map((r) => {
    const props = new Map<string, { status: number; node: XNode }>();
    for (const ps of childrenOf(r, NS.dav, 'propstat')) {
      const status = statusOf(child(ps, NS.dav, 'status')) ?? 0;
      for (const p of child(ps, NS.dav, 'prop')?.children ?? []) props.set(`${p.ns} ${p.name}`, { status, node: p });
    }
    return { href: child(r, NS.dav, 'href')?.text ?? '', status: statusOf(child(r, NS.dav, 'status')), props };
  });
}

export const hrefOf = (n: XNode | undefined): string | undefined => child(n ?? { ns: '', name: '', attrs: {}, text: '', children: [] }, NS.dav, 'href')?.text;

export const propfindBody = (...props: string[]): string =>
  `<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav" xmlns:CS="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/"><D:prop>${props.map((p) => `<${p}/>`).join('')}</D:prop></D:propfind>`;

/** A one-event VCALENDAR as a phone would send it. */
export const vevent = (uid: string, summary = 'Phone event', start = '20270105T090000Z', end = '20270105T100000Z', extra: string[] = []): string =>
  ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Test//EN', 'BEGIN:VEVENT', `UID:${uid}`, 'DTSTAMP:20270101T000000Z', `DTSTART:${start}`, `DTEND:${end}`, `SUMMARY:${summary}`, ...extra, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');

export const eventPath = (handle: string, cal: string, uid: string): string => `/dav/calendars/${handle}/${cal}/${encodeURIComponent(uid)}.ics`;
