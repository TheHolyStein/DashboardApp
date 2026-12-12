import { z } from 'zod';

export const DatedItem = z.object({
  id: z.string(), kind: z.string(), title: z.string(),
  start: z.string(), end: z.string().nullable(), allDay: z.boolean(),
  icon: z.string().nullable(), color: z.string().nullable(), done: z.boolean().nullable(),
  createdBy: z.string().nullable(), creatorLabel: z.string().nullable(),
  href: z.string(), toggleUrl: z.string().nullable(),
});
export const ShoppingNeed = z.object({
  key: z.string(), name: z.string(),
  qty: z.number().nullable(), qtyMax: z.number().nullable(), unit: z.string().nullable(),
  category: z.string().nullable(), groupId: z.string(), groupTitle: z.string(),
  groupDate: z.string(), createdBy: z.string().nullable(),
});
/** One thing the household has at home; `name` is normalized (lower case, no plural/adjective noise), qty and unit are null when unknown. */
export const PantryStock = z.object({ name: z.string(), qty: z.number().nullable(), unit: z.string().nullable() });
const Range = z.object({ from: z.string(), to: z.string() });   // UTC ISO, half-open

/** Cross-module query catalog. Adding a query = adding a key here. */
export const queries = {
  'dated.items':    { args: Range, result: DatedItem },
  'shopping.needs': { args: Range, result: ShoppingNeed },
  'pantry.stock':   { args: z.object({}), result: PantryStock },
} as const;
export type QueryName = keyof typeof queries;
export type QueryArgs<Q extends QueryName> = z.infer<(typeof queries)[Q]['args']>;
export type QueryResult<Q extends QueryName> = z.infer<(typeof queries)[Q]['result']>;
export interface QueryCtx { userId: string; now: Date }
export interface QueryAnswer<Q extends QueryName> { items: Array<QueryResult<Q> & { source: string }>; failed: string[] }
