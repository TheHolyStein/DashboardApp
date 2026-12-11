import { z } from 'zod';
import type { HostServices, ModuleInstance, UserId } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { settings, type Snapshot, type Stats } from '../manifest.js';
import { IDLE, step, type Action, type PhaseEvent, type State } from './machine.js';
import { minutesByDay, logSession, sessionsSince } from './sessions.js';
import { lastDays, localDay, sinceDay } from './time.js';

const ActionInput = z.object({ type: z.enum(['start', 'pause', 'resume', 'skip', 'reset']) });
const StatsQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });

const STATE_PREFIX = 'state:';
const REV_PREFIX = 'rev:';
const MINUTE_MS = 60_000;

/** Persisted per user: the machine state plus the local day that `completedToday` counts. */
interface Stored extends State {
  day: string;
}

/** Instances and time zones, read once per operation. */
interface Context {
  instances: ModuleInstance[];
  zones: Map<UserId, string>;
}

/** Working state of one set-up host. Created in `setup`, never at module scope. */
interface Runtime {
  pusher: SnapshotPusher;
  /** False until the first tick has pushed every instance once. */
  started: boolean;
  /** Names this boot; clients apply data from a new epoch even if its rev is lower. */
  epoch: string;
  /** Per-owner revision, persisted as `rev:<userId>` (best effort) so it never goes backwards across a restart. */
  revs: Map<UserId, number>;
}

function sameStored(a: Stored, b: Stored): boolean {
  return (
    a.phase === b.phase &&
    a.endsAt === b.endsAt &&
    a.pausedRemainingSec === b.pausedRemainingSec &&
    a.completedToday === b.completedToday &&
    a.round === b.round &&
    a.day === b.day
  );
}

function createFocusServer() {
  let runtime: Runtime | undefined;
  const need = (): Runtime => {
    if (!runtime) throw new Error('focus: setup has not run');
    return runtime;
  };

  // Every read-modify-write of a user's state (routes and the tick job) runs one after another, so no update is lost.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const stamp = (owner: UserId): { epoch: string; rev: number } => ({
    epoch: need().epoch,
    rev: need().revs.get(owner) ?? 0,
  });

  const snapshotOf = (owner: UserId, s: Stored): Snapshot => ({
    ...stamp(owner),
    phase: s.phase,
    endsAt: s.endsAt,
    pausedRemainingSec: s.pausedRemainingSec,
    completedToday: s.completedToday,
    round: s.round,
  });

  /** Synchronous: called right after the write it stands for resolved (the revision rule). */
  const bump = (owner: UserId): number => {
    const { revs } = need();
    const rev = (revs.get(owner) ?? 0) + 1;
    revs.set(owner, rev);
    return rev;
  };
  /** Best effort: the in-memory value is already right; a failed write is logged and the next bump rewrites it. */
  const persistRev = async (host: HostServices, owner: UserId, rev: number): Promise<void> => {
    try {
      await host.store.set(REV_PREFIX + owner, rev);
    } catch (err) {
      host.log.error('focus: saving the revision failed', { user: owner, err: String(err) });
    }
  };

  const context = async (host: HostServices, signal?: AbortSignal): Promise<Context> => {
    const wait = <T>(p: Promise<T>): Promise<T> => (signal ? abortable(signal, p) : p);
    const instances = await wait(host.instances());
    const users = await wait(host.users());
    return { instances, zones: new Map(users.map((u) => [u.id, u.timeZone])) };
  };
  const zoneOf = (ctx: Context, owner: UserId): string => ctx.zones.get(owner) ?? 'UTC';

  /** The owner's first instance settings; defaults when the owner has no placed instance. */
  const settingsOf = (ctx: Context, owner: UserId) => {
    const parsed = settings.safeParse(ctx.instances.find((i) => i.ownerId === owner)?.settings ?? {});
    return parsed.success ? parsed.data : settings.parse({});
  };

  /** The stored state as it reads now: a new local day resets `completedToday` (the stored value is not yet changed). */
  const normalise = (raw: Stored | undefined, now: Date, timeZone: string): Stored => {
    const today = localDay(now, timeZone);
    if (!raw) return { ...IDLE, day: today };
    return raw.day === today ? raw : { ...raw, day: today, completedToday: 0 };
  };

  /** Pushes to every instance of the owner that is still placed (re-read right before the pushes, no await in between). */
  const pushOwner = async (host: HostServices, owner: UserId, snapshot: Snapshot): Promise<void> => {
    const live = await host.instances();
    for (const instance of live) if (instance.ownerId === owner) need().pusher.push(instance.id, snapshot);
  };

  /**
   * Applies one action (or the tick) to the owner's timer. Writes, bumps the revision and pushes only when the
   * state changed. Events: a finished work round logs a session, notifies and publishes `timer.finished`; any
   * phase change publishes `focus.phase`. Runs under `exclusive`.
   */
  const transition = async (host: HostServices, owner: UserId, actions: Action[], ctx: Context): Promise<Snapshot> => {
    const now = host.now();
    const s = settingsOf(ctx, owner);
    const raw = await host.store.get<Stored>(STATE_PREFIX + owner);
    const before = normalise(raw, now, zoneOf(ctx, owner));
    const { day } = before;
    // An explicit pick: only the State fields go into the next record, never stray keys of a stored row.
    const core: State = { phase: before.phase, endsAt: before.endsAt, pausedRemainingSec: before.pausedRemainingSec, completedToday: before.completedToday, round: before.round };
    // Actions apply in order (a route passes a catch-up tick first), all at `now`; their events are collected in order.
    let cur = core;
    const events: PhaseEvent[] = [];
    for (const action of actions) {
      const result = step(cur, action, now, s);
      cur = result.state;
      events.push(...result.events);
    }
    const next: Stored = { ...cur, day };
    if (raw !== undefined && sameStored(raw, next)) return snapshotOf(owner, next);

    await host.store.set(STATE_PREFIX + owner, next);
    // Right after the awaited write resolved: the change is visible, so the revision may move (THE RULE).
    const rev = bump(owner);
    await persistRev(host, owner, rev);
    const snapshot = snapshotOf(owner, next);

    for (const event of events) announce(host, owner, event, s.workMin);
    if (before.phase !== next.phase) host.bus.publish('focus.phase', { phase: next.phase });
    await pushOwner(host, owner, snapshot);
    return snapshot;
  };

  const announce = (host: HostServices, owner: UserId, event: PhaseEvent, workMin: number): void => {
    const id = newId(host.now());
    const work = event.type === 'work-ended';
    if (work) {
      // The round started one work length before its scheduled end, not before the tick that noticed it.
      logSession(host.store.db, id, owner, new Date(event.atMs - workMin * MINUTE_MS).toISOString(), workMin);
    }
    host.bus.publish('timer.finished', { id, label: work ? 'Focus' : 'Break' });
    host.notify({
      level: 'info',
      title: work ? 'Focus round finished' : 'Break finished',
      titleKey: work ? 'm.focus.notify.workEnded' : 'm.focus.notify.breakEnded',
      userIds: [owner],
      dedupeKey: `focus:${id}`,
    });
  };

  /** The owner's current snapshot without writing anything (used for first pushes and new instances). */
  const currentSnapshot = async (host: HostServices, owner: UserId, ctx: Context): Promise<Snapshot> => {
    const raw = await host.store.get<Stored>(STATE_PREFIX + owner);
    return snapshotOf(owner, normalise(raw, host.now(), zoneOf(ctx, owner)));
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_focus_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          minutes INTEGER NOT NULL
        );
        CREATE INDEX m_focus_sessions_user ON m_focus_sessions (user_id, started_at);`,
      },
    ],

    async setup(host) {
      const revs = new Map<UserId, number>();
      for (const key of await host.store.keys(REV_PREFIX)) {
        const rev = await host.store.get<number>(key);
        if (typeof rev === 'number') revs.set(key.slice(REV_PREFIX.length), rev);
      }
      runtime = { pusher: createSnapshotPusher(host), started: false, epoch: newId(host.now()), revs };
    },

    jobs: {
      // Every 5 s: end the phases whose time has passed, and push the owners whose state changed (midnight included).
      tick: ({ host, signal }) =>
        exclusive(async () => {
          const s = need();
          const ctx = await context(host, signal);
          if (!s.started) {
            for (const instance of ctx.instances) {
              s.pusher.push(instance.id, await currentSnapshot(host, instance.ownerId, ctx));
            }
            s.started = true;
          }
          const keys = await abortable(signal, host.store.keys(STATE_PREFIX));
          for (const key of keys) {
            await abortable(signal, transition(host, key.slice(STATE_PREFIX.length), [{ type: 'tick' }], ctx));
          }
        }),
    },

    onInstanceChange: (kind, instance, host) =>
      exclusive(async () => {
        if (kind === 'removed') {
          need().pusher.forget(instance.id);
          return;
        }
        if (kind === 'added') {
          const ctx = await context(host);
          need().pusher.push(instance.id, await currentSnapshot(host, instance.ownerId, ctx));
        }
      }),

    routes(r, host) {
      r.post('/action', { level: 'edit', body: ActionInput }, (req) =>
        exclusive(async () => transition(host, req.user.id, [{ type: 'tick' }, { type: req.body.type }], await context(host))),
      );

      r.get('/stats', { level: 'view', query: StatsQuery }, async (req) => {
        const ctx = await context(host);
        const timeZone = zoneOf(ctx, req.user.id);
        const today = localDay(host.now(), timeZone);
        const dates = lastDays(today, req.query.days);
        const rows = sessionsSince(host.store.db, req.user.id, sinceDay(dates[0] ?? today));
        const body: Stats = { ...stamp(req.user.id), days: minutesByDay(rows, dates, timeZone) };
        return body;
      });
    },
  });
}

export default createFocusServer();
