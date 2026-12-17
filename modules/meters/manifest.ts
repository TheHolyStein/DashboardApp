import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Module-wide admin config. */
export const config = z.object({
  currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/)
    .transform((c) => c.toUpperCase())
    .default('EUR')
    .meta({ label: 'Currency (ISO code)' }),
  reminderDay: z.number().int().min(1).max(28).default(1).meta({ label: 'Reminder day of the month' }),
  timeZone: z
    .string()
    .trim()
    .max(64)
    .default('')
    .meta({ label: 'Household time zone', help: 'Empty = the first admin\'s time zone' }),
});
export type Config = z.infer<typeof config>;

export const METER_KINDS = ['electricity', 'gas', 'water', 'heat', 'custom'] as const;
export type MeterKind = (typeof METER_KINDS)[number];

/**
 * Units: readings are integers in thousandths of the unit (`milli`), consumption likewise. Prices are integers in
 * 1/10000 of a currency unit per unit (`priceE4`); costs and base fees are integer cents.
 */

/** What the tile needs per meter. */
export interface TileMeter {
  id: string;
  name: string;
  kind: MeterKind;
  unit: string;
  /** Time of the latest reading (ISO UTC) and its value in thousandths. */
  latestAt: string | null;
  latestMilli: number | null;
  /** Consumption in this month so far, extrapolated to now at the recent average; null without enough data. */
  monthMilli: number | null;
}
export interface Snapshot {
  currency: string;
  meters: TileMeter[];
}

export interface WireReading {
  id: string;
  at: string;
  /** Decimal string, e.g. "1234.567". */
  value: string;
  who: string;
  replaced: boolean;
  /** Consumption since the previous reading in thousandths; null for the first reading or after a replacement. */
  deltaMilli: number | null;
}
export interface MonthPoint {
  /** `YYYY-MM` in the household zone. */
  month: string;
  /** Consumption in thousandths of the unit; null when no reading span covers the month. */
  milli: number | null;
  costCents: number | null;
  /** The readings cover only part of the month. */
  partial: boolean;
}
export interface WireMeter extends TileMeter {
  /** Decimal strings: price per unit in currency units (up to 4 decimals), monthly base fee (up to 2). */
  price: string | null;
  baseFee: string;
  months: MonthPoint[];
  avgPerDayMilli: number | null;
  projectedYearMilli: number | null;
  projectedYearCostCents: number | null;
  /** Whole days of readings the average and projection are based on (at most 365). */
  basisDays: number;
  /** Newest first, at most 50. */
  readings: WireReading[];
}
export interface Overview {
  currency: string;
  timeZone: string;
  meters: WireMeter[];
}

export default defineManifest({
  id: 'meters',
  name: 'Meters',
  description: 'Shared utility meter readings with consumption per month, yearly projection, costs and a monthly reading reminder.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config,
  levels: ['view', 'edit'],
  jobs: [{ name: 'refresh', intervalSec: 3600, mode: 'always', per: 'module' }],
  publishes: [],
  subscribes: [],
  outbound: [],
});
