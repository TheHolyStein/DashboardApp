import type { HostServices, QueryArgs, QueryCtx, QueryResult } from '@dash/contract';
import { localDate, makeZone } from './buckets.js';
import { visibleItems } from './items.js';

/**
 * `dated.items`: the open and done items the user may see that are due in `[from, to)`. Sub-items are not listed
 * (their parent is). A due of 23:59 local stands for "that day" and is reported as all-day.
 */
export async function answerDated(ctx: QueryCtx, args: QueryArgs<'dated.items'>, host: HostServices): Promise<Array<QueryResult<'dated.items'>>> {
  const from = Date.parse(args.from);
  const to = Date.parse(args.to);
  const users = await host.users();
  const timeZone = users.find((u) => u.id === ctx.userId)?.timeZone ?? 'UTC';
  const zone = makeZone(timeZone);
  const label = (id: string): string | null => users.find((u) => u.id === id)?.name ?? null;
  const out: Array<QueryResult<'dated.items'>> = [];
  for (const item of visibleItems(host.store.db, ctx.userId)) {
    if (item.parentId !== null || item.due === null) continue;
    const at = Date.parse(item.due);
    if (Number.isNaN(at) || at < from || at >= to) continue;
    const p = zone.parts(at);
    out.push({
      id: item.id,
      kind: 'todo',
      title: item.title,
      start: item.due,
      end: null,
      allDay: p.h === 23 && p.mi === 59,
      icon: item.icon,
      color: null,
      done: item.done,
      createdBy: item.ownerId,
      creatorLabel: label(item.ownerId),
      href: `?p=calendar&pp.view=day&pp.date=${localDate(new Date(at), timeZone)}`,
      toggleUrl: `/api/m/todo/items/${item.id}/toggle`,
    });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}
