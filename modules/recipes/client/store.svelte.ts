/* eslint-disable svelte/prefer-svelte-reactivity -- pure date arithmetic, no reactive state */
import type { ModuleApi } from '@dash/contract';
import type { Tag as UiTag } from '@dash/ui';
import { scale, type Unit } from '@dash/module-kit/food';

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const SLOTS: readonly Slot[] = ['breakfast', 'lunch', 'dinner', 'snack'];

export interface ApiTag { id: string; name: string; colour: string | null }
export interface Nutrition { kcal?: number; proteinG?: number; carbsG?: number; fatG?: number; fiberG?: number; sugarG?: number; saltG?: number }
export interface Ingredient {
  id?: string; section: string | null; raw: string; qty: number | null; qtyMax: number | null; unit: Unit | null; name: string; note: string | null;
}
export interface Recipe {
  id: string; title: string; description: string | null; servings: number; prepMin: number | null; cookMin: number | null;
  sourceUrl: string | null; imageUrl: string | null; nutrition: Nutrition | null; ingredients: Ingredient[];
  steps: Array<{ section: string | null; text: string }>; tagIds: string[]; version: number;
}
export interface RecipeCard { id: string; title: string; imageUrl: string | null; prepMin: number | null; cookMin: number | null; tagIds: string[]; servings: number }
export interface LeftoverLink { id: string; day: string; slot: Slot; servings: number }
export interface PlanEntry {
  id: string; recipeId: string; recipeTitle: string; date: string; slot: Slot; servings: number; note: string | null; createdBy: string;
  /** Id of the planned meal this entry is the leftovers of. */
  leftoverOf?: string | null; leftovers?: LeftoverLink[]; nutrition?: Nutrition | null;
}

/** What the editor starts from: a saved recipe, or an import draft (nothing saved yet). */
export interface Draft {
  title: string; description?: string | null; servings: number; prepMin?: number | null; cookMin?: number | null; sourceUrl?: string | null;
  imageBlob?: string | null; imageUrl?: string | null; nutrition?: Nutrition | null;
  ingredients: Array<{ raw: string; section?: string | null; qty?: number | null; qtyMax?: number | null; unit?: Unit | null; name?: string; note?: string | null; category?: string }>; steps: Array<{ text: string; section?: string | null }>; tagIds: string[];
}
export interface ImportResult { draft: Draft; suggestedTags: string[]; warnings: string[] }

export const uiTags = (tags: ApiTag[]): UiTag[] => tags.map((t) => ({ id: t.id, name: t.name, color: t.colour ?? 'currentColor' }));

export class RecipesStore {
  tags = $state<ApiTag[]>([]);
  constructor(private readonly api: ModuleApi) {}

  async loadTags(): Promise<void> {
    try {
      this.tags = await this.api.get<ApiTag[]>('/tags');
    } catch {
      /* the tag filter stays empty; the list itself still works */
    }
  }

  async createTag(name: string): Promise<ApiTag | null> {
    const existing = this.tags.find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return existing;
    try {
      const tag = await this.api.post<ApiTag>('/tags', { name });
      this.tags = [...this.tags, tag].sort((a, b) => a.name.localeCompare(b.name));
      return tag;
    } catch {
      return null;
    }
  }
}

// ---- local dates (plan dates are calendar days in the user's zone) ----

const pad = (n: number): string => String(n).padStart(2, '0');
export const ymd = (d: Date): string => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const parts = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const isDate = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parts(s).getTime());

export function localToday(timeZone: string, nowMs: number): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(nowMs));
  } catch {
    return ymd(new Date(nowMs));
  }
}
export const addDays = (date: string, n: number): string => ymd(new Date(parts(date).getTime() + n * 86_400_000));
/** Monday of the week containing `date`. */
export const mondayOf = (date: string): string => addDays(date, -((parts(date).getUTCDay() + 6) % 7));
export function dayLabel(date: string, locale: string, style: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { weekday: style, day: 'numeric', month: style === 'long' ? 'long' : 'short', timeZone: 'UTC' }).format(parts(date));
}

// ---- quantities ----

export const fmtNum = (n: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n);

export function qtyText(qty: number | null, qtyMax: number | null, locale: string): string {
  if (qty === null) return '';
  return qtyMax !== null && qtyMax > qty ? `${fmtNum(qty, locale)}–${fmtNum(qtyMax, locale)}` : fmtNum(qty, locale);
}

/** One ingredient line at `factor` x the recipe's servings. Lines without a quantity ("Salt to taste") stay as written. */
export function scaledLine(i: Ingredient, factor: number, locale: string): string {
  if (i.qty === null) return i.raw;
  const q = qtyText(scale(i.qty, factor), i.qtyMax === null ? null : scale(i.qtyMax, factor), locale);
  const main = [q, i.unit, i.name].filter((p) => p !== null && p !== '').join(' ');
  return i.note ? `${main}, ${i.note}` : main;
}

export interface LineFields { uid: number; raw: string; qty: number | null; qtyMax: number | null; unit: Unit | null; name: string }

/** The qty · unit · name split of a line, as shown live in the editor. */
export function splitText(l: LineFields, locale: string): string {
  return [qtyText(l.qty, l.qtyMax, locale), l.unit ?? '', l.name].filter((s) => s !== '').join(' · ');
}

export const totalMin = (c: { prepMin: number | null; cookMin: number | null }): number | null =>
  c.prepMin === null && c.cookMin === null ? null : (c.prepMin ?? 0) + (c.cookMin ?? 0);

export const IMAGE_ROUTE = '/api/m/recipes/image/';
/** The stored blob name behind an image URL of this module; null for anything else. */
export const blobOf = (url: string | null | undefined): string | null => (url?.startsWith(IMAGE_ROUTE) ? url.slice(IMAGE_ROUTE.length) : null);
