import type { RawResponse } from '@dash/contract';
import { ensurePersonal, visibleCalendars } from '../calendars.js';
import {
  calendarFor,
  calendarHref,
  eventHref,
  getEvent,
  homeHref,
  listEvents,
  ownOnly,
  principalHref,
  type Ctx,
  type Target,
} from './paths.js';
import { propReqOf, propstatsFor, valuesOf, type PropReq, type PropTarget } from './props.js';
import { DavError, NS, child, errorResponse, multistatus, parseXml, type DavResponse } from './xml.js';

function requestOf(body: Buffer): PropReq {
  if (body.length === 0) return { kind: 'all' };
  const root = parseXml(body);
  if (root.ns !== NS.dav || root.name !== 'propfind') throw new DavError(400, 'expected a propfind request');
  if (child(root, NS.dav, 'propname')) return { kind: 'names' };
  if (child(root, NS.dav, 'allprop')) return { kind: 'all' };
  const prop = child(root, NS.dav, 'prop');
  if (!prop) throw new DavError(400, 'propfind needs prop, allprop or propname');
  return propReqOf(prop);
}

function entry(ctx: Ctx, href: string, t: PropTarget, req: PropReq): DavResponse {
  return { href, propstats: propstatsFor(valuesOf(ctx, t), req) };
}

/** Depth 0 or 1 PROPFIND. Anything outside the caller's own principal, home and calendars is "not found". */
export function propfind(ctx: Ctx, target: Target, depth: string, body: Buffer): RawResponse {
  if (depth === 'infinity') return errorResponse(403, NS.dav, 'propfind-finite-depth');
  if (depth !== '0' && depth !== '1') throw new DavError(400, 'bad Depth header');
  const req = requestOf(body);
  const deep = depth === '1';
  const out: DavResponse[] = [];

  switch (target.kind) {
    case 'root':
      out.push(entry(ctx, '/dav/', { kind: 'root' }, req));
      break;
    case 'principals':
      out.push(entry(ctx, '/dav/principals/', { kind: 'principals' }, req));
      if (deep) out.push(entry(ctx, principalHref(ctx.handle), { kind: 'principal', handle: ctx.handle, name: ctx.users.find((u) => u.id === ctx.userId)?.name ?? ctx.handle }, req));
      break;
    case 'principal': {
      ownOnly(ctx, target.handle);
      const name = ctx.users.find((u) => u.id === ctx.userId)?.name ?? ctx.handle;
      out.push(entry(ctx, principalHref(ctx.handle), { kind: 'principal', handle: ctx.handle, name }, req));
      break;
    }
    case 'calendars':
      out.push(entry(ctx, '/dav/calendars/', { kind: 'calendars' }, req));
      if (deep) out.push(entry(ctx, homeHref(ctx.handle), { kind: 'home', handle: ctx.handle }, req));
      break;
    case 'home': {
      ownOnly(ctx, target.handle);
      ensurePersonal(ctx.db, ctx.userId, ctx.host.now());
      out.push(entry(ctx, homeHref(ctx.handle), { kind: 'home', handle: ctx.handle }, req));
      if (deep) {
        for (const cal of visibleCalendars(ctx.db, ctx.userId)) {
          const access = calendarFor(ctx, cal.id);
          if (access) out.push(entry(ctx, calendarHref(ctx.handle, cal.id), { kind: 'calendar', handle: ctx.handle, access }, req));
        }
      }
      break;
    }
    case 'calendar': {
      ownOnly(ctx, target.handle);
      const access = calendarFor(ctx, target.calId);
      if (!access) throw new DavError(404, 'not found');
      out.push(entry(ctx, calendarHref(ctx.handle, target.calId), { kind: 'calendar', handle: ctx.handle, access }, req));
      if (deep) {
        const wantsData = req.kind === 'list' && req.props.some((p) => p.ns === NS.caldav && p.name === 'calendar-data');
        for (const event of listEvents(ctx, target.calId, wantsData)) {
          out.push(entry(ctx, eventHref(ctx.handle, target.calId, event.uid), { kind: 'event', handle: ctx.handle, calId: target.calId, access, event }, req));
        }
      }
      break;
    }
    case 'event': {
      ownOnly(ctx, target.handle);
      const access = calendarFor(ctx, target.calId);
      const event = access ? getEvent(ctx, target.calId, target.uid) : null;
      if (!access || !event) throw new DavError(404, 'not found');
      out.push(entry(ctx, eventHref(ctx.handle, target.calId, target.uid), { kind: 'event', handle: ctx.handle, calId: target.calId, access, event }, req));
      break;
    }
  }
  return multistatus(out);
}
