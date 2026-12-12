import type { HostServices } from '@dash/contract';
import { localDateOf, planBetween, type Slot } from './plan.js';

export interface TileSnapshot {
  today: Array<{ slot: Slot; title: string; recipeId: string }>;
}

/** The household's meals for today; the household zone is the first admin's (else the first user's, else UTC). */
export async function buildSnapshot(host: HostServices): Promise<TileSnapshot> {
  const users = await host.users();
  const zone = (users.find((u) => u.role === 'admin') ?? users[0])?.timeZone ?? 'UTC';
  const today = localDateOf(host.now().getTime(), zone);
  return { today: planBetween(host.store.db, today, today).map((e) => ({ slot: e.slot, title: e.recipeTitle, recipeId: e.recipeId })) };
}

/** Local date of "today" in the household zone, for pruning plan entries of a deleted recipe. */
export async function householdToday(host: HostServices): Promise<string> {
  const users = await host.users();
  const zone = (users.find((u) => u.role === 'admin') ?? users[0])?.timeZone ?? 'UTC';
  return localDateOf(host.now().getTime(), zone);
}
