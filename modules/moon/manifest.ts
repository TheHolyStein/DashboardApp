import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export type PhaseName =
  | 'new'
  | 'waxing-crescent'
  | 'first-quarter'
  | 'waxing-gibbous'
  | 'full'
  | 'waning-gibbous'
  | 'last-quarter'
  | 'waning-crescent';

/** Per-instance settings. The tide point is a coast position; tide times are model estimates, not for navigation. */
export const settings = z.object({
  showTides: z.boolean().default(false),
  tidePoint: z
    .object({
      name: z.string().trim().min(1).max(80),
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .nullable()
    .default(null),
});
export type Settings = z.infer<typeof settings>;

/** Module-wide config. `home` gives rise and set times; without it the moon phase still shows. */
export const config = z.object({
  home: z
    .object({
      lat: z.number().min(-90).max(90),
      lon: z.number().min(-180).max(180),
    })
    .optional()
    .meta({ label: 'Home location' }),
});
export type Config = z.infer<typeof config>;

/** Moon values shared by the tile and the detail view. Times are UTC ISO-8601; rise and set are of the UTC day. */
export type MoonBase = {
  phase: number;
  illumination: number;
  name: PhaseName;
  rise: string | null;
  set: string | null;
  nextFull: string;
  nextNew: string;
};

/** A high or low water, UTC ISO-8601 time and metres above mean sea level. */
export type TideExtreme = { at: string; kind: 'high' | 'low'; heightM: number };

/** One day of the month view: the phase sampled at 12:00 UTC. */
export type DayPhase = { date: string; phase: number; illumination: number; name: PhaseName };

export type Snapshot = MoonBase & {
  /** True when the home location is in the southern hemisphere (the disc is drawn as seen from there). */
  southern: boolean;
  tide: { place: string; next: TideExtreme[] } | null;
};

/** Body of `GET /detail`. */
export type DetailData = {
  moon: MoonBase;
  /** Every day of the current UTC month, phase sampled at 12:00 UTC. */
  month: DayPhase[];
  tide: {
    place: string;
    series: Array<[t: string, heightM: number]>;
    extremes: TideExtreme[];
  } | null;
};

export default defineManifest({
  id: 'moon',
  name: 'Moon',
  description: 'Moon phase, illumination, rise and set, and next full and new moon. Tides for a coast point from Open-Meteo Marine.',
  version: '0.1.0',
  icon: 'moon',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 2, h: 2 }, min: { w: 1, h: 1 }, max: { w: 6, h: 4 } },
  settings,
  config,
  levels: ['view'],
  jobs: [
    { name: 'moon', intervalSec: 600, mode: 'always', per: 'module' },
    { name: 'tides', intervalSec: 10800, mode: 'whenViewed', per: 'instance' },
  ],
  publishes: ['moon.updated'],
  subscribes: [],
  outbound: [{ kind: 'host', host: 'marine-api.open-meteo.com' }],
});
