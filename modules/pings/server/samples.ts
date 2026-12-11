import type { ModuleDb } from '@dash/contract';

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;
export const RAW_KEEP = DAY;
export const MINUTE_KEEP = 30 * DAY;
export const HOUR_KEEP = 365 * DAY;
export const MAX_POINTS = 600;

/** `res` is the tier: 0 raw, 60 = 1-minute averages, 3600 = 1-hour averages. `t` is epoch ms. */
export const SAMPLES_SQL = `CREATE TABLE m_pings_samples (
  series TEXT NOT NULL,
  res INTEGER NOT NULL,
  t INTEGER NOT NULL,
  v REAL NOT NULL,
  PRIMARY KEY (series, res, t)
) WITHOUT ROWID;`;

const alignUp = (t: number, size: number): number => Math.ceil(t / size) * size;

/** All raw samples of one job run, in a single transaction. */
export function insertRaw(db: ModuleDb, t: number, rows: Array<{ series: string; v: number }>): void {
  if (rows.length === 0) return;
  db.transaction(() => {
    for (const r of rows) db.run('INSERT OR REPLACE INTO m_pings_samples (series, res, t, v) VALUES (?, 0, ?, ?)', [r.series, t, r.v]);
  });
}

/** Rolls raw into minute and minute into hour averages (idempotent), then deletes what outlived its tier. */
export function compact(db: ModuleDb, now: number): void {
  const rawCut = alignUp(now - RAW_KEEP, MINUTE);
  const minuteCut = alignUp(now - MINUTE_KEEP, HOUR);
  db.transaction(() => {
    db.run(
      `INSERT OR REPLACE INTO m_pings_samples (series, res, t, v)
       SELECT series, 60, (t / ${MINUTE}) * ${MINUTE}, AVG(v) FROM m_pings_samples WHERE res = 0 GROUP BY series, t / ${MINUTE}`,
    );
    db.run(
      `INSERT OR REPLACE INTO m_pings_samples (series, res, t, v)
       SELECT series, 3600, (t / ${HOUR}) * ${HOUR}, AVG(v) FROM m_pings_samples WHERE res = 60 GROUP BY series, t / ${HOUR}`,
    );
    db.run('DELETE FROM m_pings_samples WHERE res = 0 AND t < ?', [rawCut]);
    db.run('DELETE FROM m_pings_samples WHERE res = 60 AND t < ?', [minuteCut]);
    db.run('DELETE FROM m_pings_samples WHERE res = 3600 AND t < ?', [now - HOUR_KEEP]);
  });
}

/** Drops all samples of series that no longer belong to a configured target. */
export function dropSeriesNotIn(db: ModuleDb, ids: string[]): void {
  const keep = new Set(ids.flatMap((id) => [`ms:${id}`, `up:${id}`]));
  for (const { series } of db.all<{ series: string }>('SELECT DISTINCT series FROM m_pings_samples')) {
    if (!keep.has(series)) db.run('DELETE FROM m_pings_samples WHERE series = ?', [series]);
  }
}

/** The finest tier whose retention still reaches back to `from`. */
function tierCovering(from: number, now: number): 0 | 60 | 3600 {
  if (from >= now - RAW_KEEP) return 0;
  if (from >= now - MINUTE_KEEP) return 60;
  return 3600;
}

/** At most MAX_POINTS points from the finest tier that still covers `from`; longer results are averaged down. */
export function history(db: ModuleDb, series: string, from: number, to: number, now: number): Array<[number, number]> {
  const res = tierCovering(from, now);
  const rows = db.all<{ t: number; v: number }>(
    'SELECT t, v FROM m_pings_samples WHERE series = ? AND res = ? AND t >= ? AND t <= ? ORDER BY t',
    [series, res, from, to],
  );
  if (res !== 0) {
    // Coarser tiers lag behind (compact runs hourly): append the newer tiers' tail so the newest data is not missing.
    let last = rows.at(-1)?.t ?? from - 1;
    for (const finer of res === 3600 ? [60, 0] : [0]) {
      const tail = db.all<{ t: number; v: number }>(
        'SELECT t, v FROM m_pings_samples WHERE series = ? AND res = ? AND t > ? AND t <= ? ORDER BY t',
        [series, finer, last, to],
      );
      rows.push(...tail);
      last = rows.at(-1)?.t ?? last;
    }
  }
  if (rows.length <= MAX_POINTS) return rows.map((r) => [r.t, r.v]);
  const chunk = Math.ceil(rows.length / MAX_POINTS);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    out.push([
      Math.round(part.reduce((s, r) => s + r.t, 0) / part.length),
      part.reduce((s, r) => s + r.v, 0) / part.length,
    ]);
  }
  return out;
}

/** Uptime in percent (two decimals) of an `up:<id>` series over the last `windowMs`; raw samples and, beyond them, minute averages. */
export function uptime(db: ModuleDb, series: string, windowMs: number, now: number): number | null {
  const from = now - windowMs;
  const rawCut = Math.max(from, alignUp(now - RAW_KEEP, MINUTE));
  const q = (res: number, lo: number, hi: number): { n: number; s: number | null } =>
    db.get<{ n: number; s: number | null }>(
      'SELECT COUNT(*) AS n, SUM(v) AS s FROM m_pings_samples WHERE series = ? AND res = ? AND t >= ? AND t < ?',
      [series, res, lo, hi],
    ) ?? { n: 0, s: null };
  const raw = q(0, rawCut, now + 1);
  const older = from < rawCut ? q(60, from, rawCut) : { n: 0, s: null };
  const n = raw.n + older.n;
  if (n === 0) return null;
  return Math.round(((raw.s ?? 0) + (older.s ?? 0)) / n * 10000) / 100;
}
