import type { CardColor, ColumnDto } from '../server/model.js';

/** Today's local date `YYYY-MM-DD` in `timeZone` at epoch ms `at`. */
export function localDate(at: number, timeZone: string): string {
  const p: Record<string, string> = {};
  for (const part of new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(at))) {
    p[part.type] = part.value;
  }
  return `${p['year']}-${p['month']}-${p['day']}`;
}

/** A due date `YYYY-MM-DD` as an instant that shows the same calendar day in UTC (format it with timeZone UTC). */
export const dueInstant = (due: string): string => `${due}T12:00:00Z`;

export const overLimit = (c: ColumnDto): boolean => c.wip !== null && c.cards.length > c.wip;

export const COLOR_VAR: Record<CardColor, string> = {
  red: '#c0392b', orange: '#d9730d', yellow: '#c9a400', green: '#2e8b57', blue: '#2f6fd0', violet: '#7e57c2',
};
