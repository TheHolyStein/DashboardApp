import { DashError, type RawResponse, type RouteRequest } from '@dash/contract';
import { parsePath, type Ctx, type DavDeps } from './paths.js';
import { propfind } from './propfind.js';
import { report } from './report.js';
import { resource } from './resource.js';
import { DavError, errorResponse } from './xml.js';

export interface DavRequest {
  method: string;
  /** Percent-encoded path as received, without the query. */
  path: string;
  headers: Record<string, string>;
  rawBody: Buffer;
  /** Null when the caller did not authenticate (the core normally answers that itself). */
  user: RouteRequest['user'] | null;
  level: 'view' | 'edit';
}

export { type DavDeps };

const ALLOW = 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT';
const WELL_KNOWN = /^\/\.well-known\/caldav(?:\/.*)?$/;

const text = (status: number, body: string, headers: Record<string, string> = {}): RawResponse => ({
  status,
  headers: { 'Content-Type': 'text/plain; charset=utf-8', ...headers },
  body,
});

export const unauthorized = (): RawResponse =>
  text(401, 'authentication required', { 'WWW-Authenticate': 'Basic realm="dashboard", charset="UTF-8"' });

const CODE_STATUS: Record<string, number> = { not_found: 404, forbidden: 403, conflict: 412, invalid: 400, unauthenticated: 401 };

export async function handleDav(req: DavRequest, deps: DavDeps): Promise<RawResponse> {
  try {
    // The well-known URL redirects for every method (Caddy does it in production; this is the fallback).
    if (WELL_KNOWN.test(req.path)) return { status: 301, headers: { Location: '/dav/' } };
    if (!req.user) return unauthorized();
    const method = req.method.toUpperCase();
    if (method === 'OPTIONS') return { status: 200, headers: { DAV: '1, 3, calendar-access', Allow: ALLOW, 'Content-Length': '0' } };

    const users = await deps.host.users();
    const me = users.find((u) => u.id === req.user?.id);
    if (!me) throw new DavError(403, 'unknown user');
    const ctx: Ctx = {
      ...deps,
      db: deps.host.store.db,
      userId: me.id,
      level: req.level,
      handle: me.handle,
      timeZone: me.timeZone,
      users: users.map((u) => ({ id: u.id, name: u.name, handle: u.handle })),
    };
    const target = parsePath(req.path);
    if (!target) throw new DavError(404, 'not found');
    const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k.toLowerCase(), v]));
    switch (method) {
      case 'PROPFIND':
        return propfind(ctx, target, (headers['depth'] ?? '0').trim().toLowerCase(), req.rawBody);
      case 'REPORT':
        return report(ctx, target, req.rawBody);
      case 'GET':
      case 'HEAD':
      case 'PUT':
      case 'DELETE':
        return await resource(ctx, target, method, headers, req.rawBody);
      default:
        return text(405, 'method not allowed', { Allow: ALLOW });
    }
  } catch (err) {
    if (err instanceof DavError) {
      return err.precondition ? errorResponse(err.status, err.precondition.ns, err.precondition.name) : text(err.status, err.message);
    }
    if (err instanceof DashError) return text(CODE_STATUS[err.code] ?? 500, err.message);
    deps.host.log.error('calendar: CalDAV request failed', { method: req.method, path: req.path, err: err instanceof Error ? err.message : String(err) });
    return text(500, 'internal error');
  }
}
