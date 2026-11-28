import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const SERIES = ['cpu', 'mem', 'temp', 'disk'] as const;
export type SeriesName = (typeof SERIES)[number];

/** The live reading. Percentages are 0..100 with one decimal; `tempC` is null without a thermal zone. */
export type Snapshot = {
  /** Null until a second /proc/stat reading exists to measure against. */
  cpuPct: number | null;
  memPct: number;
  tempC: number | null;
  diskPct: number;
  uptimeSec: number;
  load1: number;
  /** UTC ISO-8601 time of the newest file in `<dataDir>/backups`; null when there is none. */
  lastBackupAt: string | null;
  appRssMb: number;
};

/** Body of `GET /history`: `points` are `[epoch ms, value]`, oldest first, at most 600. */
export type History = { series: SeriesName; points: Array<[number, number]> };

export default defineManifest({
  id: 'server-health',
  name: 'Server Health',
  description: 'CPU, memory, temperature and disk of the machine the dashboard runs on, with history and alerts.',
  version: '0.1.0',
  icon: 'server',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 }, staleAfterSec: 180 },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view'],
  jobs: [
    { name: 'sample', intervalSec: 30, mode: 'whenViewed', per: 'module' },
    { name: 'watch', intervalSec: 300, mode: 'always', per: 'module' },
    { name: 'compact', intervalSec: 3600, mode: 'always', per: 'module' },
  ],
  publishes: [],
  subscribes: [],
  outbound: [],
});
