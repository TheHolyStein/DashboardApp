import type { ModuleDb } from '@dash/contract';
import type { HistoryPoint, SeriesName } from '../manifest.js';

// Bound numbers reach SQLite as REAL, so divisors are cast: `t / ?` must stay integer division.
export const MIGRATION_SAMPLES = `CREATE TABLE m_network_samples (
  series TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 0,
  t INTEGER NOT NULL,
  v REAL NOT NULL,
  PRIMARY KEY (series, tier, t)
);
CREATE TABLE m_network_outages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  start TEXT NOT NULL,
  "end" TEXT
);`;

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Retention: raw 24 h, 1-minute averages 30 days, 1-hour averages 365 days. */
export const RAW_MS = DAY;
export const MINUTE_MS = 30 * DAY;
export const HOUR_MS = 365 * DAY;
export const MAX_POINTS = 600;

export interface Sample {
  series: SeriesName;
  t: number;
  v: number;
}

/** All samples of one job run in a single transaction. */
export function insertSamples(db: ModuleDb, samples: Sample[]): void {
  if (samples.length === 0) return;
  db.transaction(() => {
    for (const s of samples) {
      db.run('INSERT OR REPLACE INTO m_network_samples (series, tier, t, v) VALUES (?, 0, ?, ?)', [s.series, s.t, s.v]);
    }
  });
}

/**
 * Rolls raw rows older than 24 h into 1-minute averages, minute rows older than 30 days into 1-hour averages, and drops
 * hour rows older than 365 days. Cut-offs are aligned to the bucket size, so a bucket is never rolled up half way.
 */
export function compact(db: ModuleDb, nowMs: number): void {
  const rawCut = Math.floor((nowMs - RAW_MS) / MINUTE) * MINUTE;
  const minuteCut = Math.floor((nowMs - MINUTE_MS) / HOUR) * HOUR;
  db.transaction(() => {
    db.run(
      `INSERT OR REPLACE INTO m_network_samples (series, tier, t, v)
       SELECT series, 1, (t / CAST(? AS INTEGER)) * CAST(? AS INTEGER), AVG(v) FROM m_network_samples WHERE tier = 0 AND t < ? GROUP BY series, t / CAST(? AS INTEGER)`,
      [MINUTE, MINUTE, rawCut, MINUTE],
    );
    db.run('DELETE FROM m_network_samples WHERE tier = 0 AND t < ?', [rawCut]);
    db.run(
      `INSERT OR REPLACE INTO m_network_samples (series, tier, t, v)
       SELECT series, 2, (t / CAST(? AS INTEGER)) * CAST(? AS INTEGER), AVG(v) FROM m_network_samples WHERE tier = 1 AND t < ? GROUP BY series, t / CAST(? AS INTEGER)`,
      [HOUR, HOUR, minuteCut, HOUR],
    );
    db.run('DELETE FROM m_network_samples WHERE tier = 1 AND t < ?', [minuteCut]);
    db.run('DELETE FROM m_network_samples WHERE tier = 2 AND t < ?', [nowMs - HOUR_MS]);
  });
}

/**
 * Points of one series in [from, to], at most `maxPoints` (default 600). The three tiers never hold the same time span
 * (compaction moves rows up), so one query reads raw, minute or hour rows as the range needs, averaged into buckets of
 * a size chosen from the range.
 */
export function history(db: ModuleDb, series: SeriesName, from: number, to: number, maxPoints = MAX_POINTS): HistoryPoint[] {
  if (to < from) return [];
  const step = Math.max(1, Math.ceil((to - from + 1) / (maxPoints - 2)));
  const rows = db.all<{ b: number; v: number }>(
    `SELECT (t / CAST(? AS INTEGER)) * CAST(? AS INTEGER) AS b, AVG(v) AS v FROM m_network_samples WHERE series = ? AND t >= ? AND t <= ? GROUP BY t / CAST(? AS INTEGER) ORDER BY b`,
    [step, step, series, from, to, step],
  );
  return rows.slice(-maxPoints).map((r): HistoryPoint => [r.b, Math.round(r.v * 100) / 100]);
}
