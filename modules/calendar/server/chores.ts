import type { EventPayload, HostServices, ModuleDb, UserId } from '@dash/contract';
import type { OccurrenceDto } from './dto.js';

/** The virtual calendar's id. It has no row in m_calendar_calendars and is never offered over CalDAV. */
export const CHORES_ID = 'chores';
export const CHORES_NAME = 'Chores';
const CHORES_COLOR = '#10b981';
const KEEP_DAYS = 60;
const DAY_MS = 86_400_000;

/** Whether the module's kv key `showChores` is `true`. */
export async function choresEnabled(host: HostServices): Promise<boolean> {
  return (await host.store.get<unknown>('showChores')) === true;
}

/** Stores the latest summary of one user and date (chores only) and drops what is older than 60 days. */
export function recordSummary(db: ModuleDb, now: Date, s: EventPayload<'todo.day.summary'>): void {
  const items = s.due.filter((d) => d.list === 'chores').map((d) => ({ id: d.id, title: d.title }));
  const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString().slice(0, 10);
  db.transaction(() => {
    if (items.length === 0) db.run('DELETE FROM m_calendar_chores WHERE user_id = ? AND date = ?', [s.userId, s.date]);
    else {
      db.run(
        `INSERT INTO m_calendar_chores (user_id, date, items_json) VALUES (?, ?, ?)
         ON CONFLICT (user_id, date) DO UPDATE SET items_json = excluded.items_json`,
        [s.userId, s.date, JSON.stringify(items)],
      );
    }
    db.run('DELETE FROM m_calendar_chores WHERE date < ?', [cutoff]);
  });
}

/** The user's own chores in `[from, to)` as read-only all-day events. */
export function choreEvents(db: ModuleDb, userId: UserId, from: Date, to: Date): OccurrenceDto[] {
  const lo = new Date(from.getTime() - DAY_MS).toISOString().slice(0, 10);
  const hi = to.toISOString().slice(0, 10);
  const rows = db.all<{ date: string; items_json: string }>(
    'SELECT date, items_json FROM m_calendar_chores WHERE user_id = ? AND date >= ? AND date <= ? ORDER BY date',
    [userId, lo, hi],
  );
  const out: OccurrenceDto[] = [];
  for (const row of rows) {
    const startMs = Date.parse(`${row.date}T00:00:00.000Z`);
    const endMs = startMs + DAY_MS;
    if (!(startMs < to.getTime() && endMs > from.getTime())) continue;
    const end = new Date(endMs).toISOString();
    for (const item of JSON.parse(row.items_json) as Array<{ id: string; title: string }>) {
      out.push({
        uid: `chore:${item.id}`,
        calendarId: CHORES_ID,
        etag: '',
        recurrenceId: null,
        title: item.title,
        displayTitle: item.title,
        description: '',
        location: '',
        start: row.date,
        end: end.slice(0, 10),
        startUtc: new Date(startMs).toISOString(),
        endUtc: end,
        allDay: true,
        timeZone: 'floating',
        rrule: null,
        seriesStart: row.date,
        seriesEnd: end.slice(0, 10),
        tags: ['chore'],
        mentions: [],
        color: CHORES_COLOR,
        editable: false,
      });
    }
  }
  return out;
}
