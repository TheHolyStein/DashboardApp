import { z } from 'zod';
import { DashError, type HostServices, type UserId } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { presetFields, soundPrefs, type Mine, type Preset, type PresetList, type Snapshot, type SoundPrefs, type Stats } from '../manifest.js';
import { IDLE, step, type Action, type PhaseEvent, type State } from './machine.js';
import { computeStats, logSession, sessionsSince, statsSince } from './stats.js';
import { localDay } from './time.js';

const ActionInput = z.object({
  type: z.enum(['start', 'pause', 'resume', 'skip', 'reset']),
  /** Only used by `start`: undefined keeps the current label, '' clears it. */
  label: z.string().trim().max(60).optional(),
});
const PatchPreset = presetFields.partial().refine((b) => Object.keys(b).length > 0, { message: 'nothing to change' });
const ActiveInput = z.object({ id: z.string().min(1).max(64) });
const StatsQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });

const STATE_PREFIX = 'state:';
const CFG_PREFIX = 'cfg:';
const REV_PREFIX = 'rev:';
const MAX_PRESETS = 12;
const MAX_LABELS = 8;

/** Persisted per user: the machine state plus the local day that `completedToday` counts. */
interface Stored extends State {
  day: string;
}

/** Persisted per user: presets, which one is active, sound preferences and recent labels (newest first). */
interface Config {
  activeId: string;
  presets: Preset[];
  sound: SoundPrefs;
  labels: string[];
}

const defaultConfig = (): Config => ({
  activeId: 'classic',
  presets: [
    { id: 'classic', name: 'Classic 25/5/15 every 4', workMin: 25, shortMin: 5, longMin: 15, longEvery: 4, autoBreak: false, autoWork: false, goal: 8 },
    { id: 'deep', name: 'Deep work 50/10/30 every 3', workMin: 50, shortMin: 10, longMin: 30, longEvery: 3, autoBreak: false, autoWork: false, goal: 4 },
  ],
  sound: { kind: 'bell', volume: 60, tick: false },
  labels: [],
});

const patched = (p: Preset, b: z.infer<typeof PatchPreset>): Preset => ({
  id: p.id,
  name: b.name ?? p.name,
  workMin: b.workMin ?? p.workMin,
  shortMin: b.shortMin ?? p.shortMin,
  longMin: b.longMin ?? p.longMin,
  longEvery: b.longEvery ?? p.longEvery,
  autoBreak: b.autoBreak ?? p.autoBreak,
  autoWork: b.autoWork ?? p.autoWork,
  goal: b.goal ?? p.goal,
});

const activeOf = (cfg: Config): Preset => cfg.presets.find((p) => p.id === cfg.activeId) ?? cfg.presets[0] ?? defaultConfig().presets[0]!;

/** Time zones of the users, read once per operation. */
interface Context {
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
    a.long === b.long &&
    a.endsAt === b.endsAt &&
    a.pausedRemainingSec === b.pausedRemainingSec &&
    a.totalSec === b.totalSec &&
    a.completedToday === b.completedToday &&
    a.round === b.round &&
    a.label === b.label &&
    a.day === b.day
  );
}

function createPomodoroServer() {
  let runtime: Runtime | undefined;
  const need = (): Runtime => {
    if (!runtime) throw new Error('pomodoro: setup has not run');
    return runtime;
  };

  // Every read-modify-write of a user's state or config (routes and the tick job) runs one after another.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const stamp = (owner: UserId): { epoch: string; rev: number } => ({ epoch: need().epoch, rev: need().revs.get(owner) ?? 0 });

  const snapshotOf = (owner: UserId, s: Stored, cfg: Config): Snapshot => {
    const preset = activeOf(cfg);
    return {
      ...stamp(owner),
      phase: s.phase,
      long: s.long,
      endsAt: s.endsAt,
      pausedRemainingSec: s.pausedRemainingSec,
      totalSec: s.phase === 'idle' ? preset.workMin * 60 : s.totalSec,
      completedToday: s.completedToday,
      round: s.round,
      goal: preset.goal,
    };
  };

  const listOf = (owner: UserId, cfg: Config): PresetList => ({
    ...stamp(owner),
    activeId: activeOf(cfg).id,
    presets: cfg.presets,
    labels: cfg.labels,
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
      host.log.error('pomodoro: saving the revision failed', { user: owner, err: String(err) });
    }
  };

  const context = async (host: HostServices, signal?: AbortSignal): Promise<Context> => {
    const users = await (signal ? abortable(signal, host.users()) : host.users());
    return { zones: new Map(users.map((u) => [u.id, u.timeZone])) };
  };
  const zoneOf = (ctx: Context, owner: UserId): string => ctx.zones.get(owner) ?? 'UTC';

  const loadConfig = async (host: HostServices, owner: UserId): Promise<Config> => (await host.store.get<Config>(CFG_PREFIX + owner)) ?? defaultConfig();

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

  const announce = (host: HostServices, owner: UserId, event: PhaseEvent): void => {
    const id = newId(host.now());
    const work = event.type === 'work-ended';
    if (work) {
      // The round started one work length before its scheduled end, not before the tick that noticed it.
      logSession(host.store.db, id, owner, new Date(event.atMs - event.minutes * 60_000).toISOString(), event.minutes, event.label);
    }
    host.bus.publish('timer.finished', { id, label: work ? 'Focus' : 'Break' });
    host.notify({
      level: 'info',
      title: work ? 'Focus round finished' : 'Break finished',
      titleKey: work ? 'm.pomodoro.notify.workEnded' : 'm.pomodoro.notify.breakEnded',
      userIds: [owner],
      dedupeKey: `pomodoro:${id}`,
    });
  };

  /**
   * Applies one action (or the tick) to the owner's timer. Writes, bumps the revision and pushes only when the
   * state changed. A finished work round logs a session, notifies and publishes `timer.finished`; any phase
   * change publishes `focus.phase`. Runs under `exclusive`.
   */
  const transition = async (host: HostServices, owner: UserId, actions: Action[], ctx: Context): Promise<Snapshot> => {
    const now = host.now();
    const cfg = await loadConfig(host, owner);
    const preset = activeOf(cfg);
    const raw = await host.store.get<Stored>(STATE_PREFIX + owner);
    const before = normalise(raw, now, zoneOf(ctx, owner));
    const { day } = before;
    let cur: State = {
      phase: before.phase, long: before.long, endsAt: before.endsAt, pausedRemainingSec: before.pausedRemainingSec,
      totalSec: before.totalSec, completedToday: before.completedToday, round: before.round, label: before.label,
    };
    const events: PhaseEvent[] = [];
    for (const action of actions) {
      const result = step(cur, action, now, preset);
      cur = result.state;
      events.push(...result.events);
    }
    const next: Stored = { ...cur, day };
    if (raw !== undefined && sameStored(raw, next)) return snapshotOf(owner, next, cfg);

    await host.store.set(STATE_PREFIX + owner, next);
    // Right after the awaited write resolved: the change is visible, so the revision may move (THE RULE).
    const rev = bump(owner);
    await persistRev(host, owner, rev);
    const snapshot = snapshotOf(owner, next, cfg);

    // A started round with a label puts it first in the recent labels.
    if (before.phase === 'idle' && next.phase === 'work' && next.label) {
      const labels = [next.label, ...cfg.labels.filter((l) => l !== next.label)].slice(0, MAX_LABELS);
      await host.store.set(CFG_PREFIX + owner, { ...cfg, labels });
    }
    for (const event of events) announce(host, owner, event);
    if (before.phase !== next.phase) host.bus.publish('focus.phase', { phase: next.phase });
    await pushOwner(host, owner, snapshot);
    return snapshot;
  };

  /** The owner's current snapshot without writing anything (first pushes and new instances). */
  const currentSnapshot = async (host: HostServices, owner: UserId, ctx: Context): Promise<Snapshot> => {
    const raw = await host.store.get<Stored>(STATE_PREFIX + owner);
    return snapshotOf(owner, normalise(raw, host.now(), zoneOf(ctx, owner)), await loadConfig(host, owner));
  };

  /**
   * Read-modify-write of the owner's config. `change` returns the new config (throwing a DashError to refuse) and
   * gets whether the timer is idle. A changed config bumps the revision and pushes the new snapshot. Under `exclusive`.
   */
  const mutateConfig = async (host: HostServices, owner: UserId, change: (cfg: Config, idle: boolean) => Config): Promise<PresetList> => {
    const ctx = await context(host);
    const cfg = await loadConfig(host, owner);
    const raw = await host.store.get<Stored>(STATE_PREFIX + owner);
    const state = normalise(raw, host.now(), zoneOf(ctx, owner));
    const next = change(cfg, state.phase === 'idle');
    await host.store.set(CFG_PREFIX + owner, next);
    await persistRev(host, owner, bump(owner));
    await pushOwner(host, owner, snapshotOf(owner, state, next));
    return listOf(owner, next);
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_pomodoro_sessions (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          started_at TEXT NOT NULL,
          minutes INTEGER NOT NULL,
          label TEXT
        );
        CREATE INDEX m_pomodoro_sessions_user ON m_pomodoro_sessions (user_id, started_at);`,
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
            for (const instance of await abortable(signal, host.instances())) {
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
        exclusive(async () => {
          const { type, label } = req.body;
          const action: Action = type === 'start' ? { type, ...(label === undefined ? {} : { label: label === '' ? null : label }) } : { type };
          return transition(host, req.user.id, [{ type: 'tick' }, action], await context(host));
        }),
      );

      // The caller's private details (label, preset name, sound): caller-scoped, never in a pushed snapshot.
      r.get('/mine', { level: 'view' }, async (req) => {
        const ctx = await context(host);
        const cfg = await loadConfig(host, req.user.id);
        const raw = await host.store.get<Stored>(STATE_PREFIX + req.user.id);
        const state = normalise(raw, host.now(), zoneOf(ctx, req.user.id));
        const body: Mine = { ...stamp(req.user.id), label: state.label, preset: activeOf(cfg), sound: cfg.sound };
        return body;
      });

      r.get('/presets', { level: 'view' }, async (req) => listOf(req.user.id, await loadConfig(host, req.user.id)));

      r.post('/presets', { level: 'edit', body: presetFields }, (req) =>
        exclusive(() =>
          mutateConfig(host, req.user.id, (cfg) => {
            if (cfg.presets.length >= MAX_PRESETS) throw new DashError('invalid', `at most ${MAX_PRESETS} presets`);
            return { ...cfg, presets: [...cfg.presets, { ...req.body, id: newId(host.now()) }] };
          }),
        ),
      );

      r.patch('/presets/:id', { level: 'edit', body: PatchPreset }, (req) =>
        exclusive(() =>
          mutateConfig(host, req.user.id, (cfg) => {
            const id = req.params['id'] ?? '';
            if (!cfg.presets.some((p) => p.id === id)) throw new DashError('not_found', 'Not found');
            return { ...cfg, presets: cfg.presets.map((p) => (p.id === id ? patched(p, req.body) : p)) };
          }),
        ),
      );

      r.delete('/presets/:id', { level: 'edit' }, async (req) => {
        await exclusive(() =>
          mutateConfig(host, req.user.id, (cfg, idle) => {
            const id = req.params['id'] ?? '';
            if (!cfg.presets.some((p) => p.id === id)) throw new DashError('not_found', 'Not found');
            if (cfg.presets.length <= 1) throw new DashError('invalid', 'the last preset cannot be deleted');
            if (id === activeOf(cfg).id && !idle) throw new DashError('conflict', 'the active preset cannot be deleted while the timer runs');
            const presets = cfg.presets.filter((p) => p.id !== id);
            return { ...cfg, presets, activeId: id === cfg.activeId ? (presets[0]?.id ?? cfg.activeId) : cfg.activeId };
          }),
        );
      });

      r.put('/presets/active', { level: 'edit', body: ActiveInput }, (req) =>
        exclusive(() =>
          mutateConfig(host, req.user.id, (cfg, idle) => {
            if (!cfg.presets.some((p) => p.id === req.body.id)) throw new DashError('not_found', 'Not found');
            if (req.body.id === activeOf(cfg).id) return cfg;
            if (!idle) throw new DashError('conflict', 'the preset can only be switched while the timer is idle');
            return { ...cfg, activeId: req.body.id };
          }),
        ),
      );

      r.put('/sound', { level: 'edit', body: soundPrefs }, async (req) => {
        const list = await exclusive(() => mutateConfig(host, req.user.id, (cfg) => ({ ...cfg, sound: req.body })));
        return { ...list, sound: req.body };
      });

      r.get('/stats', { level: 'view', query: StatsQuery }, async (req) => {
        const ctx = await context(host);
        const timeZone = zoneOf(ctx, req.user.id);
        const today = localDay(host.now(), timeZone);
        const goal = activeOf(await loadConfig(host, req.user.id)).goal;
        const rows = sessionsSince(host.store.db, req.user.id, statsSince(today, req.query.days));
        const body: Stats = { ...stamp(req.user.id), ...computeStats(rows, today, timeZone, req.query.days, goal) };
        return body;
      });
    },
  });
}

export default createPomodoroServer();
