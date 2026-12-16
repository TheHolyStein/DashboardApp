import { z } from 'zod';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import type { HostServices } from '@dash/contract';
import manifest, { PATTERNS, settings as settingsSchema, type History, type Settings, type Snapshot } from '../manifest.js';
import { localParts, reminderSlot, streakOf, weekStart } from './time.js';

const SUGGEST_MS = 5 * 60_000;
/** A reminder is sent only this close to the start of its slot; a later first sight of a slot is recorded silently. */
const REMINDER_GRACE_MIN = 5;
const HISTORY_LIMIT = 30;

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

  const statsOf = async (host: HostServices, userId: string, zone: string): Promise<Snapshot> => {
    const rows = host.store.db.all<Row>(
      'SELECT id, started_at, seconds, pattern FROM m_breathe_sessions WHERE user_id = ? ORDER BY started_at DESC LIMIT 3000',
      [userId],
    );
    const now = localParts(host.now(), zone);
    const monday = weekStart(now.day, now.weekday);
    const days = new Set<string>();
    let weekSec = 0;
    let today = 0;
    for (const row of rows) {
      const day = localParts(new Date(row.started_at), zone).day;
      days.add(day);
      if (day === now.day) today += 1;
      if (day >= monday && day <= now.day) weekSec += row.seconds;
    }
    return {
      streak: streakOf(days, now.day),
      minutesWeek: Math.round(weekSec / 60),
      sessionsToday: today,
      suggest: await suggesting(host),
    };
  };

  const pushOwner = async (host: HostServices, userId: string, stats: Snapshot): Promise<void> => {
    for (const i of await host.instances()) if (i.ownerId === userId) need().push(i.id, stats);
  };

  /** Recompute and push every owner's snapshot (deduped by the pusher). */
  const pushAll = async (host: HostServices): Promise<void> => {
    const owners = new Set((await host.instances()).map((i) => i.ownerId));
    for (const owner of owners) await pushOwner(host, owner, await statsOf(host, owner, await zoneOf(host, owner)));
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
      need().push(instance.id, await statsOf(host, instance.ownerId, await zoneOf(host, instance.ownerId)));
    },
    routes(r, host) {
      // View level on purpose: the session is the caller's own record (rows are keyed by req.user.id), it changes nothing shared.
      r.post('/sessions', { level: 'view', body: NewSession }, async (req) => {
        const now = host.now();
        host.store.db.run('INSERT INTO m_breathe_sessions (id, user_id, started_at, seconds, pattern) VALUES (?, ?, ?, ?, ?)', [
          newId(now),
          req.user.id,
          new Date(now.getTime() - req.body.seconds * 1000).toISOString(),
          req.body.seconds,
          req.body.pattern,
        ]);
        const stats = await statsOf(host, req.user.id, await zoneOf(host, req.user.id));
        await pushOwner(host, req.user.id, stats);
        return stats;
      });

      r.get('/history', { level: 'view' }, async (req): Promise<History> => {
        const rows = host.store.db.all<Row>(
          'SELECT id, started_at, seconds, pattern FROM m_breathe_sessions WHERE user_id = ? ORDER BY started_at DESC, id DESC LIMIT ?',
          [req.user.id, HISTORY_LIMIT],
        );
        return {
          stats: await statsOf(host, req.user.id, await zoneOf(host, req.user.id)),
          sessions: rows.map((x) => ({ id: x.id, at: x.started_at, seconds: x.seconds, pattern: x.pattern })),
        };
      });
    },
  });
}

export default createServer();
