import { guessCategory, parseIngredient } from '@dash/module-kit/food';
import type { Nutrition, RecipeInput } from '../recipes.js';
import { cleanText, safeHttpUrl } from './clean.js';
import { parseIsoDuration } from './duration.js';

type Obj = Record<string, unknown>;
export type Draft = Partial<RecipeInput>;
export interface Mapped {
  draft: Draft;
  imageSrc: string | null;
  keywords: string[];
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);
const MAX_ITEMS = 200;
const MAX_KEYWORDS = 50;
const MAX_STEPS = 100; // RecipeInput allows at most 100 steps
const MAX_DEPTH = 8;
const MAX_NODES = 5000; // visited nodes per walk, so a wide page cannot burn CPU

/** The text of a schema.org value: a string, a number, or an object with name/text/@value. */
function str(v: unknown, depth = 0): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  if (depth < MAX_DEPTH && isObj(v)) return str(v['text'] ?? v['name'] ?? v['@value'], depth + 1);
  return '';
}

/** Plain text of `v`, cut to `max`; the input is truncated first so a huge string never reaches the sanitiser. */
const clip = (v: unknown, max: number): string => cleanText(str(v).slice(0, max * 4), max);

function isRecipe(o: Obj): boolean {
  return list(o['@type']).some((t) => typeof t === 'string' && /(?:^|[/#:])Recipe$/i.test(t));
}

/** The first Recipe in parsed JSON-LD: the value itself, arrays, `@graph`, `mainEntity`. Gives up after `MAX_NODES` visited nodes. */
export function findRecipe(value: unknown): Obj | null {
  let budget = MAX_NODES;
  const walk = (v: unknown, depth: number): Obj | null => {
    if (depth > MAX_DEPTH || budget <= 0) return null;
    budget--;
    if (Array.isArray(v)) {
      for (const item of v.slice(0, MAX_ITEMS)) {
        const r = walk(item, depth + 1);
        if (r) return r;
        if (budget <= 0) return null;
      }
      return null;
    }
    if (!isObj(v)) return null;
    if (isRecipe(v)) return v;
    return walk(v['@graph'], depth + 1) ?? walk(v['mainEntity'], depth + 1);
  };
  return walk(value, 0);
}

/** Parses the JSON-LD script bodies; the first Recipe wins. A block that is not valid JSON is skipped with a warning. */
export function recipeFromJsonLd(blocks: string[]): { recipe: Obj | null; warnings: string[] } {
  const warnings: string[] = [];
  let recipe: Obj | null = null;
  for (const block of blocks) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(block.trim());
    } catch {
      warnings.push('invalid-json-ld');
      continue;
    }
    recipe ??= findRecipe(parsed);
  }
  return { recipe, warnings };
}

const number = (v: unknown): number | null => {
  const m = /-?\d+(?:[.,]\d+)?/.exec(str(v));
  if (!m) return null;
  const n = Number(m[0].replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000 ? n : null;
};

const round2 = (n: number): number => Math.round(n * 100) / 100;

function mapNutrition(v: unknown): Nutrition | null {
  if (!isObj(v)) return null;
  const out: Nutrition = {};
  const pick = (key: string, field: keyof Nutrition): void => {
    const n = number(v[key]);
    if (n !== null) out[field] = n;
  };
  pick('calories', 'kcal');
  pick('proteinContent', 'proteinG');
  pick('carbohydrateContent', 'carbsG');
  pick('fatContent', 'fatG');
  pick('fiberContent', 'fiberG');
  pick('sugarContent', 'sugarG');
  const sodium = number(v['sodiumContent']);
  if (sodium !== null) {
    const grams = /\d\s*g\b/i.test(str(v['sodiumContent'])) && !/mg/i.test(str(v['sodiumContent'])) ? sodium : sodium / 1000;
    out.saltG = round2(grams * 2.5);
  } else {
    pick('saltContent', 'saltG');
  }
  return Object.keys(out).length > 0 ? out : null;
}

function mapSteps(v: unknown, section: string | null, out: Array<{ section: string | null; text: string }>, depth = 0): void {
  if (depth > MAX_DEPTH) return;
  for (const item of list(v).slice(0, MAX_STEPS)) {
    if (out.length >= MAX_STEPS) return;
    if (typeof item === 'string') {
      for (const line of item.slice(0, 4000 * MAX_STEPS).split(/\r?\n|<br\s*\/?>/i).slice(0, MAX_STEPS)) {
        const text = clip(line, 4000);
        if (text && out.length < MAX_STEPS) out.push({ section, text });
      }
    } else if (isObj(item)) {
      const nested = item['itemListElement'];
      if (nested !== undefined && !isObj(item['text'])) {
        const name = clip(item['name'], 100);
        mapSteps(nested, name || section, out, depth + 1);
      } else {
        const text = clip(str(item['text']) || str(item['name']), 4000);
        if (text) out.push({ section, text });
      }
    }
  }
}

function imageOf(v: unknown): string | null {
  for (const item of list(v).slice(0, 10)) {
    if (typeof item === 'string' && item.trim()) return item;
    if (isObj(item)) {
      const u = str(item['url'] ?? item['contentUrl'] ?? item['@id']);
      if (u) return u;
    }
  }
  return null;
}

function keywordsOf(o: Obj): string[] {
  const words: string[] = [];
  for (const key of ['keywords', 'recipeCategory', 'recipeCuisine']) {
    for (const v of list(o[key]).slice(0, MAX_KEYWORDS)) for (const part of str(v).slice(0, 1000).split(',').slice(0, MAX_KEYWORDS)) words.push(clip(part, 50));
  }
  const seen = new Set<string>();
  return words.filter((w) => w && !seen.has(w.toLowerCase()) && seen.add(w.toLowerCase())).slice(0, 20);
}

/** Maps a schema.org Recipe object (from JSON-LD or microdata) to a draft; all text becomes plain text within the input limits. */
export function mapRecipe(o: Obj, baseUrl: string): Mapped {
  const draft: Draft = {};
  const title = clip(o['name'], 200);
  if (title) draft.title = title;
  const description = clip(o['description'], 5000);
  if (description) draft.description = description;

  const servings = number(list(o['recipeYield']).map(str).find((s) => /\d/.test(s)));
  if (servings !== null && servings >= 1) draft.servings = Math.min(50, Math.round(servings));

  const prep = parseIsoDuration(str(o['prepTime']));
  let cook = parseIsoDuration(str(o['cookTime']));
  const total = parseIsoDuration(str(o['totalTime']));
  if (prep !== null) draft.prepMin = prep;
  if (cook === null && prep === null && total !== null) cook = total;
  if (cook !== null) draft.cookMin = cook;

  const ingredients: NonNullable<Draft['ingredients']> = [];
  for (const v of list(o['recipeIngredient'] ?? o['ingredients']).slice(0, MAX_ITEMS)) {
    const raw = clip(v, 300);
    if (!raw) continue;
    const p = parseIngredient(raw);
    ingredients.push({
      raw,
      qty: p.qty,
      qtyMax: p.qtyMax,
      unit: p.unit,
      name: p.name.slice(0, 200),
      note: p.note ? p.note.slice(0, 200) : null,
      category: guessCategory(p.name),
    });
  }
  if (ingredients.length > 0) draft.ingredients = ingredients;

  const steps: Array<{ section: string | null; text: string }> = [];
  mapSteps(o['recipeInstructions'], null, steps);
  if (steps.length > 0) draft.steps = steps;

  const nutrition = mapNutrition(o['nutrition']);
  if (nutrition) draft.nutrition = nutrition;

  return { draft, imageSrc: safeHttpUrl(imageOf(o['image']), baseUrl), keywords: keywordsOf(o) };
}
