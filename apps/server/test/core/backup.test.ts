import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { backupMain } from '../../src/core/backup-cli.ts';
import { createBackupCopy, notifyAdmins, verifyDatabase } from '../../src/core/backup/create.ts';
import { archiveName, chooseRetention, expiredRemote } from '../../src/core/backup/retention.ts';
import { loadConfig } from '../../src/core/config.ts';
import { createProbes } from '../../src/core/doctor-probes.ts';
import { openDb } from '../../src/core/db.ts';
import { migrateCore } from '../../src/core/migrate.ts';

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(path.join(tmpdir(), 'dash-bk-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const NOW = new Date('2026-12-10T03:30:00.000Z');
const at = (iso: string): string => archiveName(new Date(iso));

describe('backup copy', () => {
  it('backup of a database under concurrent writes passes integrity_check', async () => {
    const dir = tmp();
    const file = path.join(dir, 'dashboard.sqlite');
    const db = openDb(file);
    db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)');
    const ins = db.prepare('INSERT INTO t (v) VALUES (?)');
    db.transaction(() => {
      for (let i = 0; i < 5000; i++) ins.run('x'.repeat(200));
    })();
    const writer = new BetterSqlite3(file);
    writer.pragma('busy_timeout = 5000');
    const wr = writer.prepare('INSERT INTO t (v) VALUES (?)');
    const timer = setInterval(() => {
      for (let i = 0; i < 10; i++) wr.run('y'.repeat(200));
    }, 5);
    const staging = path.join(dir, 'stage');
    mkdirSync(staging);
    try {
      const out = await createBackupCopy({ dbFile: file, stagingDir: staging, backupsDir: dir, blobsDir: path.join(dir, 'blobs') });
      expect(verifyDatabase(out.file)).toEqual({ ok: true, detail: 'ok' });
    } finally {
      clearInterval(timer);
      writer.close();
      db.close();
    }
  });

  it('refuses a missing database and writes nothing', async () => {
    const dir = tmp();
    const stage = path.join(dir, 'stage');
    mkdirSync(stage);
    await expect(
      createBackupCopy({ dbFile: path.join(dir, 'nope.sqlite'), stagingDir: stage, backupsDir: dir, blobsDir: path.join(dir, 'b') }),
    ).rejects.toThrow(/cannot open|does not exist/i);
    expect(readdirSync(stage)).toEqual([]);
  });

  it('refuses when the disk is too full', async () => {
    const dir = tmp();
    const file = path.join(dir, 'd.sqlite');
    const db = openDb(file);
    db.exec('CREATE TABLE t (v TEXT)');
    db.close();
    await expect(
      createBackupCopy({ dbFile: file, stagingDir: dir, backupsDir: dir, blobsDir: path.join(dir, 'b'), freeBytes: () => 10 }),
    ).rejects.toThrow(/free space/);
  });
});

describe('retention', () => {
  it('retention keeps 7 daily + 4 weekly', () => {
    const all: string[] = [];
    for (let i = 0; i < 60; i++) all.push(archiveName(new Date(NOW.getTime() - i * 86400_000)));
    // an older second archive on the newest day must go
    const dup = at('2026-12-10T01:00:00Z');
    all.push(dup);
    const { keep, remove } = chooseRetention(all, NOW);
    for (const d of all.slice(0, 7)) expect(keep).toContain(d); // Dec 10 .. Dec 4
    expect(keep).toContain(at('2026-11-29T03:30:00Z')); // newest of ISO week 48
    expect(keep).toContain(at('2026-11-22T03:30:00Z')); // newest of ISO week 47
    // week 50 and 49 are already covered by the daily ones (Dec 7-10, Dec 4-6)
    expect(keep).toHaveLength(9);
    expect(remove).toContain(dup);
    expect(keep.length + remove.length).toBe(all.length);
  });

  it('ignores names that are not ours and never removes the newest', () => {
    const odd = ['pre-1.0.0-abc-20261001T000000Z.sqlite', 'notes.txt', '.dash-20261210T033000Z.tar.zst.tmp'];
    const old = at('2025-01-01T00:00:00Z');
    const r = chooseRetention([...odd, old], NOW);
    expect(r.keep).toEqual([old]);
    expect(r.remove).toEqual([]);
  });

  it('remote: only our names older than 30 days, never the newest', () => {
    const a = (d: string): string => `${at(d)}.age`;
    const list = [a('2026-12-09T03:30:00Z'), a('2026-11-05T03:30:00Z'), a('2026-11-01T03:30:00Z'), 'stranger.tar.zst.age', 'dash-x.tar.zst.age'];
    expect(expiredRemote(list, NOW).sort()).toEqual([a('2026-11-01T03:30:00Z'), a('2026-11-05T03:30:00Z')].sort());
    const all = [a('2026-09-01T00:00:00Z'), a('2026-09-02T00:00:00Z')];
    expect(expiredRemote(all, NOW)).toEqual([a('2026-09-01T00:00:00Z')]);
  });
});

describe('verify and failure handling', () => {
  it('corrupt backup is detected and reported, old backups untouched', async () => {
    const dir = tmp();
    const backups = path.join(dir, 'backups');
    mkdirSync(backups);
    const old = path.join(backups, at('2026-12-09T03:30:00Z'));
    writeFileSync(old, 'old archive');
    const bad = path.join(dir, 'bad.sqlite');
    writeFileSync(bad, Buffer.concat([Buffer.from('SQLite format 3\0'), Buffer.alloc(8192, 7)]));
    expect(verifyDatabase(bad).ok).toBe(false);

    const errs: string[] = [];
    const code = await backupMain(['verify', bad], { DASH_DATA_DIR: dir }, { stderr: (s) => errs.push(s) });
    expect(code).toBe(1);
    expect(errs.join('')).toMatch(/integrity|not a database|malformed|corrupt/i);
    expect(existsSync(old)).toBe(true);
    expect(readdirSync(backups)).toEqual([path.basename(old)]);
  });

  it('prune deletes only archives outside the keep set and leaves other files alone', async () => {
    const dir = tmp();
    const backups = path.join(dir, 'backups');
    mkdirSync(backups);
    const others = ['pre-1.0.0-abc-20261001T000000Z.sqlite', 'pre-1.0.0-abc-20261001T000000Z.rev', 'pre-1.0.0-abc-20261001T000000Z.done.sqlite'];
    for (const f of others) writeFileSync(path.join(backups, f), 'x');
    const ancient = at('2026-01-02T03:30:00Z');
    const fresh = at('2026-12-09T03:30:00Z');
    for (const f of [ancient, fresh, `${fresh}.age`]) writeFileSync(path.join(backups, f), 'x');
    const out: string[] = [];
    const code = await backupMain(['prune'], { DASH_DATA_DIR: dir }, { now: () => NOW, stdout: (s) => out.push(s) });
    expect(code).toBe(0);
    expect(readdirSync(backups).sort()).toEqual([...others, fresh, `${fresh}.age`].sort());
    expect(out.join('')).toContain(ancient);
  });

  it('prune-remote reads names on stdin and prints the expired ones', async () => {
    const out: string[] = [];
    const a = (d: string): string => `${at(d)}.age`;
    const code = await backupMain(['prune-remote'], {}, {
      now: () => NOW,
      stdout: (s) => out.push(s),
      stdin: () => Promise.resolve(`${a('2026-12-09T03:30:00Z')}\n${a('2026-01-01T00:00:00Z')}\n`),
    });
    expect(code).toBe(0);
    expect(out.join('').trim()).toBe(a('2026-01-01T00:00:00Z'));
  });

  it('create exits non-zero and logs to stderr when the database cannot be opened', async () => {
    const dir = tmp();
    const stage = path.join(dir, 'stage');
    mkdirSync(stage);
    const errs: string[] = [];
    const code = await backupMain(['create', stage], { DASH_DATA_DIR: dir }, { stderr: (s) => errs.push(s) });
    expect(code).toBe(1);
    expect(errs.join('')).toMatch(/dashboard\.sqlite/);
  });
});

describe('notify', () => {
  it('writes one critical row per enabled admin and dedupes within a day', () => {
    const dir = tmp();
    const db = openDb(path.join(dir, 'dashboard.sqlite'));
    migrateCore(db);
    const ins = db.prepare(
      "INSERT INTO users (id, name, handle, role, password_hash, prefs, disabled, created_at) VALUES (?,?,?,?, 'x', '{}', ?, '2026-01-01T00:00:00Z')",
    );
    ins.run('u1', 'Ann', 'ann', 'admin', 0);
    ins.run('u2', 'Bob', 'bob', 'admin', 1);
    ins.run('u3', 'Cy', 'cy', 'member', 0);
    expect(notifyAdmins(db, NOW, 'Backup failed', 'disk full')).toBe(1);
    expect(notifyAdmins(db, new Date(NOW.getTime() + 3600_000), 'Backup failed', 'disk full again')).toBe(1);
    const rows = db.prepare('SELECT module_id, user_id, level, title, body, dedupe_key FROM notifications').all() as Array<Record<string, string>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ module_id: 'core', user_id: 'u1', level: 'critical', title: 'Backup failed', body: 'disk full again', dedupe_key: 'backup-failed' });
    db.close();
  });
});

describe('doctor "Last backup"', () => {
  it('counts dash-*.tar.zst and .sqlite files, never temporary ones', async () => {
    const dir = tmp();
    const backups = path.join(dir, 'backups');
    mkdirSync(backups);
    const touch = (name: string, iso: string): void => {
      const f = path.join(backups, name);
      writeFileSync(f, 'x');
      utimesSync(f, new Date(iso), new Date(iso));
    };
    const probes = createProbes(loadConfig({ DASH_DATA_DIR: dir }), {});
    expect(await probes.lastBackup()).toBeNull();
    touch('.dash-20261210T033000Z.tar.zst.tmp', '2026-12-10T05:00:00Z');
    touch('.work.abc', '2026-12-10T05:00:00Z');
    expect(await probes.lastBackup()).toBeNull();
    touch('pre-1.0.0-abc-20261001T000000Z.done.sqlite', '2026-12-01T00:00:00Z');
    expect((await probes.lastBackup())?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    touch('dash-20261209T033000Z.tar.zst', '2026-12-09T03:31:00Z');
    expect((await probes.lastBackup())?.toISOString()).toBe('2026-12-09T03:31:00.000Z');
  });
});
