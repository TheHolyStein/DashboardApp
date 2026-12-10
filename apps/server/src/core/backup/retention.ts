// Backup retention: pure functions over archive file names. Only names of the exact form
// `dash-<YYYYMMDDTHHMMSSZ>.tar.zst` (optionally `.age`) are ever considered; everything else is invisible here.

const LOCAL = /^dash-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.zst$/;
const REMOTE = /^dash-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.zst\.age$/;
const DAY_MS = 86_400_000;
export const REMOTE_RETENTION_DAYS = 30;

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
 * Keeps the newest archive of each of the last 7 UTC days that have one, the newest of each of the last 4 ISO
 * weeks that have one, and always the newest archive overall. Names that are not archives are not returned.
 */
export function chooseRetention(names: readonly string[], now: Date): Retention {
  const items = names
    .map((name) => ({ name, t: parse(name, LOCAL) }))
    .filter((x): x is { name: string; t: Date } => x.t !== null)
    .sort((a, b) => b.t.getTime() - a.t.getTime() || (a.name < b.name ? 1 : -1));
  const days = new Set<string>();
  const weeks = new Set<string>();
  for (let i = 0; i < 7; i++) days.add(dayKey(new Date(now.getTime() - i * DAY_MS)));
  for (let i = 0; i < 4; i++) weeks.add(weekKey(new Date(now.getTime() - i * 7 * DAY_MS)));
  const seenDay = new Set<string>();
  const seenWeek = new Set<string>();
  const keep: string[] = [];
  const remove: string[] = [];
  items.forEach(({ name, t }, i) => {
    const dk = dayKey(t);
    const wk = weekKey(t);
    let k = i === 0;
    if (days.has(dk) && !seenDay.has(dk)) k = true;
    if (weeks.has(wk) && !seenWeek.has(wk)) k = true;
    if (days.has(dk)) seenDay.add(dk);
    if (weeks.has(wk)) seenWeek.add(wk);
    (k ? keep : remove).push(name);
  });
  return { keep, remove };
}

/** Remote copies older than 30 days (by the time stamp in the name), never the newest one. */
export function expiredRemote(names: readonly string[], now: Date): string[] {
  const items = names
    .map((name) => ({ name, t: parse(name, REMOTE) }))
    .filter((x): x is { name: string; t: Date } => x.t !== null)
    .sort((a, b) => b.t.getTime() - a.t.getTime());
  const limit = now.getTime() - REMOTE_RETENTION_DAYS * DAY_MS;
  return items.slice(1).filter((x) => x.t.getTime() < limit).map((x) => x.name);
}
