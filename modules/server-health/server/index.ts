import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { SERIES, type History, type SeriesName, type Snapshot } from '../manifest.js';
import { defaultSources, readSnapshot, type Sources } from './read.js';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_POINTS = 600;
/** res column: 0 = raw samples, 1 = one-minute averages, 2 = one-hour averages. */
const RAW = 0;
const MINUTE = 1;
const HOURLY = 2;

const DISK_WARN_PCT = 85;
const TEMP_WARN_C = 80;
const MEM_WARN_PCT = 90;
const BACKUP_MAX_AGE_MS = 48 * HOUR;
/** Temperature and memory must exceed their limit in this many consecutive `watch` runs before they notify. */
const CONSECUTIVE_RUNS = 2;

const HistoryQuery = z.object({
  series: z.enum(SERIES),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
});

interface State {
  pusher: SnapshotPusher;
  /** Previous /proc/stat text, so CPU load is the share since the last reading. */
  stat: string;
  tempRuns: number;
  memRuns: number;
  /** Alerts that have already notified and whose condition has not cleared since. */
  active: Set<string>;
}

const floorTo = (t: number, unit: number): number => Math.floor(t / unit) * unit;

export function createServer(sources: Sources = defaultSources()) {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('server-health: setup has not run');
    return state;
  };

  const read = async (s: State): Promise<Snapshot> => {
    const { snapshot, stat } = await readSnapshot(sources, s.stat);
    s.stat = stat;
    return snapshot;
  };

  /** Notifies when `on` turns true; stays quiet until it has been false again. `dedupeKey` also folds repeats after a restart. */
  const alert = (host: HostServices, s: State, key: string, on: boolean, n: { title: string; body: string; vars: Record<string, string | number> }): void => {
    if (!on) {
      s.active.delete(key);
      return;
    }
    if (s.active.has(key)) return;
    s.active.add(key);
    host.notify({
      level: 'warn',
      title: n.title,
      body: n.body,
      titleKey: `m.server-health.alert.${key}.title`,
      bodyKey: `m.server-health.alert.${key}.body`,
      vars: n.vars,
      dedupeKey: `server-health:${key}`,
    });
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_server_health_samples (
        series TEXT NOT NULL,
        res INTEGER NOT NULL,
        t INTEGER NOT NULL,
        v REAL NOT NULL,
        PRIMARY KEY (series, res, t)
      );`,
      },
    ],

    setup(host) {
      state = { pusher: createSnapshotPusher(host), stat: '', tempRuns: 0, memRuns: 0, active: new Set() };
    },

    jobs: {
      sample: async ({ host }) => {
        const s = need();
        const snap = await read(s);
        const t = host.now().getTime();
        const rows: Array<[SeriesName, number]> = [
          ['cpu', snap.cpuPct],
          ['mem', snap.memPct],
          ['disk', snap.diskPct],
        ];
        if (snap.tempC !== null) rows.push(['temp', snap.tempC]);
        host.store.db.transaction(() => {
          for (const [series, v] of rows) {
            host.store.db.run('INSERT OR REPLACE INTO m_server_health_samples (series, res, t, v) VALUES (?, ?, ?, ?)', [series, RAW, t, v]);
          }
        });
        s.pusher.push(null, snap);
      },

      watch: async ({ host }) => {
        const s = need();
        const snap = await read(s);
        const now = host.now().getTime();

        alert(host, s, 'disk', snap.diskPct > DISK_WARN_PCT, {
          title: 'Disk is almost full',
          body: `The data disk is ${snap.diskPct} % full.`,
          vars: { pct: snap.diskPct },
        });

        s.tempRuns = snap.tempC !== null && snap.tempC > TEMP_WARN_C ? s.tempRuns + 1 : 0;
        alert(host, s, 'temp', s.tempRuns >= CONSECUTIVE_RUNS, {
          title: 'Server is running hot',
          body: `The server temperature is ${snap.tempC ?? 0} °C.`,
          vars: { c: snap.tempC ?? 0 },
        });

        s.memRuns = snap.memPct > MEM_WARN_PCT ? s.memRuns + 1 : 0;
        alert(host, s, 'mem', s.memRuns >= CONSECUTIVE_RUNS, {
          title: 'Memory is almost full',
          body: `Memory use is ${snap.memPct} %.`,
          vars: { pct: snap.memPct },
        });

        // Only once backups exist: no backup file at all means they are not set up, which is not an alert.
        const last = snap.lastBackupAt === null ? null : Date.parse(snap.lastBackupAt);
        alert(host, s, 'backup', last !== null && now - last > BACKUP_MAX_AGE_MS, {
          title: 'No recent backup',
          body: 'The newest backup is more than 48 hours old.',
          vars: {},
        });
      },

      // Rolls raw samples into one-minute averages and those into one-hour averages (always for complete buckets, so the
      // coarser tiers fill continuously), then drops what is past its tier's retention: raw 24 h, minutes 30 d, hours 365 d.
      compact: ({ host }) => {
        const now = host.now().getTime();
        const db = host.store.db;
        // Bucket widths are inlined constants: a bound JS number is a REAL to SQLite and would make `t / ?` fractional.
        const rollUp = (from: number, to: number, width: number, lo: number, hi: number): void => {
          db.run(
            `INSERT OR REPLACE INTO m_server_health_samples (series, res, t, v)
             SELECT series, ${to}, (t / ${width}) * ${width}, AVG(v) FROM m_server_health_samples
             WHERE res = ${from} AND t >= ? AND t < ? GROUP BY series, t / ${width}`,
            [lo, hi],
          );
        };
        db.transaction(() => {
          rollUp(RAW, MINUTE, MIN, floorTo(now - 25 * HOUR, MIN), floorTo(now, MIN));
          rollUp(MINUTE, HOURLY, HOUR, floorTo(now - 72 * HOUR, HOUR), floorTo(now, HOUR));
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [RAW, floorTo(now - DAY, MIN)]);
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [MINUTE, floorTo(now - 30 * DAY, HOUR)]);
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [HOURLY, now - 365 * DAY]);
        });
        return Promise.resolve();
      },
    },

    routes(r, host) {
      // The finest tier that still holds `from`: raw for the last 24 h, minutes for 30 d, hours beyond. At most 600 points.
      r.get('/history', { level: 'view', query: HistoryQuery }, (req): History => {
        const now = host.now().getTime();
        const to = req.query.to ?? now;
        const from = req.query.from ?? to - DAY;
        if (from >= to) throw new DashError('invalid', '`from` must be before `to`');
        const age = now - from;
        const res = age <= DAY ? RAW : age <= 30 * DAY ? MINUTE : HOURLY;
        const rows = host.store.db.all<{ t: number; v: number }>(
          'SELECT t, v FROM m_server_health_samples WHERE series = ? AND res = ? AND t >= ? AND t <= ? ORDER BY t',
          [req.query.series, res, from, to],
        );
        if (rows.length <= MAX_POINTS) return { series: req.query.series, points: rows.map((p): [number, number] => [p.t, p.v]) };
        // Too many for one chart: average into at most 600 equal time slices (width rounded up so the last slice is index 599).
        const width = Math.floor((to - from) / MAX_POINTS) + 1;
        const slices = new Map<number, { t: number; v: number; n: number }>();
        for (const p of rows) {
          const i = Math.floor((p.t - from) / width);
          const a = slices.get(i) ?? { t: 0, v: 0, n: 0 };
          a.t += p.t;
          a.v += p.v;
          a.n += 1;
          slices.set(i, a);
        }
        const points = [...slices.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, a]): [number, number] => [Math.round(a.t / a.n), Math.round((a.v / a.n) * 10) / 10]);
        return { series: req.query.series, points };
      });
    },
  });
}

export default createServer();
