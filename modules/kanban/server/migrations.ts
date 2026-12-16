import type { Migration } from '@dash/contract';

export const migrations: Migration[] = [
  {
    id: 1,
    up: `CREATE TABLE m_kanban_boards (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        pos INTEGER NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE m_kanban_columns (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL,
        name TEXT NOT NULL,
        pos INTEGER NOT NULL,
        wip INTEGER
      );
      CREATE INDEX m_kanban_columns_board ON m_kanban_columns (board_id, pos);
      CREATE TABLE m_kanban_cards (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL,
        column_id TEXT NOT NULL,
        pos INTEGER NOT NULL,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        assignee_id TEXT,
        due TEXT,
        color TEXT,
        archived INTEGER NOT NULL DEFAULT 0,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX m_kanban_cards_column ON m_kanban_cards (column_id, archived, pos);
      CREATE INDEX m_kanban_cards_board ON m_kanban_cards (board_id, archived);`,
  },
];
