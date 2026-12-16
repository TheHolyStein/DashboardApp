import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { type LogEntry, type Snapshot } from '../manifest.js';
import {
  ACTION_TYPES,
  COOLDOWN_MS,
  EFFECTS,
  HUNGRY_BELOW,
  LOG_MAX,
  applyEffect,
  cooldownLeft,
  decay,
  type ActionType,
  type LogKind,
  type Species,
  type Stats,
} from '../pet.js';

const ActionBody = z.object({ type: z.enum(['feed', 'play', 'rest']) });
const PetBody = z
  .object({ name: z.string().trim().min(1).max(24).optional(), species: z.enum(['cat', 'dog', 'blob']).optional() })
  .refine((b) => b.name !== undefined || b.species !== undefined, { message: 'nothing to change' });

interface State {
  name: string;
  species: Species;
  bornAt: string;
  stats: Stats;
  /** When `stats` were last settled (ISO UTC). */
  at: string;
  xp: number;
  cooldowns: Record<ActionType, string | null>;
  /** UTC day (YYYY-MM-DD) of the last hunger notification. */
  notifiedDay: string | null;
}

interface LogRow {
  id: string;
  at: string;
  kind: LogKind;
  who: string | null;
}

const KEY = 'pet';

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  // All read-modify-write of the pet runs one after another, or concurrent events would lose updates.
  let chain: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const load = async (host: HostServices): Promise<State> => {
    const stored = await host.store.get<State>(KEY);
    if (stored) return stored;
    const at = host.now().toISOString();
    const fresh: State = {
      name: 'Pip',
      species: 'blob',
      bornAt: at,
      stats: { hunger: 80, happiness: 80, energy: 80 },
      at,
      xp: 0,
      cooldowns: { feed: null, play: null, rest: null },
      notifiedDay: null,
    };
    await host.store.set(KEY, fresh);
    return fresh;
  };

  /** The state with its stats decayed to now. */
  const settle = (s: State, host: HostServices): State => {
    const now = host.now();
    return { ...s, stats: decay(s.stats, now.getTime() - Date.parse(s.at)), at: now.toISOString() };
  };

  const snapshotOf = (host: HostServices, s: State): Snapshot => {
    const log = host.store.db.all<LogRow>('SELECT id, at, kind, who FROM m_pet_log ORDER BY at DESC, rowid DESC LIMIT ?', [LOG_MAX]);
    return {
      name: s.name,
      species: s.species,
      bornAt: s.bornAt,
      stats: s.stats,
      at: s.at,
      xp: s.xp,
      cooldowns: s.cooldowns,
      log: log.map((r): LogEntry => ({ id: r.id, at: r.at, kind: r.kind, who: r.who })),
    };
  };

  const pushAll = async (host: HostServices, snap: Snapshot): Promise<void> => {
    const p = pusherOf();
    p.push(null, snap);
    for (const inst of await host.instances()) p.push(inst.id, snap);
  };

  const addLog = (host: HostServices, kind: LogKind, who: string | null): void => {
    host.store.db.run('INSERT INTO m_pet_log (id, at, kind, who) VALUES (?, ?, ?, ?)', [newId(host.now()), host.now().toISOString(), kind, who]);
    host.store.db.run(
      'DELETE FROM m_pet_log WHERE id NOT IN (SELECT id FROM m_pet_log ORDER BY at DESC, rowid DESC LIMIT ?)',
      [LOG_MAX],
    );
  };

  /** Settles, applies the effect of `kind`, logs it, saves and pushes. `check` may throw before anything changes. */
  const happen = (host: HostServices, kind: LogKind, who: string | null, check?: (s: State) => void): Promise<Snapshot> =>
    exclusive(async () => {
      const s = settle(await load(host), host);
      check?.(s);
      const effect = EFFECTS[kind];
      const next: State = { ...s, stats: applyEffect(s.stats, effect), xp: s.xp + effect.xp };
      if ((ACTION_TYPES as readonly string[]).includes(kind)) {
        next.cooldowns = { ...s.cooldowns, [kind]: new Date(host.now().getTime() + COOLDOWN_MS).toISOString() };
      }
      await host.store.set(KEY, next);
      addLog(host, kind, who);
      const snap = snapshotOf(host, next);
      await pushAll(host, snap);
      return snap;
    });

  const onEvent = (kind: LogKind) => async (_payload: unknown, host: HostServices): Promise<void> => {
    await happen(host, kind, null);
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_pet_log (
        id TEXT PRIMARY KEY,
        at TEXT NOT NULL,
        kind TEXT NOT NULL,
        who TEXT
      );
      CREATE INDEX m_pet_log_at ON m_pet_log (at);`,
      },
    ],
    async setup(host) {
      pusher = createSnapshotPusher(host);
      await exclusive(async () => {
        await pushAll(host, snapshotOf(host, await load(host)));
      });
    },
    onInstanceChange: (kind, instance, host) =>
      exclusive(async () => {
        const p = pusherOf();
        if (kind === 'removed') {
          p.forget(instance.id);
          return;
        }
        p.push(instance.id, snapshotOf(host, await load(host)));
      }),
    jobs: {
      // Stats are computed from timestamps; this job only notifies the household once per UTC day when the pet is very hungry.
      hungry: ({ host }) =>
        exclusive(async () => {
          const s = await load(host);
          const now = host.now();
          const hunger = decay(s.stats, now.getTime() - Date.parse(s.at)).hunger;
          const day = now.toISOString().slice(0, 10);
          if (hunger >= HUNGRY_BELOW || s.notifiedDay === day) return;
          await host.store.set(KEY, { ...s, notifiedDay: day });
          host.notify({
            level: 'warn',
            title: `${s.name} is hungry`,
            body: `Feed ${s.name} soon.`,
            titleKey: 'm.pet.notify.hungry',
            bodyKey: 'm.pet.notify.hungryBody',
            vars: { name: s.name },
            dedupeKey: `pet-hungry:${day}`,
          });
        }),
    },
    on: {
      'timer.finished': onEvent('timer'),
      'todo.changed': async (payload, host) => {
        if (payload.kind === 'done') await happen(host, 'todo', null);
      },
      'focus.phase': async (payload, host) => {
        if (payload.phase === 'work') await happen(host, 'focus', null);
      },
    },
    routes(r, host) {
      r.get('/state', { level: 'view' }, () => exclusive(async () => snapshotOf(host, settle(await load(host), host))));

      r.post('/action', { level: 'edit', body: ActionBody }, (req) =>
        happen(host, req.body.type, req.user.name, (s) => {
          const left = cooldownLeft(s.cooldowns[req.body.type], host.now().getTime());
          if (left > 0) throw new DashError('conflict', 'Not ready yet', { retryAfterMs: left });
        }),
      );

      r.patch('/pet', { level: 'edit', body: PetBody }, (req) =>
        exclusive(async () => {
          const s = await load(host);
          const next: State = { ...s, name: req.body.name ?? s.name, species: req.body.species ?? s.species };
          await host.store.set(KEY, next);
          const snap = snapshotOf(host, next);
          await pushAll(host, snap);
          return snap;
        }),
      );
    },
  });
}

export default createServer();

