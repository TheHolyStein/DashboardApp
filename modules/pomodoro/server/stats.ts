import type { ModuleDb, UserId } from '@dash/contract';
import type { LabelMinutes, Stats, StatsDay } from '../manifest.js';
import { lastDays, localDay, sinceDay } from './time.js';

export interface SessionRow {
  startedAt: string;
  minutes: number;
  label: string | null;
}

/** How far back the streak looks. */
export const STREAK_DAYS = 365;
const LABEL_DAYS = 7;
const MAX_LABELS = 10;

export function logSession(db: ModuleDb, id: string, userId: UserId, startedAt: string, minutes: number, label: string | null): void {
  db.run('INSERT INTO m_pomodoro_sessions (id, user_id, started_at, minutes, label) VALUES (?, ?, ?, ?, ?)', [id, userId, startedAt, minutes, label]);
}

export function sessionsSince(db: ModuleDb, userId: UserId, sinceIso: string): SessionRow[] {
  return db
    .all<{ started_at: string; minutes: number; label: string | null }>(
      'SELECT started_at, minutes, label FROM m_pomodoro_sessions WHERE user_id = ? AND started_at >= ?',
      [userId, sinceIso],
    )
    .map((r) => ({ startedAt: r.started_at, minutes: r.minutes, label: r.label }));
}

/** Lower bound (ISO) for the rows `computeStats` needs for `today`. */
export function statsSince(today: string, days: number): string {
  return sinceDay(lastDays(today, Math.max(days, STREAK_DAYS, LABEL_DAYS))[0] ?? today);
}

/**
 * Chart days, 7-day label minutes and the goal streak, all in the owner's zone. The streak counts consecutive local
 * days with at least `goal` rounds ending today; if today is not met yet it ends yesterday. The current goal is used
 * for every past day.
 */
export function computeStats(rows: SessionRow[], today: string, timeZone: string, days: number, goal: number): Omit<Stats, 'epoch' | 'rev'> {
  const perDay = new Map<string, { minutes: number; rounds: number }>();
  const labelDays = new Set(lastDays(today, LABEL_DAYS));
  const perLabel = new Map<string, number>();
  for (const row of rows) {
    const day = localDay(new Date(row.startedAt), timeZone);
    const cur = perDay.get(day) ?? { minutes: 0, rounds: 0 };
    perDay.set(day, { minutes: cur.minutes + row.minutes, rounds: cur.rounds + 1 });
    if (row.label && labelDays.has(day)) perLabel.set(row.label, (perLabel.get(row.label) ?? 0) + row.minutes);
  }
  const chart: StatsDay[] = lastDays(today, days).map((date) => ({ date, minutes: perDay.get(date)?.minutes ?? 0, rounds: perDay.get(date)?.rounds ?? 0 }));
  const labels: LabelMinutes[] = [...perLabel]
    .map(([label, minutes]) => ({ label, minutes }))
    .sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label))
    .slice(0, MAX_LABELS);

  const history = lastDays(today, STREAK_DAYS).reverse(); // today first
  const met = (d: string): boolean => (perDay.get(d)?.rounds ?? 0) >= goal;
  let streak = 0;
  for (const d of history.slice(met(today) ? 0 : 1)) {
    if (!met(d)) break;
    streak += 1;
  }
  return { days: chart, labels, streak, today: { rounds: perDay.get(today)?.rounds ?? 0, goal } };
}
