import type { ModuleApi } from '@dash/contract';
import type { BasketRow, BasketSnapshot, BasketView } from '../server/snapshot.js';

export type { BasketRow, BasketSnapshot, BasketView };
export type Grouping = 'aisle' | 'recipe';

/** Aisle order of the shopping list; an unknown category is shown under "other". */
export const AISLES = ['produce', 'bakery', 'dairy', 'meat', 'frozen', 'pantry', 'spices', 'drinks', 'other'] as const;
export type Aisle = (typeof AISLES)[number];
export const aisleOf = (category: string): Aisle => (AISLES as readonly string[]).includes(category) ? (category as Aisle) : 'other';

export type Failure = 'load' | 'save' | 'invalid' | 'pantry';
type Call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown) => Promise<unknown>;

/**
 * The user's own basket view. The module snapshot is only a change marker (grant-neutral); the page asks `GET /view` for the caller's
 * (own grants and time zone) and asks again whenever the snapshot changes. Rows are keyed, so the same tick arriving
 * from a push and from our own refresh is one row.
 */
export class BasketStore {
  view = $state<BasketView | null>(null);
  failure = $state<Failure | null>(null);
  private seq = 0;
  private last: { call: () => Promise<unknown>; optimistic: (() => void) | undefined } | null = null;

  constructor(
    private readonly getApi: () => ModuleApi,
    private readonly getTimeZone: () => string,
    private readonly getCall: () => Call = () => () => Promise.reject(new Error('no cross-module call')),
  ) {}

  private get api(): ModuleApi {
    return this.getApi();
  }
  private get timeZone(): string {
    return this.getTimeZone();
  }

  /** Newest answer wins: a slow older answer never overwrites a newer one. */
  async refresh(): Promise<void> {
    const mine = ++this.seq;
    try {
      const v = await this.api.get<BasketView>('/view', { tz: this.timeZone });
      if (mine === this.seq) {
        this.view = v;
        if (this.failure === 'load') this.failure = null;
      }
    } catch {
      if (mine === this.seq) this.failure = 'load';
    }
  }

  /** Resolves true when the server accepted the change. */
  private async mutate(call: () => Promise<unknown>, optimistic?: () => void): Promise<boolean> {
    this.last = { call, optimistic };
    this.failure = null;
    this.seq++; // an older refresh still in flight must not overwrite the optimistic change
    optimistic?.();
    let ok = true;
    try {
      await call();
    } catch (err) {
      ok = false;
      this.failure = (err as { code?: string } | null)?.code === 'invalid' ? 'invalid' : 'save';
    }
    await this.refresh(); // on failure too: drops the optimistic change
    return ok;
  }

  /** Runs the failed action again: a failed load loads again, a failed change is sent again. */
  async retry(): Promise<void> {
    if (this.failure === 'load' || !this.last) {
      this.failure = null;
      await this.refresh();
      return;
    }
    await this.mutate(this.last.call, this.last.optimistic);
  }

  toggleRow(row: BasketRow, done: boolean): Promise<boolean> {
    return this.mutate(
      () => this.api.post('/needs/toggle', { key: row.key, done, tz: this.timeZone }),
      () => this.patchRow(row.key, { done }),
    );
  }

  toggleGroup(id: string, on: boolean): Promise<boolean> {
    return this.mutate(
      () => this.api.post(`/groups/${encodeURIComponent(id)}/toggle`, { on }),
      () => {
        if (this.view) this.view = { ...this.view, groups: this.view.groups.map((g) => (g.id === id ? { ...g, on } : g)) };
      },
    );
  }

  addItem(item: { name: string; qty?: number | null; unit?: string | null }): Promise<boolean> {
    return this.mutate(() => this.api.post('/items', item));
  }

  removeItem(manualId: string): Promise<boolean> {
    return this.mutate(() => this.api.delete(`/items/${encodeURIComponent(manualId)}`));
  }

  setTrip(preset: string, custom?: { from: string; to: string }): Promise<boolean> {
    return this.mutate(
      () => this.api.put('/trip', { preset, ...(preset === 'custom' && custom ? custom : {}) }),
      () => {
        if (this.view) this.view = { ...this.view, trip: { ...this.view.trip, preset } };
      },
    );
  }

  /** "Buy anyway": keeps (or takes back) a row the pantry covers on this trip's list. */
  setAnyway(row: BasketRow, on: boolean): Promise<boolean> {
    return this.mutate(
      () => this.api.post('/anyway', { key: row.key, on }),
      () => this.patchRow(row.key, { anyway: on, atHome: !on }),
    );
  }

  /**
   * Ticked rows go into the pantry through the pantry's own route (it enforces the pantry grant); only when that
   * succeeds do the basket's ticks clear. A refusal keeps every tick and says so.
   */
  async putTickedIntoPantry(): Promise<boolean> {
    const bought = (this.view?.rows ?? []).filter((r) => r.done && !r.atHome);
    if (bought.length === 0) return true;
    this.failure = null;
    try {
      await this.getCall()('POST', '/api/m/pantry/items/bulk', { items: bought.map((r) => ({ name: r.name, qty: r.qty, unit: r.unit })) });
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      this.failure = code === 'forbidden' || code === 'not_found' ? 'pantry' : 'save';
      return false;
    }
    return this.mutate(() => this.api.post('/pantry/clear', { keys: bought.map((r) => r.key), tz: this.timeZone }));
  }

  newTrip(): Promise<boolean> {
    return this.mutate(() => this.api.post('/trip/new'));
  }

  private patchRow(key: string, patch: Partial<BasketRow>): void {
    if (this.view) this.view = { ...this.view, rows: this.view.rows.map((r) => (r.key === key ? { ...r, ...patch } : r)) };
  }
}

export const countOpen = (v: BasketView | null | undefined): number => (v ? v.rows.filter((r) => !r.done && !r.atHome).length : 0);

/** Rows ticked off that still need buying (rows the pantry covers never go into the pantry). */
export const tickedCount = (v: BasketView | null | undefined): number => (v ? v.rows.filter((r) => r.done && !r.atHome).length : 0);

/** "2 kg", "2–3 clove", "" for an unquantified row. */
export function qtyText(row: { qty: number | null; qtyMax: number | null; unit: string | null }, locale: string): string {
  if (row.qty === null) return '';
  const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const n = row.qtyMax !== null && row.qtyMax !== row.qty ? `${nf.format(row.qty)}–${nf.format(row.qtyMax)}` : nf.format(row.qty);
  return row.unit && row.unit !== 'piece' ? `${n} ${row.unit}` : n;
}
