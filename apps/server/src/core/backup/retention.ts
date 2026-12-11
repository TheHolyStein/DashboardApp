// Backup retention: pure functions over archive file names. Only names of the exact form
// `dash-<YYYYMMDDTHHMMSSZ>.tar.zst` (optionally `.age`) are ever considered; everything else is invisible here.

const LOCAL = /^dash-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.zst$/;
const REMOTE = /^dash-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.zst\.age$/;
const DAY_MS = 86_400_000;
export const REMOTE_RETENTION_DAYS = 30;
const REMOTE_MIN_KEPT = 7;
const DAYS_KEPT = 7;
const WEEKS_KEPT = 4;

const pad = (n: number): string => String(n).padStart(2, '0');

export function archiveName(at: Date): string {
  return (
    `dash-${at.getUTCFullYear()}${pad(at.getUTCMonth() + 1)}${pad(at.getUTCDate())}` +
    `T${pad(at.getUTCHours())}${pad(at.getUTCMinutes())}${pad(at.getUTCSeconds())}Z.tar.zst`
  );
}

function parse(name: string, re: RegExp): Date | null {
  const m = re.exec(name);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t : null;
}

const dayKey = (t: Date): string => t.toISOString().slice(0, 10);

/** ISO week key `YYYY-Www` (week-year aware). */
function weekKey(t: Date): string {
  const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()));
  const dow = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dow); // the Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / DAY_MS + 1) / 7);
  return `${year}-W${pad(week)}`;
}

export interface Retention {
  keep: string[];
  remove: string[];
}

/**
 * Walks the archives newest first and keeps the newest archive of each of the first 7 distinct UTC days and of
 * the first 4 distinct ISO weeks that actually occur. The clock is deliberately not an input: a long gap or a
 * wrong system clock must never make good archives look old. Always kept: the newest archive by name and
 * `current`, the archive the running backup has just made (with a wrong clock it need not be the newest).
 *
 * Archives stamped AFTER `current` (the clock was wrong ahead) never take day or week slots, or they would hold
 * them forever and every real night would be deleted the next night. They are kept while fewer than 7 archives
 * stamped at or before `current` exist, and deleted after that.
 * Names that are not archives are not returned.
 */
export function chooseRetention(names: readonly string[], current?: string): Retention {
  const items = names
    .map((name) => ({ name, t: parse(name, LOCAL) }))
    .filter((x): x is { name: string; t: Date } => x.t !== null)
    .sort((a, b) => b.t.getTime() - a.t.getTime() || (a.name < b.name ? 1 : -1));
  const cur = current === undefined ? null : parse(current, LOCAL);
  const isFuture = (t: Date): boolean => cur !== null && t.getTime() > cur.getTime();
  const realCount = items.filter((x) => !isFuture(x.t)).length;
  const days = new Set<string>();
  const weeks = new Set<string>();
  const keep: string[] = [];
  const remove: string[] = [];
  let firstReal = true;
  for (const { name, t } of items) {
    if (isFuture(t)) {
      (realCount < DAYS_KEPT ? keep : remove).push(name);
      continue;
    }
    const dk = dayKey(t);
    const wk = weekKey(t);
    let k = firstReal || name === current;
    firstReal = false;
    if (!days.has(dk) && days.size < DAYS_KEPT) {
      days.add(dk);
      k = true;
    }
    if (!weeks.has(wk) && weeks.size < WEEKS_KEPT) {
      weeks.add(wk);
      k = true;
    }
    (k ? keep : remove).push(name);
  }
  return { keep, remove };
}

/**
 * Remote copies older than 30 days (by the time stamp in the name). The newest 7 copies are kept whatever their
 * age, so a long gap or a wrong clock cannot empty the NAS.
 */
export function expiredRemote(names: readonly string[], now: Date): string[] {
  const items = names
    .map((name) => ({ name, t: parse(name, REMOTE) }))
    .filter((x): x is { name: string; t: Date } => x.t !== null)
    .sort((a, b) => b.t.getTime() - a.t.getTime());
  const limit = now.getTime() - REMOTE_RETENTION_DAYS * DAY_MS;
  return items.slice(REMOTE_MIN_KEPT).filter((x) => x.t.getTime() < limit).map((x) => x.name);
}
