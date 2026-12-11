import { readFile } from 'node:fs/promises';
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
/** Bucket width per tier, indexed by the res column. */
const TIER_WIDTH = [1, MIN, HOUR];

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
  sources: Sources;
  pusher: SnapshotPusher;
  /** Previous /proc/stat text per job, so each job's CPU load is the share since its own last reading. */
  stat: Record<'sample' | 'watch', string>;
  tempRuns: number;
  memRuns: number;
  /** Alerts that have already notified and whose condition has not cleared since. */
  active: Set<string>;
}

const floorTo = (t: number, unit: number): number => Math.floor(t / unit) * unit;

/** The coarsest tier that still holds data `age` ms old: raw for the last 24 h, minutes for 30 d, hours beyond. */
function tierFor(age: number): number {
  if (age <= DAY) return RAW;
  if (age <= 30 * DAY) return MINUTE;
  return HOURLY;
}

/** `overrides` replaces parts of the real machine (tests inject /proc, /sys and statfs); the data dir always comes from the host. */
export function createServer(overrides: Partial<Sources> = {}) {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('server-health: setup has not run');
    return state;
  };

  const read = async (s: State, job: 'sample' | 'watch'): Promise<Snapshot> => {
    const { snapshot, stat } = await readSnapshot(s.sources, s.stat[job]);
    s.stat[job] = stat;
    return snapshot;
  };

  /** One transaction per job run. Without a CPU reading (no previous /proc/stat yet) or a thermal zone, that series is skipped. */
  const storeSamples = (host: HostServices, snap: Snapshot): void => {
    const t = host.now().getTime();
    const rows: Array<[SeriesName, number]> = [
      ['mem', snap.memPct],
      ['disk', snap.diskPct],
    ];
    if (snap.cpuPct !== null) rows.push(['cpu', snap.cpuPct]);
    if (snap.tempC !== null) rows.push(['temp', snap.tempC]);
    host.store.db.transaction(() => {
      for (const [series, v] of rows) {
        host.store.db.run('INSERT OR REPLACE INTO m_server_health_samples (series, res, t, v) VALUES (?, ?, ?, ?)', [series, RAW, t, v]);
      }
    });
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

    async setup(host) {
      const sources: Sources = { ...defaultSources(host.paths.dataDir), ...overrides };
      // Best effort: a first reading now, so the first run of each job has a window to measure against.
      let stat = '';
      try {
        stat = await readFile(`${sources.procDir}/stat`, 'utf8');
      } catch {
        // the first run of each job then reports no CPU value
      }
      state = { sources, pusher: createSnapshotPusher(host), stat: { sample: stat, watch: stat }, tempRuns: 0, memRuns: 0, active: new Set() };
    },

    jobs: {
      sample: async ({ host }) => {
        const s = need();
        const snap = await read(s, 'sample');
        storeSamples(host, snap);
        s.pusher.push(null, snap);
      },

      watch: async ({ host }) => {
        const s = need();
        const snap = await read(s, 'watch');
        storeSamples(host, snap); // keeps history at 5-minute resolution while nobody views the tile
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

      // Rolls every complete minute of raw samples into a one-minute average and every complete hour of those into a
      // one-hour average (buckets that already exist are kept), and only then drops what is past its tier's retention:
      // raw 24 h, minutes 30 d, hours 365 d. Rolling up everything first means a stopped job loses no data.
      compact: ({ host }) => {
        const now = host.now().getTime();
        const db = host.store.db;
        // Bucket widths are inlined constants: a bound JS number is a REAL to SQLite and would make `t / ?` fractional.
        const rollUp = (from: number, to: number, width: number, before: number): void => {
          db.run(
            `INSERT OR IGNORE INTO m_server_health_samples (series, res, t, v)
             SELECT series, ${to}, (t / ${width}) * ${width}, AVG(v) FROM m_server_health_samples
             WHERE res = ${from} AND t < ? GROUP BY series, t / ${width}`,
            [before],
          );
        };
        db.transaction(() => {
          rollUp(RAW, MINUTE, MIN, floorTo(now, MIN));
          rollUp(MINUTE, HOURLY, HOUR, floorTo(now, HOUR));
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [RAW, floorTo(now - DAY, MIN)]);
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [MINUTE, floorTo(now - 30 * DAY, HOUR)]);
          db.run('DELETE FROM m_server_health_samples WHERE res = ? AND t < ?', [HOURLY, now - 365 * DAY]);
        });
        return Promise.resolve();
      },
    },

    routes(r, host) {
      // Starts at the tier that still holds `from` (raw for the last 24 h, minutes for 30 d, hours beyond) and, after the
      // last rolled-up bucket of a tier, continues with the next finer tier, so the newest data is never missing.
      // One query averages everything into at most 600 equal time slices.
      r.get('/history', { level: 'view', query: HistoryQuery }, (req): History => {
        const now = host.now().getTime();
        const to = req.query.to ?? now;
        const from = req.query.from ?? to - DAY;
        if (from >= to) throw new DashError('invalid', '`from` must be before `to`');
        const db = host.store.db;
        const { series } = req.query;

        const parts: string[] = [];
        const params: unknown[] = [];
        let lo = from;
        for (let res = tierFor(now - from); res >= RAW; res--) {
          parts.push('(res = ? AND t >= ? AND t <= ?)');
          params.push(res, lo, to);
          const last = db.get<{ t: number | null }>('SELECT MAX(t) AS t FROM m_server_health_samples WHERE series = ? AND res = ? AND t >= ? AND t <= ?', [series, res, lo, to]);
          if (last?.t != null) lo = last.t + (TIER_WIDTH[res] ?? 1);
        }
        // from/to are validated integers; they and the slice width are inlined so SQLite divides as integers.
        const width = Math.floor((to - from) / MAX_POINTS) + 1;
        const rows = db.all<{ t: number; v: number }>(
          `SELECT CAST(AVG(t) AS INTEGER) AS t, AVG(v) AS v FROM m_server_health_samples
           WHERE series = ? AND (${parts.join(' OR ')})
           GROUP BY (t - ${Math.trunc(from)}) / ${width} ORDER BY t`,
          [series, ...params],
        );
        return { series, points: rows.map((p): [number, number] => [p.t, Math.round(p.v * 10) / 10]) };
      });
    },
  });
}

export default createServer();
