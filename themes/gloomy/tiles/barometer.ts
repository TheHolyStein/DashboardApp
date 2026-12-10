import type { Condition } from '@dash/ui/theme-tiles';

export type Segment = 'storm' | 'rain' | 'change' | 'fair';
/** The dial runs from -120 (storm) to 120 degrees (fair), 60 degrees for each segment. */
export const SEGMENTS: ReadonlyArray<{ id: Segment; mid: number; label: string }> = [
  { id: 'storm', mid: -90, label: 'Storm' },
  { id: 'rain', mid: -30, label: 'Rain' },
  { id: 'change', mid: 30, label: 'Change' },
  { id: 'fair', mid: 90, label: 'Fair' },
];
const NEEDLE: Record<Condition, number> = { storm: -90, rain: -35, snow: -25, drizzle: -10, fog: 15, cloudy: 38, clear: 95 };

/** Needle angle for the condition now; in dry weather it falls the nearer the next rain is (within 12 hours). */
export function barometer(condition: Condition, hoursToRain: number | null): number {
  const base = NEEDLE[condition];
  if (hoursToRain === null || hoursToRain >= 12 || base <= 0) return base;
  return base - (1 - Math.max(0, hoursToRain) / 12) * (base - 2);
}

export const segmentAt = (angle: number): Segment => (angle < -60 ? 'storm' : angle < 0 ? 'rain' : angle < 60 ? 'change' : 'fair');
