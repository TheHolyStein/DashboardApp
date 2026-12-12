import type { Migration } from '@dash/contract';

// `key` is the normalized name (what the basket matches on); `best_before` is a civil date (YYYY-MM-DD) or null.
export const migrations: Migration[] = [
  {
    id: 1,
    up: `CREATE TABLE m_pantry_items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      key TEXT NOT NULL,
      qty REAL,
      unit TEXT,
      category TEXT NOT NULL,
      best_before TEXT,
      created_by TEXT,
      created_at TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX m_pantry_items_key ON m_pantry_items (key);`,
  },
];
