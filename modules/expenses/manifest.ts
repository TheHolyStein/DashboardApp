import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** Admin config: the one currency of the household (ISO 4217 code, two decimals assumed). */
export const config = z.object({
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'three capital letters, e.g. EUR')
    .default('EUR')
    .meta({ label: 'Currency', help: 'ISO code of the single household currency, e.g. EUR' }),
});
export type Config = z.infer<typeof config>;

export interface BalanceRow {
  userId: string;
  name: string;
  /** Integer cents: positive = is owed money, negative = owes money. */
  cents: number;
}

/** What the tile needs (household-wide: no private data, every member sees the same balances). */
export interface Snapshot {
  currency: string;
  balances: BalanceRow[];
  last: { description: string; amount: number; payerName: string; date: string } | null;
  count: number;
}

export default defineManifest({
  id: 'expenses',
  name: 'Expenses',
  description: 'Shared household expenses: who paid what, who owes whom, and the fewest payments to settle up.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config,
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
