import type { ModuleDb, UserId } from '@dash/contract';
import type { StatsDay } from '../manifest.js';
import { localDay } from './time.js';

export interface SessionRow {
  startedAt: string;
  minutes: number;
}

export function logSession(db: ModuleDb, id: string, userId: UserId, startedAt: string, minutes: number): void {
  db.run('INSERT INTO m_focus_sessions (id, user_id, started_at, minutes) VALUES (?, ?, ?, ?)', [id, userId, startedAt, minutes]);
}

export function sessionsSince(db: ModuleDb, userId: UserId, sinceIso: string): SessionRow[] {
  return db.all<{ started_at: string; minutes: number }>(
    'SELECT started_at, minutes FROM m_focus_sessions WHERE user_id = ? AND started_at >= ?',
    [userId, sinceIso],
  ).map((r) => ({ startedAt: r.started_at, minutes: r.minutes }));
}

/** Focus minutes per local day of the user's zone, for the given days (oldest first); days without sessions are 0. */
export function minutesByDay(rows: SessionRow[], dates: string[], timeZone: string): StatsDay[] {
  const totals = new Map<string, number>(dates.map((d) => [d, 0]));
  for (const row of rows) {
    const day = localDay(new Date(row.startedAt), timeZone);
    if (totals.has(day)) totals.set(day, (totals.get(day) ?? 0) + row.minutes);
  }
  return dates.map((date) => ({ date, minutes: totals.get(date) ?? 0 }));
}
