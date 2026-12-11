import { z } from 'zod';
import { BinaryResponse, DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { KINDS, settings as settingsSchema, type Kind, type Settings, type Snapshot } from '../manifest.js';
import { blobKey, HASH_RE, IMAGE_TYPE } from './images.js';
import { artSource } from './sources/art.js';
import { photoSource } from './sources/photo.js';
import { quoteSource } from './sources/quote.js';
import type { DailySource } from './sources/types.js';

export const HISTORY_LIMIT = 30;
export const BLOB_GRACE_MS = 60 * 86_400_000;
const CACHE = 'private, max-age=604800';

const sources: Record<Kind, DailySource> = { quote: quoteSource, photo: photoSource, art: artSource };
const HistoryQuery = z.object({ kind: z.enum(KINDS) });

interface ItemRow {
  id: string;
  kind: Kind;
  date: string;
  payload: string;
}

const hashesOf = (s: Snapshot): string[] => (s.kind === 'quote' ? [] : [s.imageHash, s.thumbHash]);

/** Stored settings, or the defaults when they no longer parse. */
function settingsOf(instance: { settings?: unknown }): Settings {
  const parsed = settingsSchema.safeParse(instance.settings ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
}

/** The instance owner's calendar date; the first admin's zone when the owner is unknown, else UTC (the server runs in UTC). */
async function localDate(host: HostServices, ownerId: string, signal?: AbortSignal): Promise<string> {
  const now = host.now();
  const all = signal ? await abortable(signal, host.users()) : await host.users();
  const zone = (all.find((u) => u.id === ownerId) ?? all.find((u) => u.role === 'admin'))?.timeZone ?? 'UTC';
  try {
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) return day;
  } catch {
    // unknown zone: fall through to UTC
  }
  return now.toISOString().slice(0, 10);
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('daily: setup has not run');
    return pusher;
  };

  const stored = (host: HostServices, kind: Kind, date: string): Snapshot | undefined => {
    const row = host.store.db.get<ItemRow>('SELECT id, kind, date, payload FROM m_daily_items WHERE kind = ? AND date = ?', [kind, date]);
    return row ? (JSON.parse(row.payload) as Snapshot) : undefined;
  };

  const save = (host: HostServices, snap: Snapshot): void => {
    const db = host.store.db;
    db.transaction(() => {
      db.run('INSERT OR IGNORE INTO m_daily_items (id, kind, date, payload, created_at) VALUES (?, ?, ?, ?, ?)', [
        newId(host.now()),
        snap.kind,
        snap.date,
        JSON.stringify(snap),
        host.now().toISOString(),
      ]);
      db.run(
        `DELETE FROM m_daily_items WHERE kind = ? AND id NOT IN
           (SELECT id FROM m_daily_items WHERE kind = ? ORDER BY date DESC LIMIT ?)`,
        [snap.kind, snap.kind, HISTORY_LIMIT],
      );
    });
  };

  /** Deletes blobs no stored item has referenced for 60 days. */
  const sweepBlobs = async (host: HostServices): Promise<void> => {
    const db = host.store.db;
    const live = new Set<string>();
    for (const r of db.all<{ payload: string }>('SELECT payload FROM m_daily_items')) {
      for (const h of hashesOf(JSON.parse(r.payload) as Snapshot)) live.add(h);
    }
    const now = host.now();
    for (const b of db.all<{ hash: string; unref_since: string | null }>('SELECT hash, unref_since FROM m_daily_blobs')) {
      if (live.has(b.hash)) {
        if (b.unref_since !== null) db.run('UPDATE m_daily_blobs SET unref_since = NULL WHERE hash = ?', [b.hash]);
      } else if (b.unref_since === null) {
        db.run('UPDATE m_daily_blobs SET unref_since = ? WHERE hash = ?', [now.toISOString(), b.hash]);
      } else if (now.getTime() - Date.parse(b.unref_since) > BLOB_GRACE_MS) {
        await host.store.blob.delete(blobKey(b.hash));
        db.run('DELETE FROM m_daily_blobs WHERE hash = ?', [b.hash]);
      }
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_daily_items (
          id TEXT PRIMARY KEY,
          kind TEXT NOT NULL,
          date TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE (kind, date)
        );
        CREATE TABLE m_daily_blobs (
          hash TEXT PRIMARY KEY,
          unref_since TEXT
        );`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    // A new or re-configured tile shows today's stored item at once instead of waiting for the next hourly run.
    async onInstanceChange(kind, instance, host) {
      if (kind === 'removed') {
        pusherOf().forget(instance.id);
        return;
      }
      const snap = stored(host, settingsOf(instance).kind, await localDate(host, instance.ownerId));
      if (snap) pusherOf().push(instance.id, snap);
    },

    jobs: {
      pick: async ({ host, instance, signal }) => {
        if (!instance) return;
        const settings = settingsOf(instance);
        const date = await localDate(host, instance.ownerId, signal);
        let snap = stored(host, settings.kind, date);
        if (!snap) {
          snap = await abortable(signal, sources[settings.kind].pick(host, date, signal));
          save(host, snap);
        }
        pusherOf().push(instance.id, snap);
        await sweepBlobs(host);
      },
    },

    routes(r, host) {
      r.get('/img/:hash', { level: 'view' }, async (req) => {
        const hash = req.params['hash'] ?? '';
        if (!HASH_RE.test(hash)) throw new DashError('not_found', 'Not found');
        const blob = await host.store.blob.get(blobKey(hash));
        if (!blob) throw new DashError('not_found', 'Not found');
        return new BinaryResponse(blob.data, IMAGE_TYPE, CACHE);
      });

      r.get('/history', { level: 'view', query: HistoryQuery }, (req): Snapshot[] =>
        host.store.db
          .all<ItemRow>('SELECT id, kind, date, payload FROM m_daily_items WHERE kind = ? ORDER BY date DESC LIMIT ?', [req.query.kind, HISTORY_LIMIT])
          .map((row) => JSON.parse(row.payload) as Snapshot),
      );
    },
  });
}

export default createServer();
