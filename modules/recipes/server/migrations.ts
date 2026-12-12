import type { Migration } from '@dash/contract';

export const migrations: Migration[] = [
  {
    id: 1,
    up: `CREATE TABLE m_recipes_recipes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        servings INTEGER NOT NULL,
        prep_min INTEGER,
        cook_min INTEGER,
        source_url TEXT,
        image_blob TEXT,
        nutrition_json TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX m_recipes_recipes_live ON m_recipes_recipes (deleted, title);
      CREATE TABLE m_recipes_ingredients (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        pos INTEGER NOT NULL,
        qty REAL,
        qty_max REAL,
        unit TEXT,
        name TEXT NOT NULL,
        note TEXT,
        category TEXT NOT NULL,
        raw TEXT NOT NULL,
        section TEXT
      );
      CREATE INDEX m_recipes_ingredients_recipe ON m_recipes_ingredients (recipe_id, pos);
      CREATE TABLE m_recipes_steps (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        pos INTEGER NOT NULL,
        text TEXT NOT NULL,
        section TEXT
      );
      CREATE INDEX m_recipes_steps_recipe ON m_recipes_steps (recipe_id, pos);
      CREATE TABLE m_recipes_tags (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        colour TEXT
      );
      CREATE TABLE m_recipes_recipe_tags (
        recipe_id TEXT NOT NULL,
        tag_id TEXT NOT NULL,
        PRIMARY KEY (recipe_id, tag_id)
      );
      CREATE INDEX m_recipes_recipe_tags_tag ON m_recipes_recipe_tags (tag_id);
      CREATE TABLE m_recipes_plan (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        date TEXT NOT NULL,
        slot TEXT NOT NULL,
        servings INTEGER NOT NULL,
        note TEXT,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX m_recipes_plan_date ON m_recipes_plan (date);`,
  },
  {
    id: 2,
    up: `ALTER TABLE m_recipes_plan ADD COLUMN leftover_of TEXT;
      CREATE INDEX m_recipes_plan_leftover ON m_recipes_plan (leftover_of);`,
  },
];
