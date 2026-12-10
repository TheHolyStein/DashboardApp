import type { ModuleDb } from '@dash/contract';
import { upsertEvent } from '../../server/events-repo.js';
import { vevent } from './helpers.js';

/** A row written straight to the table (fast; the columns are what a real write would derive). */
export function insertRow(
  db: ModuleDb,
  cal: string,
  uid: string,
  o: { ics: string; start: string; end: string; rrule?: boolean; until?: string | null; allDay?: boolean },
): void {
  db.run(
    `INSERT INTO m_calendar_events (uid, calendar_id, recurrence_id, ics, etag, summary, dtstart_utc, dtend_utc, all_day, tzid, has_rrule, until_utc, creator_id, modified_at)
     VALUES (?, ?, '', ?, ?, 'x', ?, ?, ?, '', ?, ?, 'u1', '2027-01-01T00:00:00.000Z')`,
    [uid, cal, o.ics, `"${uid}"`, o.start, o.end, o.allDay ? 1 : 0, o.rrule ? 1 : 0, o.until === undefined ? o.end : o.until],
  );
}

export const SINGLES = 4700;
export const WEEKLIES = 313;
export const T0 = Date.UTC(2020, 0, 1, 10);
export const DAY = 86_400_000;
export const compact = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** 4700 single events (2020 to 2029) plus 313 endless weekly series with a TZID: the review's 5000-event calendar. */
export function seedBigCalendar(db: ModuleDb, cal: string, now: Date): void {
  db.transaction(() => {
    for (let i = 0; i < SINGLES; i++) {
      const start = T0 + i * 0.75 * DAY;
      insertRow(db, cal, `single-${i}`, {
        ics: vevent(`single-${i}`, 'S', compact(start), compact(start + 3_600_000)),
        start: new Date(start).toISOString(),
        end: new Date(start + 3_600_000).toISOString(),
      });
    }
  });
  for (let i = 0; i < WEEKLIES; i++) {
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//T//EN', 'BEGIN:VEVENT', `UID:weekly-${i}`, 'DTSTAMP:20200101T000000Z', 'DTSTART;TZID=Europe/Berlin:20200106T090000', 'DTEND;TZID=Europe/Berlin:20200106T100000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:W', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
    upsertEvent(db, cal, ics, { creatorId: 'u1', now });
  }
}
