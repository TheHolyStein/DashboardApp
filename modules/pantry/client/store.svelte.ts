import type { ModuleApi } from '@dash/contract';
import type { PantryItem, PantrySnapshot, PantryView } from '../server/snapshot.js';

export type { PantryItem, PantrySnapshot, PantryView };

/** Aisle order of the list (same categories as the basket); an unknown category is shown under "other". */
export const AISLES = ['produce', 'bakery', 'dairy', 'meat', 'frozen', 'pantry', 'spices', 'drinks', 'other'] as const;
export const aisleOf = (category: string): (typeof AISLES)[number] =>
  (AISLES as readonly string[]).includes(category) ? (category as (typeof AISLES)[number]) : 'other';

export type Failure = 'load' | 'save';

/** How much one +/- press moves, by unit. */
export function stepOf(unit: string | null): number {
  if (unit === 'g' || unit === 'ml') return 100;
  if (unit === 'kg' || unit === 'l') return 0.5;
  return 1;
}

/** "2 kg", "3", "" for an item without a quantity. */
export function qtyText(item: { qty: number | null; unit: string | null }, locale: string): string {
  if (item.qty === null) return '';
  const n = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(item.qty);
  return item.unit && item.unit !== 'piece' ? `${n} ${item.unit}` : n;
}

/** The household pantry: the page asks `GET /items` on mount and whenever the module snapshot moves. Newest answer wins. */
export class PantryStore {
  view = $state<PantryView | null>(null);
  failure = $state<Failure | null>(null);
  private seq = 0;

  constructor(
    private readonly getApi: () => ModuleApi,
    private readonly getTimeZone: () => string,
  ) {}

  private get api(): ModuleApi {
    return this.getApi();
  }

  async refresh(): Promise<void> {
    const mine = ++this.seq;
    try {
      const v = await this.api.get<PantryView>('/items', { tz: this.getTimeZone() });
      if (mine === this.seq) {
        this.view = v;
        if (this.failure === 'load') this.failure = null;
      }
    } catch {
      if (mine === this.seq) this.failure = 'load';
    }
  }

  private async mutate(call: () => Promise<unknown>, optimistic?: () => void): Promise<boolean> {
    this.failure = null;
    this.seq++;
    optimistic?.();
    let ok = true;
    try {
      await call();
    } catch {
      ok = false;
      this.failure = 'save';
    }
    await this.refresh();
    return ok;
  }

  add(item: { name: string; qty: number | null; unit: string | null; bestBefore?: string | null }): Promise<boolean> {
    return this.mutate(() => this.api.post('/items', item));
  }

  adjust(item: PantryItem, delta: number): Promise<boolean> {
    return this.mutate(
      () => this.api.post(`/items/${encodeURIComponent(item.id)}/adjust`, { delta }),
      () => this.patchLocal(item.id, { qty: Math.max(0, Math.round(((item.qty ?? 0) + delta) * 1000) / 1000) }),
    );
  }

  edit(id: string, patch: { name?: string; qty?: number | null; unit?: string | null; bestBefore?: string | null }): Promise<boolean> {
    return this.mutate(() => this.api.patch(`/items/${encodeURIComponent(id)}`, patch));
  }

  remove(id: string): Promise<boolean> {
    return this.mutate(
      () => this.api.delete(`/items/${encodeURIComponent(id)}`),
      () => {
        if (this.view) this.view = { ...this.view, items: this.view.items.filter((i) => i.id !== id) };
      },
    );
  }

  private patchLocal(id: string, patch: Partial<PantryItem>): void {
    if (this.view) this.view = { ...this.view, items: this.view.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) };
  }
}
