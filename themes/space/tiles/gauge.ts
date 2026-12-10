/** Position of the current temperature between today's extremes, 0..1; the middle when they are equal. */
export function gaugeFraction(now: number, min: number, max: number): number {
  return max <= min ? 0.5 : Math.min(1, Math.max(0, (now - min) / (max - min)));
}

/** Hours from now until the next precipitation, when that is within the twelve hours of the ring; else null. */
export function precipHour(at: string | undefined, now: Date): number | null {
  if (at === undefined) return null;
  const hours = Math.floor((Date.parse(at) - now.getTime()) / 3_600_000);
  return Number.isNaN(hours) || hours >= 12 ? null : Math.max(0, hours);
}
