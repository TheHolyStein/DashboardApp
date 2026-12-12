import type { Condition } from '@dash/ui/theme-tiles';

type Words = Record<Condition, string>;
/** The traveller's report on the sky, in the app's two languages; anything else gets English. */
const EN: Words = { clear: 'Fair skies on the road', cloudy: 'Clouds gather overhead', fog: 'Mist upon the way', drizzle: 'A soft rain falls', rain: 'Rain on the road', snow: 'Snow is drifting', storm: 'Thunder in the hills' };
const DE: Words = { clear: 'Klarer Himmel auf dem Weg', cloudy: 'Wolken ziehen auf', fog: 'Nebel auf dem Pfad', drizzle: 'Leiser Regen fällt', rain: 'Regen auf der Straße', snow: 'Schnee treibt dahin', storm: 'Donner in den Bergen' };

export const report = (condition: Condition, locale: string): string => (locale.toLowerCase().startsWith('de') ? DE : EN)[condition];

/** Pen strokes for each sky, in a 100 x 100 box, each a single `d` of lines and curves. Solid parts are filled in the tile. */
export const SKIES: Record<Condition, { sun?: boolean; cloud?: boolean; lines?: string }> = {
  clear: { sun: true },
  cloudy: { cloud: true, sun: false },
  fog: { cloud: true, lines: 'M14 70H86M22 78H78M30 86H70' },
  drizzle: { cloud: true, lines: 'M34 72l-3 8M50 72l-3 8M66 72l-3 8' },
  rain: { cloud: true, lines: 'M30 70l-5 14M42 72l-5 14M54 70l-5 14M66 72l-5 14M78 70l-5 14' },
  snow: { cloud: true, lines: 'M32 74v10M27 79h10M50 76v10M45 81h10M68 74v10M63 79h10' },
  storm: { cloud: true, lines: 'M54 66l-9 11h11l-8 12' },
};
