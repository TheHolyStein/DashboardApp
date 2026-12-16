import { isoWeekStart, lastDays, splitByDay } from './time.js';

export interface TimeRow {
  project_id: string;
  start_at: string;
  end_at: string | null;
}

export interface Totals {
  today: Map<string, number>;
  week: Map<string, number>;
  /** day -> project -> ms, for the last `days` local days. */
  byDay: Map<string, Map<string, number>>;
}

const add = (m: Map<string, number>, k: string, v: number): void => void m.set(k, (m.get(k) ?? 0) + v);

/** Totals per project; a running row (`end_at` null) counts up to `nowMs`; rows spanning midnight are split by local day. */
export function aggregate(rows: TimeRow[], nowMs: number, timeZone: string, today: string, days = 14): Totals {
  const range = lastDays(today, days);
  const inRange = new Set(range);
  const weekStart = isoWeekStart(today);
  const totals: Totals = { today: new Map(), week: new Map(), byDay: new Map(range.map((d) => [d, new Map<string, number>()])) };
  for (const row of rows) {
    const start = Date.parse(row.start_at);
    const end = row.end_at === null ? nowMs : Date.parse(row.end_at);
    for (const part of splitByDay(start, end, timeZone)) {
      if (!inRange.has(part.day)) continue;
      add(totals.byDay.get(part.day) as Map<string, number>, row.project_id, part.ms);
      if (part.day === today) add(totals.today, row.project_id, part.ms);
      if (part.day >= weekStart && part.day <= today) add(totals.week, row.project_id, part.ms);
    }
  }
  return totals;
}
