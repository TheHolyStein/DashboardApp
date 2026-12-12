import { z } from 'zod';
import { DashError, type ModuleDb } from '@dash/contract';
import { newId } from '@dash/module-kit';
import { guessCategory, parseIngredient, type Unit } from '@dash/module-kit/food';

const UNITS = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'piece', 'pinch', 'can', 'clove', 'bunch'] as const satisfies readonly Unit[];
const CATEGORIES = ['produce', 'dairy', 'meat', 'bakery', 'pantry', 'frozen', 'spices', 'drinks', 'other'] as const;
export const BLOB_RE = /^[A-Za-z0-9:_-]{1,100}$/;
export const IMAGE_ROUTE = '/api/m/recipes/image/';

const num = z.number().finite().min(0).max(1_000_000);
const Nutrition = z.object({
  kcal: num.optional(), proteinG: num.optional(), carbsG: num.optional(), fatG: num.optional(),
  fiberG: num.optional(), sugarG: num.optional(), saltG: num.optional(),
});
export type Nutrition = z.infer<typeof Nutrition>;

const text = (max: number) => z.string().trim().max(max);
const optText = (max: number) => text(max).nullable().optional();

export const RecipeInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: optText(5000),
  servings: z.number().int().min(1).max(50),
  prepMin: z.number().int().min(0).max(100_000).nullable().optional(),
  cookMin: z.number().int().min(0).max(100_000).nullable().optional(),
  sourceUrl: optText(2000),
  imageBlob: z.string().regex(BLOB_RE).nullable().optional(),
  nutrition: Nutrition.nullable().optional(),
  ingredients: z
    .array(
      z.object({
        section: optText(100),
        raw: text(300).min(1),
        qty: num.nullable().optional(),
        qtyMax: num.nullable().optional(),
        unit: z.enum(UNITS).nullable().optional(),
        name: optText(200),
        note: optText(200),
        category: z.enum(CATEGORIES).optional(),
      }),
    )
    .max(200),
  steps: z.array(z.object({ section: optText(100), text: text(4000).min(1) })).max(100),
  tagIds: z.array(z.string().max(64)).max(50),
});
export type RecipeInput = z.infer<typeof RecipeInput>;
export const RecipeUpdate = RecipeInput.extend({ version: z.number().int().min(1) });

export const ListQuery = z.object({ q: z.string().max(100).optional(), tags: z.string().max(2000).optional() });

export interface WireIngredient {
  id: string;
  section: string | null;
  raw: string;
  qty: number | null;
  qtyMax: number | null;
  unit: Unit | null;
  name: string;
  note: string | null;
  category: string;
}
export interface Recipe {
  id: string;
  title: string;
  description: string | null;
  servings: number;
  prepMin: number | null;
  cookMin: number | null;
  sourceUrl: string | null;
  imageUrl: string | null;
  nutrition: Nutrition | null;
  ingredients: WireIngredient[];
  steps: Array<{ id: string; section: string | null; text: string }>;
  tagIds: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}
export interface RecipeCard {
  id: string;
  title: string;
  imageUrl: string | null;
  prepMin: number | null;
  cookMin: number | null;
  tagIds: string[];
  servings: number;
}

interface Row {
  id: string; title: string; description: string | null; servings: number; prep_min: number | null; cook_min: number | null;
  source_url: string | null; image_blob: string | null; nutrition_json: string | null; created_by: string; created_at: string;
  updated_at: string; version: number;
}
const COLUMNS =
  'id, title, description, servings, prep_min, cook_min, source_url, image_blob, nutrition_json, created_by, created_at, updated_at, version';

export const imageUrl = (blob: string | null): string | null => (blob === null ? null : `${IMAGE_ROUTE}${blob}`);

function parseNutrition(json: string | null): Nutrition | null {
  if (json === null) return null;
  try {
    return Nutrition.parse(JSON.parse(json));
  } catch {
    return null;
  }
}

const orNull = (v: string | null | undefined): string | null => (v === undefined || v === null || v === '' ? null : v);

export function getRecipe(db: ModuleDb, id: string): Recipe | undefined {
  const r = db.get<Row>(`SELECT ${COLUMNS} FROM m_recipes_recipes WHERE id = ? AND deleted = 0`, [id]);
  if (!r) return undefined;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    servings: r.servings,
    prepMin: r.prep_min,
    cookMin: r.cook_min,
    sourceUrl: r.source_url,
    imageUrl: imageUrl(r.image_blob),
    nutrition: parseNutrition(r.nutrition_json),
    ingredients: db.all<WireIngredient>(
      'SELECT id, section, raw, qty, qty_max AS qtyMax, unit, name, note, category FROM m_recipes_ingredients WHERE recipe_id = ? ORDER BY pos',
      [id],
    ),
    steps: db.all<{ id: string; section: string | null; text: string }>(
      'SELECT id, section, text FROM m_recipes_steps WHERE recipe_id = ? ORDER BY pos',
      [id],
    ),
    tagIds: db.all<{ tag_id: string }>('SELECT tag_id FROM m_recipes_recipe_tags WHERE recipe_id = ? ORDER BY tag_id', [id]).map((t) => t.tag_id),
    createdBy: r.created_by,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    version: r.version,
  };
}

/** Cards of the live recipes. `q` matches title or description; `tags` (comma-separated ids) must all be present. */
export function listRecipes(db: ModuleDb, q: string | undefined, tags: string | undefined): RecipeCard[] {
  const where = ['deleted = 0'];
  const params: unknown[] = [];
  const needle = q?.trim();
  if (needle) {
    const like = `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push("(title LIKE ? ESCAPE '\\' OR description LIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  const wanted = [...new Set((tags ?? '').split(',').map((t) => t.trim()).filter((t) => t !== ''))];
  for (const t of wanted) {
    where.push('id IN (SELECT recipe_id FROM m_recipes_recipe_tags WHERE tag_id = ?)');
    params.push(t);
  }
  const rows = db.all<Row>(`SELECT ${COLUMNS} FROM m_recipes_recipes WHERE ${where.join(' AND ')} ORDER BY title COLLATE NOCASE, id`, params);
  const tagsOf = new Map<string, string[]>();
  for (const rt of db.all<{ recipe_id: string; tag_id: string }>('SELECT recipe_id, tag_id FROM m_recipes_recipe_tags ORDER BY tag_id')) {
    tagsOf.set(rt.recipe_id, [...(tagsOf.get(rt.recipe_id) ?? []), rt.tag_id]);
  }
  return rows.map((r) => ({
    id: r.id, title: r.title, imageUrl: imageUrl(r.image_blob), prepMin: r.prep_min, cookMin: r.cook_min,
    tagIds: tagsOf.get(r.id) ?? [], servings: r.servings,
  }));
}

type IngredientInput = RecipeInput['ingredients'][number];

/**
 * Structured fields win when the caller sent a quantity or a unit (an editor that shows the split sends all of them);
 * otherwise every parsed field comes from the raw line.
 */
function resolveIngredient(i: IngredientInput): Omit<WireIngredient, 'id'> {
  const parsed = parseIngredient(i.raw);
  const structured = i.qty !== undefined || i.qtyMax !== undefined || i.unit !== undefined;
  const name = orNull(i.name) ?? (parsed.name || i.raw);
  return {
    section: orNull(i.section),
    raw: i.raw,
    qty: structured ? (i.qty ?? null) : parsed.qty,
    qtyMax: structured ? (i.qtyMax ?? null) : parsed.qtyMax,
    unit: structured ? (i.unit ?? null) : parsed.unit,
    name,
    note: i.note !== undefined ? orNull(i.note) : parsed.note,
    category: i.category ?? guessCategory(name),
  };
}

function writeChildren(db: ModuleDb, id: string, input: RecipeInput, now: Date): void {
  for (const t of input.tagIds) {
    if (!db.get('SELECT 1 AS x FROM m_recipes_tags WHERE id = ?', [t])) throw new DashError('invalid', 'unknown tag');
  }
  input.ingredients.forEach((raw, pos) => {
    const i = resolveIngredient(raw);
    db.run(
      `INSERT INTO m_recipes_ingredients (id, recipe_id, pos, qty, qty_max, unit, name, note, category, raw, section)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId(now), id, pos, i.qty, i.qtyMax, i.unit, i.name, i.note, i.category, i.raw, i.section],
    );
  });
  input.steps.forEach((s, pos) =>
    db.run('INSERT INTO m_recipes_steps (id, recipe_id, pos, text, section) VALUES (?, ?, ?, ?, ?)', [newId(now), id, pos, s.text, orNull(s.section)]),
  );
  for (const t of new Set(input.tagIds)) db.run('INSERT INTO m_recipes_recipe_tags (recipe_id, tag_id) VALUES (?, ?)', [id, t]);
}

const scalars = (i: RecipeInput): unknown[] => [
  i.title, orNull(i.description), i.servings, i.prepMin ?? null, i.cookMin ?? null, orNull(i.sourceUrl), i.imageBlob ?? null,
  i.nutrition ? JSON.stringify(i.nutrition) : null,
];

export function createRecipe(db: ModuleDb, input: RecipeInput, userId: string, now: Date): Recipe {
  const id = newId(now);
  const stamp = now.toISOString();
  db.transaction(() => {
    db.run(
      `INSERT INTO m_recipes_recipes (id, title, description, servings, prep_min, cook_min, source_url, image_blob, nutrition_json, created_by, created_at, updated_at, version, deleted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      [id, ...scalars(input), userId, stamp, stamp],
    );
    writeChildren(db, id, input, now);
  });
  return getRecipe(db, id) as Recipe;
}

export function updateRecipe(db: ModuleDb, id: string, version: number, input: RecipeInput, now: Date): Recipe {
  db.transaction(() => {
    const ok =
      db.run(
        `UPDATE m_recipes_recipes SET title = ?, description = ?, servings = ?, prep_min = ?, cook_min = ?, source_url = ?, image_blob = ?,
           nutrition_json = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ? AND deleted = 0`,
        [...scalars(input), now.toISOString(), id, version],
      ).changes === 1;
    if (!ok) {
      const cur = getRecipe(db, id);
      if (!cur) throw new DashError('not_found', 'recipe not found');
      throw new DashError('conflict', 'the recipe was changed by someone else', { recipe: cur });
    }
    for (const table of ['ingredients', 'steps', 'recipe_tags']) db.run(`DELETE FROM m_recipes_${table} WHERE recipe_id = ?`, [id]);
    writeChildren(db, id, input, now);
  });
  return getRecipe(db, id) as Recipe;
}

/** Soft delete; plan entries from `today` (a local `YYYY-MM-DD`) on go with it, past ones stay as history. */
export function deleteRecipe(db: ModuleDb, id: string, today: string, now: Date): void {
  db.transaction(() => {
    db.run('UPDATE m_recipes_recipes SET deleted = 1, updated_at = ?, version = version + 1 WHERE id = ? AND deleted = 0', [now.toISOString(), id]);
    db.run('DELETE FROM m_recipes_plan WHERE recipe_id = ? AND date >= ?', [id, today]);
  });
}
