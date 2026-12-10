const SYNODIC_DAYS = 29.530588853;
const A_NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const NAMES = ['new', 'waxing-crescent', 'first-quarter', 'waxing-gibbous', 'full', 'waning-gibbous', 'last-quarter', 'waning-crescent'] as const;

/** Name of the moon's phase from the mean lunar month; good to about half a day, enough for a name. */
export function phaseName(now: Date): (typeof NAMES)[number] {
  const months = (now.getTime() - A_NEW_MOON) / 86_400_000 / SYNODIC_DAYS;
  const phase = months - Math.floor(months);
  // The four named moments last about a day and a half each, the stretches between them the rest.
  const quarter = Math.round(phase * 4);
  if (Math.abs(phase * 4 - quarter) < 0.13) return NAMES[(quarter % 4) * 2] ?? 'new';
  return NAMES[Math.floor(phase * 4) * 2 + 1] ?? 'new';
}
