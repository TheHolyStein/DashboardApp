import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const CADENCES = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type Cadence = (typeof CADENCES)[number];

/** Per-instance settings. The `.meta()` blocks drive the generated settings form. */
export const settings = z.object({
  count: z.number().int().min(1).max(6).default(3).meta({ label: 'Bills shown', help: 'How many upcoming bills the tile lists' }),
});
export type Settings = z.infer<typeof settings>;

/** Admin config, module-wide. */
export const config = z.object({
  defaultCurrency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/)
    .default('EUR')
    .meta({ label: 'Default currency', help: 'Three-letter ISO code used for new bills' }),
  remindDays: z.number().int().min(0).max(30).default(3).meta({ label: 'Remind days before due', help: '0 = only on the due day' }),
});
export type Config = z.infer<typeof config>;

export interface WireBill {
  id: string;
  name: string;
  amountCents: number;
  currency: string;
  cadence: Cadence;
  /** Local date `YYYY-MM-DD`. */
  nextDue: string;
  /** Whole days from the snapshot's `today` to `nextDue` (negative = overdue). */
  days: number;
  category: string;
  autopay: boolean;
  notes: string;
  active: boolean;
}

export interface WirePayment {
  id: string;
  billId: string;
  billName: string;
  amountCents: number;
  currency: string;
  /** The due date this payment settled. */
  dueDate: string;
  paidAt: string;
  /** Name of the user who marked it paid (null when unknown). */
  paidBy: string | null;
}

export interface CurrencyTotals {
  currency: string;
  /** Monthly-normalized total of active bills, integer cents. */
  monthlyCents: number;
  /** Per category (empty string = uncategorized), integer cents, largest first. */
  categories: Array<{ category: string; cents: number }>;
}

/** The one shared snapshot: bills sorted active first then by due date, last payments, totals. */
export interface Snapshot {
  today: string;
  defaultCurrency: string;
  bills: WireBill[];
  payments: WirePayment[];
  totals: CurrencyTotals[];
}

export default defineManifest({
  id: 'bills',
  name: 'Bills',
  description: 'Shared household bills and subscriptions: due dates, mark paid, monthly totals and reminders.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings,
  config,
  levels: ['view', 'edit'],
  jobs: [{ name: 'remind', intervalSec: 3600, mode: 'always', per: 'module' }],
  publishes: ['query.changed'],
  subscribes: [],
  outbound: [],
  provides: ['dated.items'],
});
