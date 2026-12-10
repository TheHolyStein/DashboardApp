import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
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
      for (let i = 0; i < 50; i++) wr.run('y'.repeat(200));
    }, 1);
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

describe('free space', () => {
  it('counts the encrypted copy too: the old two-copies threshold is no longer enough', async () => {
    const dir = tmp();
    const file = path.join(dir, 'd.sqlite');
    const db = openDb(file);
    db.exec('CREATE TABLE t (v TEXT)');
    db.close();
    const blobs = path.join(dir, 'blobs');
    mkdirSync(blobs);
    writeFileSync(path.join(blobs, 'x'), Buffer.alloc(100_000));
    const dbBytes = statSync(file).size;
    const old = Math.ceil((2 * dbBytes + 100_000) * 1.1);
    const stage = path.join(dir, 'stage');
    mkdirSync(stage);
    const opts = { dbFile: file, stagingDir: stage, backupsDir: dir, blobsDir: blobs };
    await expect(createBackupCopy({ ...opts, freeBytes: () => old + 1 })).rejects.toThrow(/free space/);
    await expect(createBackupCopy({ ...opts, freeBytes: () => Math.ceil((3 * dbBytes + 2 * 100_000) * 1.1) + 1 })).resolves.toBeDefined();
  });
});

describe('retention', () => {
  it('retention keeps 7 daily + 4 weekly', () => {
    const all: string[] = [];
    for (let i = 0; i < 60; i++) all.push(archiveName(new Date(NOW.getTime() - i * 86400_000)));
    // an older second archive on the newest day must go
    const dup = at('2026-12-10T01:00:00Z');
    all.push(dup);
    const { keep, remove } = chooseRetention(all);
    for (const d of all.slice(0, 7)) expect(keep).toContain(d); // Dec 10 .. Dec 4
    expect(keep).toContain(at('2026-11-29T03:30:00Z')); // newest of ISO week 48
    expect(keep).toContain(at('2026-11-22T03:30:00Z')); // newest of ISO week 47
    // week 50 and 49 are already covered by the daily ones (Dec 7-10, Dec 4-6)
    expect(keep).toHaveLength(9);
    expect(remove).toContain(dup);
    expect(keep.length + remove.length).toBe(all.length);
  });

  it('a long gap deletes nothing: the window counts archives, not calendar days from now', () => {
    const all = [];
    for (let i = 0; i < 10; i++) all.push(at(`2026-10-${String(i + 1).padStart(2, '0')}T03:30:00Z`));
    // box off for 40 days, then a new archive on 2026-12-10
    const fresh = at('2026-12-10T03:30:00Z');
    const r = chooseRetention([...all, fresh], fresh);
    // before the fix all 10 old archives were removed (the 7-day window was counted back from now)
    expect(r.keep).toEqual(expect.arrayContaining([fresh, ...all.slice(3)]));
    expect(r.remove.length).toBeLessThanOrEqual(3);
  });

  it('a clock far in the past does not delete good archives; the run just made is always kept', () => {
    const good: string[] = [];
    for (let i = 0; i < 7; i++) good.push(at(`2026-12-0${i + 1}T03:30:00Z`));
    const wrong = at('2020-01-01T00:00:00Z'); // made today by a box whose clock says 2020
    const r = chooseRetention([...good, wrong], wrong);
    expect(r.remove).toEqual([]);
    expect(r.keep).toContain(wrong);
  });

  it('with 12 daily archives only the newest 7 days plus 4 weeks survive, whatever the clock', () => {
    const all: string[] = [];
    for (let i = 0; i < 40; i++) all.push(archiveName(new Date(Date.UTC(2026, 9, 1 + i, 3, 30))));
    const r = chooseRetention(all);
    expect(r.keep.length).toBeGreaterThanOrEqual(7);
    expect(r.keep.length).toBeLessThanOrEqual(11);
    expect(r.keep).toContain(all[all.length - 1]);
  });

  it('archives stamped in the future (clock was ahead) never take day or week slots once 7 real ones exist', () => {
    const future = Array.from({ length: 7 }, (_, i) => at(`2036-01-0${i + 1}T03:30:00Z`));
    const real = Array.from({ length: 10 }, (_, i) => at(`2026-12-${String(i + 1).padStart(2, '0')}T03:30:00Z`));
    const current = real[9] as string;
    const r = chooseRetention([...future, ...real], current);
    expect([...r.keep].sort()).toEqual(real.slice(3).sort()); // Dec 4-10; Dec 1-3 are outside 7 days and the same week as Dec 6
    expect([...r.remove].sort()).toEqual([...future, ...real.slice(0, 3)].sort());
    expect(r.keep).toContain(current);
  });

  it('future-stamped archives are kept while fewer than 7 real ones exist, and the run\'s own archive always is', () => {
    const future = Array.from({ length: 7 }, (_, i) => at(`2036-01-0${i + 1}T03:30:00Z`));
    const real = Array.from({ length: 3 }, (_, i) => at(`2026-12-0${i + 1}T03:30:00Z`));
    const r = chooseRetention([...future, ...real], real[2]);
    expect(r.remove).toEqual([]);
    const r2 = chooseRetention([...future, ...real, at('2026-12-04T03:30:00Z'), at('2026-12-05T03:30:00Z'), at('2026-12-06T03:30:00Z'), at('2026-12-07T03:30:00Z')], at('2026-12-07T03:30:00Z'));
    expect(r2.remove).toEqual(expect.arrayContaining(future));
    expect(r2.keep).toContain(at('2026-12-07T03:30:00Z'));
  });

  it('ignores names that are not ours and never removes the newest', () => {
    const odd = ['pre-1.0.0-abc-20261001T000000Z.sqlite', 'notes.txt', '.dash-20261210T033000Z.tar.zst.tmp'];
    const old = at('2025-01-01T00:00:00Z');
    const r = chooseRetention([...odd, old]);
    expect(r.keep).toEqual([old]);
    expect(r.remove).toEqual([]);
  });

  it('remote: only our names older than 30 days, never the newest', () => {
    const a = (d: string): string => `${at(d)}.age`;
    const list = [a('2026-12-09T03:30:00Z'), a('2026-11-05T03:30:00Z'), a('2026-11-01T03:30:00Z'), 'stranger.tar.zst.age', 'dash-x.tar.zst.age'];
    const eight = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08'].map((d) => a(`${d}T03:30:00Z`));
    expect(expiredRemote([...list, ...eight], NOW).sort()).toEqual([a('2026-11-01T03:30:00Z'), a('2026-11-05T03:30:00Z')].sort());
    const all = [a('2026-09-01T00:00:00Z'), a('2026-09-02T00:00:00Z')];
    expect(expiredRemote(all, NOW)).toEqual([]);
  });

  it('remote: always keeps the newest 7 whatever their age (long gap or wrong clock)', () => {
    const a = (d: number): string => `${at(`2026-06-${String(d).padStart(2, '0')}T03:30:00Z`)}.age`;
    const names = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(a);
    expect(expiredRemote(names, NOW).sort()).toEqual([a(1), a(2), a(3)]);
    // a clock far in the past: nothing is old
    expect(expiredRemote(names, new Date('2020-01-01T00:00:00Z'))).toEqual([]);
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
    const days = Array.from({ length: 10 }, (_, i) => at(`2026-12-${String(i + 1).padStart(2, '0')}T03:30:00Z`));
    const jan = ['2026-01-02', '2026-01-09', '2026-01-16'].map((d) => at(`${d}T03:30:00Z`));
    const sibling = `${days[9]}.age`; // not ours to prune
    for (const f of [...days, ...jan, sibling]) writeFileSync(path.join(backups, f), 'x');
    const out: string[] = [];
    const code = await backupMain(['prune'], { DASH_DATA_DIR: dir }, { stdout: (s) => out.push(s) });
    expect(code).toBe(0);
    // 7 newest days; weeks: Dec 7-10 and Nov 30-Dec 6 are covered, then Jan 16 and Jan 9; Dec 1-3 and Jan 2 go
    const gone = [days[0], days[1], days[2], jan[0]];
    expect(readdirSync(backups).sort()).toEqual([...others, ...days.slice(3), jan[1], jan[2], sibling].sort());
    expect(out.join('').split('\n').filter(Boolean).sort()).toEqual(gone.sort());
  });

  it('prune --keep protects the archive the run just made even with a wrong clock', async () => {
    const dir = tmp();
    const backups = path.join(dir, 'backups');
    mkdirSync(backups);
    const made = at('2020-01-01T00:00:00Z');
    const good = [at('2026-12-01T03:30:00Z'), at('2026-12-02T03:30:00Z')];
    for (const f of [made, ...good]) writeFileSync(path.join(backups, f), 'x');
    expect(await backupMain(['prune', '--keep', made], { DASH_DATA_DIR: dir }, { stdout: () => undefined })).toBe(0);
    expect(readdirSync(backups).sort()).toEqual([made, ...good].sort());
  });

  it('prune-remote reads names on stdin and prints the expired ones', async () => {
    const out: string[] = [];
    const a = (d: string): string => `${at(d)}.age`;
    const code = await backupMain(['prune-remote'], {}, {
      now: () => NOW,
      stdout: (s) => out.push(s),
      stdin: () => Promise.resolve([...Array.from({ length: 7 }, (_, i) => a(`2026-12-0${i + 1}T03:30:00Z`)), a('2026-01-01T00:00:00Z')].join('\n')),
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
