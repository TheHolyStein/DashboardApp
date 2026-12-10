// `cli backup <command>`: the TypeScript half of the nightly backup (deploy/backup/backup.sh is the shell half).
//
//   create <stagingDir>        online-backup the database into <stagingDir>/dashboard.sqlite and check it
//   verify <file.sqlite>       PRAGMA integrity_check on a database file (used by restore.sh)
//   prune [--keep <name>]      local retention: delete dash-*.tar.zst outside the newest 7 days + 4 weeks (counted over the
//                              archives that exist, not from the clock); --keep names the archive just made; prints what it deleted
//   prune-remote               reads remote file names on stdin, prints the ones to delete (30 days, never the newest)
//   notify <title> <body>      critical notification for every enabled admin (a row, written directly)
//
// Resolves to the exit code. Problems go to stderr; nothing here ever touches files that are not ours.
import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import BetterSqlite3 from 'better-sqlite3';
import { createBackupCopy, notifyAdmins, verifyDatabase } from './backup/create.js';
import { chooseRetention, expiredRemote } from './backup/retention.js';
import { loadConfig } from './config.js';

export interface BackupIo {
  now?: () => Date;
  stdout?: (s: string) => void;
  stderr?: (s: string) => void;
  stdin?: () => Promise<string>;
}

async function readAllStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

export async function backupMain(args: string[], env: NodeJS.ProcessEnv, io: BackupIo = {}): Promise<number> {
  const now = io.now ?? ((): Date => new Date());
  const out = io.stdout ?? ((s: string): void => void process.stdout.write(s));
  const err = io.stderr ?? ((s: string): void => void process.stderr.write(s));
  const [command, ...rest] = args;
  try {
    const config = loadConfig(env);
    const dbFile = join(config.dataDir, 'dashboard.sqlite');
    const backupsDir = join(config.dataDir, 'backups');
    switch (command) {
      case 'create': {
        const stagingDir = rest[0];
        if (!stagingDir) throw new Error('usage: backup create <stagingDir>');
        const r = await createBackupCopy({ dbFile, stagingDir, backupsDir, blobsDir: join(config.dataDir, 'blobs') });
        out(`${r.file}\n`);
        return 0;
      }
      case 'verify': {
        const file = rest[0];
        if (!file) throw new Error('usage: backup verify <file.sqlite>');
        const v = verifyDatabase(file);
        if (!v.ok) {
          err(`integrity check failed for ${file}: ${v.detail}\n`);
          return 1;
        }
        out('ok\n');
        return 0;
      }
      case 'prune': {
        if (!existsSync(backupsDir)) return 0;
        const k = rest.indexOf('--keep');
        const victims = chooseRetention(readdirSync(backupsDir), k >= 0 ? rest[k + 1] : undefined).remove;
        for (const n of victims) {
          unlinkSync(join(backupsDir, n));
          out(`${n}\n`);
        }
        return 0;
      }
      case 'prune-remote': {
        const text = await (io.stdin ?? readAllStdin)();
        const names = text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
        for (const n of expiredRemote(names, now())) out(`${n}\n`);
        return 0;
      }
      case 'notify': {
        const [title, body] = rest;
        if (!title) throw new Error('usage: backup notify <title> [body]');
        const db = new BetterSqlite3(dbFile, { fileMustExist: true });
        try {
          db.pragma('busy_timeout = 5000');
          notifyAdmins(db, now(), title, body ?? '');
        } finally {
          db.close();
        }
        return 0;
      }
      default:
        throw new Error('usage: backup create <stagingDir> | verify <file> | prune | prune-remote | notify <title> [body]');
    }
  } catch (e) {
    err(`backup ${command ?? ''}: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }
}
