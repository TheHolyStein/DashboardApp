import type { Migration } from '@dash/contract';

// `source_key` is unique so a re-emitted request upserts; a deleted request item keeps its row (tombstone) so the
// request cannot bring it back. `m_basket_state` ticks needs from providers by `shopping.needs` key; `m_basket_off`
// holds the groups (plan entries) switched off for this trip; `m_basket_trip` is the one household trip row.
export const migrations: Migration[] = [
  {
    id: 1,
    up: `CREATE TABLE m_basket_items (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      qty REAL,
      unit TEXT,
      category TEXT NOT NULL,
      note TEXT,
      source_key TEXT UNIQUE,
      created_by TEXT,
      created_at TEXT NOT NULL,
      done INTEGER NOT NULL DEFAULT 0,
      done_at TEXT,
      done_by TEXT,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX m_basket_items_live ON m_basket_items (deleted, done);
    CREATE TABLE m_basket_state (
      key TEXT PRIMARY KEY,
      done INTEGER NOT NULL,
      done_by TEXT,
      done_at TEXT
    );
    CREATE TABLE m_basket_off (group_id TEXT PRIMARY KEY);
    CREATE TABLE m_basket_trip (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      preset TEXT NOT NULL,
      from_date TEXT,
      to_date TEXT,
      started_at TEXT NOT NULL
    );`,
  },
  // "Buy anyway": merged rows (by key) that stay on the list although the pantry covers them, per trip.
  { id: 2, up: `CREATE TABLE m_basket_anyway (key TEXT PRIMARY KEY);` },
];
