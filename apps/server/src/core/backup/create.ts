// Online backup of the live database, integrity check, and the failure notice. No archiving here: the shell
// part (deploy/backup/backup.sh) owns tar, zstd, age and rsync.
import { existsSync, readdirSync, statSync, statfsSync } from 'node:fs';
import path from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { uuidv7 } from '../ids.js';

export interface CopyOptions {
  dbFile: string;
  /** Existing directory; receives `dashboard.sqlite`. */
  stagingDir: string;
  backupsDir: string;
  blobsDir: string;
  /** Test seam; default reads the file system. */
  freeBytes?: (dir: string) => number;
}

function dirSize(dir: string): number {
  if (!existsSync(dir)) return 0;
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? dirSize(p) : statSync(p).size;
  }
  return total;
}

const defaultFree = (dir: string): number => {
  const s = statfsSync(dir);
  return s.bavail * s.bsize;
};

/** Checks free space, copies the database with the SQLite backup API, verifies the copy. Throws on any problem. */
export async function createBackupCopy(o: CopyOptions): Promise<{ file: string; bytes: number }> {
  if (!existsSync(o.dbFile)) throw new Error(`cannot open ${o.dbFile}: it does not exist`);
  const dbBytes = statSync(o.dbFile).size + (existsSync(`${o.dbFile}-wal`) ? statSync(`${o.dbFile}-wal`).size : 0);
  // The database copy (1x), the archive (at most database + blobs) and the encrypted copy of the archive in the
  // work directory (the same again), plus 10 % headroom.
  const blobBytes = dirSize(o.blobsDir);
  const needed = Math.ceil((3 * dbBytes + 2 * blobBytes) * 1.1);
  const free = (o.freeBytes ?? defaultFree)(o.backupsDir);
  if (free < needed) throw new Error(`not enough free space for a backup: ${free} bytes free, ${needed} needed`);

  const dest = path.join(o.stagingDir, 'dashboard.sqlite');
  const db = new BetterSqlite3(o.dbFile, { fileMustExist: true });
  try {
    db.pragma('busy_timeout = 5000');
    // One single step: SQLite restarts a copy whenever another connection writes between two steps, so a busy
    // database could never finish. In WAL mode a single step reads one consistent snapshot and writers go on.
    await db.backup(dest, { progress: () => 2_000_000_000 });
  } finally {
    db.close();
  }
  const v = verifyDatabase(dest);
  if (!v.ok) throw new Error(`integrity check of the backup copy failed: ${v.detail}`);
  return { file: dest, bytes: statSync(dest).size };
}

/** Runs `PRAGMA integrity_check` on a database file (opened read-only). Never throws. */
export function verifyDatabase(file: string): { ok: boolean; detail: string } {
  let db: BetterSqlite3.Database | undefined;
  try {
    db = new BetterSqlite3(file, { readonly: true, fileMustExist: true });
    const rows = (db.pragma('integrity_check') as Array<{ integrity_check: string }>).map((r) => r.integrity_check);
    const detail = rows.join('\n');
    return { ok: detail === 'ok', detail };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  } finally {
    db?.close();
  }
}

/**
 * One critical notification row per enabled admin, written directly in the shape core/notifications.ts uses
 * (module `core`). Deduped per user within 24 h: a repeat updates the existing row. Returns the number of admins reached.
 */
export function notifyAdmins(db: BetterSqlite3.Database, now: Date, title: string, body: string): number {
  const admins = db.prepare("SELECT id FROM users WHERE role = 'admin' AND disabled = 0").all() as Array<{ id: string }>;
  const created = now.toISOString();
  const since = new Date(now.getTime() - 24 * 3600_000).toISOString();
  const key = 'backup-failed';
  const find = db.prepare(
    "SELECT id FROM notifications WHERE module_id = 'core' AND dedupe_key = ? AND user_id = ? AND created_at >= ? ORDER BY created_at DESC LIMIT 1",
  );
  const update = db.prepare(
    "UPDATE notifications SET level = 'critical', title = ?, body = ?, created_at = ?, read_at = NULL WHERE id = ?",
  );
  const insert = db.prepare(
    `INSERT INTO notifications (id, module_id, user_id, level, title, body, title_key, body_key, vars, url, dedupe_key, created_at, read_at)
     VALUES (?, 'core', ?, 'critical', ?, ?, NULL, NULL, NULL, NULL, ?, ?, NULL)`,
  );
  db.transaction(() => {
    for (const a of admins) {
      const existing = find.get(key, a.id, since) as { id: string } | undefined;
      if (existing) update.run(title.slice(0, 200), body.slice(0, 2000), created, existing.id);
      else insert.run(uuidv7(now), a.id, title.slice(0, 200), body.slice(0, 2000), key, created);
    }
  })();
  return admins.length;
}
