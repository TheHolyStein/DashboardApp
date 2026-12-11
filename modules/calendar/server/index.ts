import { z } from 'zod';
import { DashError, type HostServices, type RawResponse, type UserId } from '@dash/contract';
import { defineServer } from '@dash/module-kit';
import manifest from '../manifest.js';
import {
  accessLevel,
  assertOwner,
  createCalendar,
  deleteCalendar,
  ensurePersonal,
  share,
  sharesOf,
  updateCalendar,
  visibleCalendars,
  type Access,
  type CalendarRow,
  type ShareLevel,
} from './calendars.js';
import { handleDav } from './caldav/router.js';
import { CHORES_ID, CHORES_NAME, choresEnabled, recordSummary } from './chores.js';
import { reconcile } from './derive.js';
import { announce, createViews, fireReminders, publishViews, type Views } from './reminders.js';
import { migrations } from './migrations.js';
import { registerEventRoutes, type AfterWrite, type EventChange } from './routes-events.js';
import {
  NewSubscription,
  createSubscription,
  deleteSubscription,
  refreshSubscription,
  subscriptionCalendars,
} from './subscriptions.js';

const Color = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be #rrggbb');
const Name = z.string().trim().min(1).max(80);
const NewCalendar = z.object({ name: Name, color: Color });
const PatchCalendar = z.object({ name: Name.optional(), color: Color.optional() });
const DatedQuery = z.object({ from: z.string().min(1), to: z.string().min(1) });
const Shares = z.object({
  shares: z.array(z.object({ userId: z.string().min(1), level: z.enum(['view', 'edit']) })).max(100),
});

export interface CalendarDto {
  id: string;
  name: string;
  color: string;
  kind: 'local' | 'subscription';
  sourceUrl: string | null;
  ownerId: string;
  access: Exclude<Access, 'none'>;
  /** Only the owner sees who a calendar is shared with. */
  shares: Array<{ userId: string; level: ShareLevel }> | null;
}

export function toCalendarDto(host: HostServices, row: CalendarRow, userId: UserId): CalendarDto {
  const access = accessLevel(host.store.db, row.id, userId);
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    kind: row.kind,
    sourceUrl: row.source_url,
    ownerId: row.owner_id,
    access: access === 'none' ? 'view' : access,
    shares: access === 'owner' ? sharesOf(host.store.db, row.id) : null,
  };
}

function createServer() {
  /** More changes than this are reconciled as a whole (one scan beats thousands of single-event diffs). */
  const TARGETED_MAX = 200;
  const targeted = (changes: EventChange[]): { calendarId: string; uid: string }[] | undefined =>
    changes.length > 0 && changes.length <= TARGETED_MAX ? changes.map((c) => ({ calendarId: c.calendarId, uid: c.uid })) : undefined;

  /**
   * After a committed event write: publish, then re-derive the changed events and refresh snapshots (failures logged,
   * not thrown). The web API awaits this so its own change is derived when it answers.
   */
  const afterWrite: AfterWrite = async (host, changes) => {
    try {
      for (const c of changes) host.bus.publish('calendar.event.changed', c);
      await refresh(host, targeted(changes));
    } catch (err) {
      host.log.error('calendar: refresh after a write failed', { err: String(err) });
    }
  };

  // CalDAV writes (a phone syncing a burst of events) only mark what changed; one reconcile covers the burst. It runs
  // from a timer, so the reply is on its way first, after a quiet period (or at the latest after the max wait), and
  // never more than one run is queued behind the running one.
  const DEBOUNCE_MS = 500;
  const MAX_WAIT_MS = 5000;
  const dirty = new Map<string, EventChange>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let maxWaitTimer: ReturnType<typeof setTimeout> | null = null;
  let flushing = false;
  let latestHost: HostServices | null = null;
  const clearTimers = (): void => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (maxWaitTimer) clearTimeout(maxWaitTimer);
    debounceTimer = maxWaitTimer = null;
  };
  const flush = (): void => {
    clearTimers();
    const host = latestHost;
    if (!host || flushing || dirty.size === 0) return; // a finished run starts the next one itself
    const batch = [...dirty.values()];
    const seen = generation;
    dirty.clear();
    flushing = true;
    refresh(host, targeted(batch))
      .then(() => clearStored(host, seen))
      .catch((err: unknown) => host.log.error('calendar: refresh after a write failed', { err: String(err) }))
      .finally(() => {
        flushing = false;
        if (dirty.size > 0) debounceTimer = setTimeout(flush, 0);
      });
  };
  // The marks above live in memory; this key survives a restart, so a stop inside the window does not leave the
  // derived items waiting for the next full derive job. `generation` tells a finished run whether newer marks arrived.
  const PENDING_KEY = 'reconcilePending';
  let generation = 0;
  // The host whose store holds the marker right now (null: none), so a set is written once per pending period.
  let pendingStored: HostServices | null = null;
  const markStored = (host: HostServices): void => {
    generation++;
    if (pendingStored === host) return;
    pendingStored = host;
    host.store.set(PENDING_KEY, true).catch(() => {
      if (pendingStored === host) pendingStored = null;
    });
  };
  const clearStored = (host: HostServices, seen: number): void => {
    if (seen !== generation) return;
    if (pendingStored === host) pendingStored = null;
    host.store.delete(PENDING_KEY).catch(() => undefined);
  };
  let startTimer: ReturnType<typeof setTimeout> | null = null;
  const deferredAfterWrite: AfterWrite = (host, changes) => {
    latestHost = host;
    markStored(host);
    for (const c of changes) {
      host.bus.publish('calendar.event.changed', c);
      dirty.set(`${c.calendarId}\u0000${c.uid}`, c);
    }
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(flush, DEBOUNCE_MS);
    maxWaitTimer ??= setTimeout(flush, MAX_WAIT_MS);
    return Promise.resolve();
  };
  // Derive runs one at a time (the job and post-write hooks would otherwise diff against each other's half-done work).
  let chain: Promise<void> = Promise.resolve();
  const serial = (fn: () => Promise<void>): Promise<void> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };
  let views: Views | null = null;
  const viewsOf = (): Views => {
    if (!views) throw new Error('calendar: setup has not run');
    return views;
  };
  const refresh = (host: HostServices, only?: { calendarId: string; uid: string }[]): Promise<void> =>
    serial(async () => {
      await reconcile(host, host.now(), only ? { only } : {});
      await publishViews(host, viewsOf(), host.now());
    });

  return defineServer({
    manifest,
    migrations,
    async setup(host) {
      views = createViews(host);
      // Writes that were marked but not yet reconciled when the server last stopped: one full run, right after start.
      const pending = await host.store.get<boolean>(PENDING_KEY).catch((err: unknown) => {
        // an unreadable marker must not stop the module; the next derive job reconciles anyway
        host.log.error('calendar: could not read the pending-reconcile marker', { err: String(err) });
        return undefined;
      });
      if (pending === true) {
        pendingStored = host;
        const seen = generation;
        startTimer = setTimeout(() => {
          startTimer = null;
          refresh(host)
            .then(() => clearStored(host, seen))
            .catch((err: unknown) => host.log.error('calendar: refresh after start failed', { err: String(err) }));
        }, 0);
      }
    },
    teardown() {
      clearTimers();
      if (startTimer) clearTimeout(startTimer);
      startTimer = null;
      pendingStored = null;
      dirty.clear();
      views = null;
    },
    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') viewsOf().pusher.forget(instance.id);
      else await serial(() => publishViews(host, viewsOf(), host.now()));
    },
    jobs: {
      // Due reminders, event.upcoming / event.started, day summaries and tile snapshots.
      reminders: ({ host }) =>
        serial(async () => {
          const now = host.now();
          await fireReminders(host, now);
          await announce(host, viewsOf(), now);
          await publishViews(host, viewsOf(), now);
        }),
      // Derived items (todo.create.request, pin.request, countdown.request, reminders).
      derive: ({ host }) => refresh(host),
      // Read-only subscriptions: fetched one after another (they share host.http's limits), imported atomically each.
      subscriptions: async ({ host, signal }) => {
        const changes = [];
        for (const cal of subscriptionCalendars(host.store.db)) {
          if (signal.aborted) return;
          changes.push(...(await refreshSubscription(host, cal, signal)));
        }
        if (changes.length > 0) await afterWrite(host, changes);
      },
    },
    on: {
      // Another module's dated items changed: tell open pages to refetch (the page data carries no items itself).
      'query.changed': (payload, host) => {
        if (payload.name === 'dated.items') host.push(null, { datedChangedAt: host.now().getTime() });
        return Promise.resolve();
      },
      'todo.day.summary': (payload, host) => {
        recordSummary(host.store.db, host.now(), payload);
        return Promise.resolve();
      },
    },
    routes(r, host) {
      const db = host.store.db;
      // CalDAV: the core mounts these prefixes (manifest.rootMounts) and authenticates with an app password.
      const dav = (req: Parameters<Parameters<typeof r.raw>[1]>[0]): Promise<RawResponse> =>
        handleDav({ method: req.method, path: req.path, headers: req.headers, rawBody: req.rawBody, user: req.user, level: req.level }, { host, afterWrite: deferredAfterWrite });
      r.raw('/dav', dav);
      r.raw('/.well-known/caldav', dav);

      registerEventRoutes(r, host, afterWrite);

      // Todos and planned meals of the other modules, as this user may see them (providers answer on their behalf).
      r.get('/dated', { level: 'view', query: DatedQuery }, (req) => host.query('dated.items', { from: req.query.from, to: req.query.to }, { as: req.user.id }));

      r.post('/subscriptions', { level: 'edit', body: NewSubscription }, async (req) => {
        ensurePersonal(db, req.user.id, host.now());
        const row = createSubscription(db, req.user.id, req.body, host.now());
        // First import right away; a failure is reported to the owner and retried by the hourly job.
        const changes = await refreshSubscription(host, row);
        if (changes.length > 0) await afterWrite(host, changes);
        return toCalendarDto(host, row, req.user.id);
      });

      r.delete('/subscriptions/:id', { level: 'edit' }, async (req) => {
        const id = req.params['id'] ?? '';
        deleteSubscription(db, id, req.user.id);
        await refresh(host);
        return undefined;
      });

      r.get('/calendars', { level: 'view' }, async (req) => {
        ensurePersonal(db, req.user.id, host.now());
        const calendars = visibleCalendars(db, req.user.id).map((c) => toCalendarDto(host, c, req.user.id));
        // Optional virtual calendar fed by todo.day.summary; read-only, own data only, never offered over CalDAV.
        if (await choresEnabled(host)) {
          calendars.push({ id: CHORES_ID, name: CHORES_NAME, color: '#10b981', kind: 'subscription', sourceUrl: null, ownerId: req.user.id, access: 'view', shares: null });
        }
        return { calendars };
      });

      r.post('/calendars', { level: 'edit', body: NewCalendar }, (req) => {
        ensurePersonal(db, req.user.id, host.now());
        const row = createCalendar(db, req.user.id, req.body, { now: host.now() });
        return toCalendarDto(host, row, req.user.id);
      });

      r.patch('/calendars/:id', { level: 'edit', body: PatchCalendar }, (req) => {
        const row = updateCalendar(db, req.params['id'] ?? '', req.user.id, req.body);
        return toCalendarDto(host, row, req.user.id);
      });

      r.delete('/calendars/:id', { level: 'edit' }, (req) => {
        deleteCalendar(db, req.params['id'] ?? '', req.user.id);
        return undefined;
      });

      // Replaces the calendar's whole share list.
      r.put('/calendars/:id/shares', { level: 'edit', body: Shares }, async (req) => {
        const calendarId = req.params['id'] ?? '';
        assertOwner(db, calendarId, req.user.id); // before the user check: a non-owner must not probe which user ids exist
        const known = new Set((await host.users()).map((u) => u.id));
        const wanted = new Map<string, ShareLevel>();
        for (const s of req.body.shares) {
          if (!known.has(s.userId)) throw new DashError('invalid', `unknown user ${s.userId}`);
          wanted.set(s.userId, s.level);
        }
        db.transaction(() => {
          assertOwner(db, calendarId, req.user.id);
          for (const current of sharesOf(db, calendarId)) {
            if (!wanted.has(current.userId)) share(db, calendarId, req.user.id, current.userId, 'none');
          }
          for (const [userId, level] of wanted) share(db, calendarId, req.user.id, userId, level);
        });
        return { shares: sharesOf(db, calendarId) };
      });
    },
  });
}

export default createServer();
