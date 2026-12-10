import type { ModuleDb } from '@dash/contract';

/** Resolution of a stored row, in seconds: 0 = raw, 60 = one-minute average, 3600 = one-hour average. */
export type Res = 0 | 60 | 3600;

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
export const RAW_KEEP_MS = DAY;
export const MINUTE_KEEP_MS = 30 * DAY;
export const HOUR_KEEP_MS = 365 * DAY;
export const MAX_POINTS = 600;

export const MIGRATION = `CREATE TABLE m_nas_samples (
  series TEXT NOT NULL,
  res INTEGER NOT NULL DEFAULT 0,
  t INTEGER NOT NULL,
  v REAL NOT NULL,
  PRIMARY KEY (series, res, t)
);
CREATE INDEX m_nas_samples_t ON m_nas_samples (res, t);`;

const floor = (ms: number, step: number): number => Math.floor(ms / step) * step;

/** All rows of one job run go in one transaction. */
export function record(db: ModuleDb, now: Date, rows: Array<{ series: string; v: number }>): void {
  const t = now.getTime();
  db.transaction(() => {
    for (const r of rows) {
      if (Number.isFinite(r.v)) db.run('INSERT OR REPLACE INTO m_nas_samples (series, res, t, v) VALUES (?, 0, ?, ?)', [r.series, t, r.v]);
    }
  });
}

/**
 * Rolls raw rows into minute averages and minute rows into hour averages, then drops what aged out
 * (raw 24 h, minutes 30 d, hours 365 d). Everything not yet rolled up is rolled up first (no lower bound), so a long
 * downtime loses nothing. Cut-offs are aligned to the bucket size, so a bucket is never half deleted
 * and recomputing a bucket is always safe (idempotent).
 */
export function compact(db: ModuleDb, now: Date): void {
  const t = now.getTime();
  const rawCut = floor(t - RAW_KEEP_MS, MIN);
  const minCut = floor(t - MINUTE_KEEP_MS, HOUR);
  const hourCut = floor(t - HOUR_KEEP_MS, HOUR);
  db.transaction(() => {
    // Bucket widths are inlined constants: a bound JS number is a REAL to SQLite and would make `t / ?` fractional.
    db.run(
      `INSERT OR REPLACE INTO m_nas_samples (series, res, t, v)
       SELECT series, 60, (t / ${MIN}) * ${MIN}, AVG(v) FROM m_nas_samples
       WHERE res = 0 AND t < ? GROUP BY series, t / ${MIN}`,
      [floor(t, MIN)],
    );
    db.run(
      `INSERT OR REPLACE INTO m_nas_samples (series, res, t, v)
       SELECT series, 3600, (t / ${HOUR}) * ${HOUR}, AVG(v) FROM m_nas_samples
       WHERE res = 60 AND t < ? GROUP BY series, t / ${HOUR}`,
      [floor(t, HOUR)],
    );
    db.run('DELETE FROM m_nas_samples WHERE res = 0 AND t < ?', [rawCut]);
    db.run('DELETE FROM m_nas_samples WHERE res = 60 AND t < ?', [minCut]);
    db.run('DELETE FROM m_nas_samples WHERE res = 3600 AND t < ?', [hourCut]);
  });
}

/** The finest tier that still covers `from`, but never finer than the range needs. */
export function tierFor(now: Date, from: number, to: number): Res {
  const age = now.getTime() - from;
  const range = to - from;
  if (age > MINUTE_KEEP_MS || range > MINUTE_KEEP_MS) return 3600;
  if (age > RAW_KEEP_MS || range > RAW_KEEP_MS) return 60;
  return 0;
}

export type Point = [t: number, v: number];

export function history(db: ModuleDb, now: Date, series: string, from: number, to: number): Point[] {
  const res = tierFor(now, from, to);
  const rows = db.all<{ t: number; v: number }>(
    'SELECT t, v FROM m_nas_samples WHERE series = ? AND res = ? AND t >= ? AND t <= ? ORDER BY t',
    [series, res, from, to],
  );
  if (rows.length <= MAX_POINTS) return rows.map((r) => [r.t, r.v]);
  // Still too many for the chart: average equal slices of the range.
  const size = Math.ceil(rows.length / MAX_POINTS);
  const out: Point[] = [];
  for (let i = 0; i < rows.length; i += size) {
    const slice = rows.slice(i, i + size);
    out.push([slice[0]!.t, slice.reduce((n, r) => n + r.v, 0) / slice.length]);
  }
  return out;
}
