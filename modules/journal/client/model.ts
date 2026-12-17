/** `YYYY-MM-DD` as a noon-UTC epoch in seconds: the x value of a chart point (formatted in UTC, so the day never shifts). */
export function dayPoint(date: string): number {
  return Date.parse(`${date}T12:00:00Z`) / 1000;
}

/** A rating as a chart point value (`null` leaves a gap). */
export function ratingPoints(days: { date: string; mood: number | null; energy: number | null }[], key: 'mood' | 'energy'): [number, number | null][] {
  return days.map((d) => [dayPoint(d.date), d[key]]);
}

/** The ratings 1-5 clamped from a form value, or null for "not set". */
export function parseRating(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5 ? value : null;
}
