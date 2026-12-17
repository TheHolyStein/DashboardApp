import { z } from 'zod';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import { DashError, type HostServices } from '@dash/contract';
import manifest, { PATTERNS, settings as settingsSchema, type History, type Settings, type Snapshot, type Stats } from '../manifest.js';
import { localParts, reminderSlot, streakOf, weekStart } from './time.js';

const SUGGEST_MS = 5 * 60_000;
/** A reminder is sent only this close to the start of its slot; a later first sight of a slot is recorded silently. */
const REMINDER_GRACE_MIN = 5;
const HISTORY_LIMIT = 30;
const MAX_SESSIONS_PER_DAY = 50;

const NewSession = z.object({
  pattern: z.enum(PATTERNS),
  seconds: z.number().int().min(30).max(720),
});

type Row = { id: string; started_at: string; seconds: number; pattern: (typeof PATTERNS)[number] };

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const need = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  const zoneOf = async (host: HostServices, userId: string): Promise<string> =>
    (await host.users()).find((u) => u.id === userId)?.timeZone || 'UTC';

  /** Settings of the owner's first placed instance, else defaults. */
  const settingsOf = async (host: HostServices, userId: string): Promise<Settings> => {
    const mine = (await host.instances()).find((i) => i.ownerId === userId);
    const parsed = settingsSchema.safeParse(mine?.settings ?? {});
    return parsed.success ? parsed.data : settingsSchema.parse({});
  };

  const suggesting = async (host: HostServices): Promise<boolean> => {
    const until = await host.store.get<string>('suggestUntil');
    return typeof until === 'string' && Date.parse(until) > host.now().getTime();
  };

  /** The caller's own numbers; rows carry the local day of the owner's zone at logging time. */
  const statsOf = (host: HostServices, userId: string, zone: string): Stats => {
    const now = localParts(host.now(), zone);
    const monday = weekStart(now.day, now.weekday);
    const days = new Set(
      host.store.db.all<{ day: string }>('SELECT DISTINCT day FROM m_breathe_sessions WHERE user_id = ?', [userId]).map((r) => r.day),
    );
    const week = host.store.db.get<{ sec: number | null }>(
      'SELECT SUM(seconds) AS sec FROM m_breathe_sessions WHERE user_id = ? AND day >= ? AND day <= ?',
      [userId, monday, now.day],
    );
    return {
      streak: streakOf(days, now.day),
      minutesWeek: Math.round((week?.sec ?? 0) / 60),
      sessionsToday: countOn(host, userId, now.day),
    };
  };

  const countOn = (host: HostServices, userId: string, day: string): number =>
    host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_breathe_sessions WHERE user_id = ? AND day = ?', [userId, day])?.n ?? 0;

  const snapshotOf = async (host: HostServices, userId: string): Promise<Snapshot> => ({
    suggest: await suggesting(host),
    version: (await host.store.get<number>(`ver:${userId}`)) ?? 0,
    day: localParts(host.now(), await zoneOf(host, userId)).day,
  });

  const pushOwner = async (host: HostServices, userId: string): Promise<void> => {
    const snap = await snapshotOf(host, userId);
    for (const i of await host.instances()) if (i.ownerId === userId) need().push(i.id, snap);
  };

  /** Recompute and push every owner's snapshot (deduped by the pusher). */
  const pushAll = async (host: HostServices): Promise<void> => {
    const owners = new Set((await host.instances()).map((i) => i.ownerId));
    for (const owner of owners) await pushOwner(host, owner);
  };

  const remind = async (host: HostServices): Promise<void> => {
    const owners = new Set((await host.instances()).map((i) => i.ownerId));
    for (const owner of owners) {
      const s = await settingsOf(host, owner);
      if (!s.reminder) continue;
      const local = localParts(host.now(), await zoneOf(host, owner));
      const slot = reminderSlot(local, s);
      if (!slot) continue;
      const key = `${local.day}:${slot.index}`;
      if ((await host.store.get<string>(`slot:${owner}`)) === key) continue;
      await host.store.set(`slot:${owner}`, key);
      if (slot.offsetMin >= REMINDER_GRACE_MIN) continue;
      host.notify({
        level: 'info',
        title: 'Time for a break',
        titleKey: 'm.breathe.notify.title',
        body: 'Take a minute to breathe.',
        bodyKey: 'm.breathe.notify.body',
        userIds: [owner],
        dedupeKey: `breathe:${owner}:${key}`,
      });
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_breathe_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        started_at TEXT NOT NULL,
        seconds INTEGER NOT NULL,
        pattern TEXT NOT NULL
      );
      CREATE INDEX m_breathe_sessions_user ON m_breathe_sessions (user_id, started_at);`,
      },
      {
        id: 2,
        up: `ALTER TABLE m_breathe_sessions ADD COLUMN day TEXT NOT NULL DEFAULT '';
      UPDATE m_breathe_sessions SET day = substr(started_at, 1, 10) WHERE day = '';
      CREATE INDEX m_breathe_sessions_day ON m_breathe_sessions (user_id, day);`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    jobs: {
      tick: async ({ host, signal }) => {
        await abortable(signal, pushAll(host));
        await abortable(signal, remind(host));
      },
    },
    on: {
      'focus.phase': async ({ phase }, host) => {
        if (phase === 'break') await host.store.set('suggestUntil', new Date(host.now().getTime() + SUGGEST_MS).toISOString());
        else await host.store.delete('suggestUntil');
        await pushAll(host);
      },
    },
    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') {
        need().forget(instance.id);
        return;
      }
      need().push(instance.id, await snapshotOf(host, instance.ownerId));
    },
    routes(r, host) {
      // View level on purpose: the session is the caller's own record (rows are keyed by req.user.id), it changes nothing shared.
      r.post('/sessions', { level: 'view', body: NewSession }, async (req) => {
        const now = host.now();
        const zone = await zoneOf(host, req.user.id);
        const day = localParts(now, zone).day;
        if (countOn(host, req.user.id, day) >= MAX_SESSIONS_PER_DAY) {
          throw new DashError('rate_limited', `At most ${MAX_SESSIONS_PER_DAY} sessions per day`);
        }
        host.store.db.run(
          'INSERT INTO m_breathe_sessions (id, user_id, started_at, seconds, pattern, day) VALUES (?, ?, ?, ?, ?, ?)',
          [newId(now), req.user.id, new Date(now.getTime() - req.body.seconds * 1000).toISOString(), req.body.seconds, req.body.pattern, day],
        );
        await host.store.set(`ver:${req.user.id}`, ((await host.store.get<number>(`ver:${req.user.id}`)) ?? 0) + 1);
        await pushOwner(host, req.user.id);
        return statsOf(host, req.user.id, zone);
      });

      r.get('/stats', { level: 'view' }, async (req): Promise<Stats> => statsOf(host, req.user.id, await zoneOf(host, req.user.id)));

      r.get('/history', { level: 'view' }, async (req): Promise<History> => {
        const rows = host.store.db.all<Row>(
          'SELECT id, started_at, seconds, pattern FROM m_breathe_sessions WHERE user_id = ? ORDER BY started_at DESC, id DESC LIMIT ?',
          [req.user.id, HISTORY_LIMIT],
        );
        return {
          stats: statsOf(host, req.user.id, await zoneOf(host, req.user.id)),
          sessions: rows.map((x) => ({ id: x.id, at: x.started_at, seconds: x.seconds, pattern: x.pattern })),
        };
      });
    },
  });
}

export default createServer();
