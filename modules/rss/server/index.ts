import { z } from 'zod';
import { BinaryResponse, DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { settings as settingsSchema, type FeedItem, type ItemsData, type Settings, type Snapshot, type Stamp, type TileItem } from '../manifest.js';
import { storeRemoteImage, imgKey, thumbKey } from './images.js';
import { decodeFeedBytes, parseFeed, type ParsedItem } from './parse.js';

const DAY_MS = 86_400_000;
const KEEP_DAYS = 60;
const MAX_FEED_BYTES = 3_000_000;
const MAX_LIST = 100;
const IMAGE_CANDIDATES = 30;
const MAX_IMAGES_PER_RUN = 10;
const FEED_ACCEPT = 'application/rss+xml, application/atom+xml, application/rdf+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.5';
const HASH = /^[0-9a-f]{64}$/;
const REV_PREFIX = 'rev:';

const ReadBody = z.object({ ids: z.array(z.string().regex(HASH)).min(1).max(200) });
const LaterBody = z.object({ id: z.string().regex(HASH) });
const TestBody = z.object({
  url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => {
      try {
        const u = new URL(v);
        return u.protocol === 'http:' || u.protocol === 'https:';
      } catch {
        return false;
      }
    }, 'must be an http(s) URL'),
});
const ImgQuery = z.object({ thumb: z.string().max(1).optional() });

interface ItemRow {
  id: string;
  feed_url: string;
  feed_title: string;
  title: string;
  link: string | null;
  summary: string;
  published_at: string | null;
  image_hash: string | null;
  read: number;
}

const settingsOf = (instance: ModuleInstance): Settings => {
  const parsed = settingsSchema.safeParse(instance.settings ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
};

const placeholders = (n: number): string => Array.from({ length: n }, () => '?').join(',');

/** Fetches and parses one feed. Any failure is a `DashError('upstream')`. */
async function loadFeed(host: HostServices, signal: AbortSignal, url: string): Promise<{ title: string; items: ParsedItem[] }> {
  const res = await abortable(
    signal,
    host.http.fetch<Uint8Array>(url, {
      as: 'buffer',
      ttlSec: 900,
      maxBytes: MAX_FEED_BYTES,
      rule: 'publicUrl',
      timeoutMs: 15_000,
      headers: { accept: FEED_ACCEPT },
    }),
  );
  if (res.status !== 200) throw new DashError('upstream', `feed answered ${res.status}`);
  return parseFeed(decodeFeedBytes(res.data, res.headers['content-type']), url);
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let epoch = '';
  /** One revision per data owner (user id), raised right after a change becomes visible; persisted best effort. */
  const revs = new Map<string, number>();
  /** JSON of the last content pushed per instance, so a job that changed nothing does not raise the revision. */
  const lastContent = new Map<string, string>();
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('rss: setup has not run');
    return pusher;
  };
  const stampOf = (owner: string): Stamp => ({ epoch, rev: revs.get(owner) ?? 0 });
  const bump = (host: HostServices, owner: string): void => {
    const rev = (revs.get(owner) ?? 0) + 1;
    revs.set(owner, rev);
    host.store.set(`${REV_PREFIX}${owner}`, rev).catch((err: unknown) => host.log.error('rss: saving the revision failed', { err: String(err) }));
  };

  const rowsOf = (host: HostServices, instanceId: string, userId: string, limit: number): ItemRow[] =>
    host.store.db.all<ItemRow>(
      `SELECT i.id, i.feed_url, i.feed_title, i.title, i.link, i.summary, i.published_at, i.image_hash,
              (r.item_id IS NOT NULL) AS read
         FROM m_rss_items i
         LEFT JOIN m_rss_read r ON r.item_id = i.id AND r.user_id = ?
        WHERE i.instance_id = ?
        ORDER BY COALESCE(i.published_at, i.first_seen) DESC, i.id
        LIMIT ?`,
      [userId, instanceId, limit],
    );

  /** The tile snapshot: the newest `count` items; read state is the instance owner's. */
  const contentOf = (host: HostServices, instance: ModuleInstance, settings: Settings): { needsSetup: true } | { needsSetup?: undefined; items: TileItem[] } => {
    if (settings.feeds.length === 0) return { needsSetup: true };
    const rows = rowsOf(host, instance.id, instance.ownerId, settings.count);
    return {
      items: rows.map((r) => ({
        id: r.id,
        feedTitle: r.feed_title,
        title: r.title,
        publishedAt: r.published_at,
        imageHash: settings.showImages ? r.image_hash : null,
        summary: settings.showSummary ? r.summary : '',
        read: r.read === 1,
      })),
    };
  };

  /**
   * Pushes the instance's snapshot stamped with the owner's revision. The revision is raised only when the content changed
   * (or `fresh`: the caller already raised it for this change). The stamp is read before anything else can interleave.
   */
  const pushFor = (host: HostServices, instance: ModuleInstance, fresh = false): void => {
    const content = contentOf(host, instance, settingsOf(instance));
    const json = JSON.stringify(content);
    if (!fresh && lastContent.get(instance.id) !== json) bump(host, instance.ownerId);
    lastContent.set(instance.id, json);
    pusherOf().push(instance.id, { ...stampOf(instance.ownerId), ...content });
  };

  const itemsFor = (host: HostServices, instance: ModuleInstance, userId: string): ItemsData => {
    const stamp = stampOf(userId);
    const settings = settingsOf(instance);
    const rows = rowsOf(host, instance.id, userId, MAX_LIST);
    const state = new Map(
      host.store.db.all<{ url: string; error: number }>('SELECT url, error FROM m_rss_feeds WHERE instance_id = ?', [instance.id]).map((f) => [f.url, f.error === 1]),
    );
    return {
      ...stamp,
      items: rows.map(
        (row): FeedItem & { read: boolean } => ({
          id: row.id,
          feedTitle: row.feed_title,
          title: row.title,
          link: row.link,
          summary: settings.showSummary ? row.summary : '',
          publishedAt: row.published_at,
          imageHash: settings.showImages ? row.image_hash : null,
          read: row.read === 1,
        }),
      ),
      feeds: settings.feeds.map((f) => ({ url: f.url, title: f.title, error: state.get(f.url) === true })),
    };
  };

  /** Drops what belongs to feeds that are no longer configured. */
  const dropOtherFeeds = (host: HostServices, instanceId: string, urls: string[]): void => {
    const keep = placeholders(urls.length);
    const tail = urls.length > 0 ? ` AND feed_url NOT IN (${keep})` : '';
    host.store.db.run(`DELETE FROM m_rss_items WHERE instance_id = ?${tail}`, [instanceId, ...urls]);
    host.store.db.run(`DELETE FROM m_rss_feeds WHERE instance_id = ?${urls.length > 0 ? ` AND url NOT IN (${keep})` : ''}`, [instanceId, ...urls]);
  };

  const storeFeed = (host: HostServices, instanceId: string, url: string, title: string, items: ParsedItem[], nowIso: string): void => {
    host.store.db.transaction(() => {
      for (const it of items) {
        host.store.db.run(
          `INSERT INTO m_rss_items (instance_id, id, feed_url, feed_title, title, link, summary, published_at, image_url, image_hash, image_tried, first_seen)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?)
           ON CONFLICT (instance_id, id) DO UPDATE SET
             feed_url = excluded.feed_url, feed_title = excluded.feed_title, title = excluded.title, link = excluded.link,
             summary = excluded.summary, published_at = excluded.published_at,
             image_hash = CASE WHEN m_rss_items.image_url IS excluded.image_url THEN m_rss_items.image_hash ELSE NULL END,
             image_tried = CASE WHEN m_rss_items.image_url IS excluded.image_url THEN m_rss_items.image_tried ELSE 0 END,
             image_url = excluded.image_url`,
          [instanceId, it.id, url, title, it.title, it.link, it.summary, it.publishedAt, it.imageUrl, nowIso],
        );
      }
      const have = host.store.db.all<{ id: string }>('SELECT id FROM m_rss_items WHERE instance_id = ? AND feed_url = ?', [instanceId, url]);
      const fresh = new Set(items.map((i) => i.id));
      for (const { id } of have) {
        if (!fresh.has(id)) host.store.db.run('DELETE FROM m_rss_items WHERE instance_id = ? AND id = ?', [instanceId, id]);
      }
    });
  };

  const setFeedState = (host: HostServices, instanceId: string, url: string, error: boolean, nowIso: string): void => {
    host.store.db.run(
      `INSERT INTO m_rss_feeds (instance_id, url, error, checked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (instance_id, url) DO UPDATE SET error = excluded.error, checked_at = excluded.checked_at`,
      [instanceId, url, error ? 1 : 0, nowIso],
    );
  };

  const fetchImages = async (host: HostServices, signal: AbortSignal, instanceId: string, nowIso: string): Promise<void> => {
    const todo = host.store.db
      .all<{ id: string; image_url: string }>(
        `SELECT id, image_url FROM (
           SELECT id, image_url, image_hash, image_tried, COALESCE(published_at, first_seen) AS at
             FROM m_rss_items WHERE instance_id = ? ORDER BY at DESC, id LIMIT ?)
          WHERE image_url IS NOT NULL AND image_hash IS NULL AND image_tried = 0`,
        [instanceId, IMAGE_CANDIDATES],
      )
      .slice(0, MAX_IMAGES_PER_RUN);
    for (const row of todo) {
      try {
        const hash = await storeRemoteImage(host, signal, row.image_url);
        host.store.db.run(
          'INSERT INTO m_rss_img (hash, used_at) VALUES (?, ?) ON CONFLICT (hash) DO UPDATE SET used_at = excluded.used_at',
          [hash, nowIso],
        );
        host.store.db.run('UPDATE m_rss_items SET image_hash = ?, image_tried = 1 WHERE instance_id = ? AND id = ?', [hash, instanceId, row.id]);
      } catch (err) {
        if (signal.aborted) throw err;
        host.log.debug('rss: image skipped', { err: String(err) });
        host.store.db.run('UPDATE m_rss_items SET image_tried = 1 WHERE instance_id = ? AND id = ?', [instanceId, row.id]);
      }
    }
  };

  /** Read marks and image blobs nothing has referenced for 60 days go. */
  const housekeeping = async (host: HostServices, signal: AbortSignal): Promise<void> => {
    const now = host.now();
    const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY_MS).toISOString();
    host.store.db.run('DELETE FROM m_rss_read WHERE at < ?', [cutoff]);
    host.store.db.run(
      'UPDATE m_rss_img SET used_at = ? WHERE hash IN (SELECT image_hash FROM m_rss_items WHERE image_hash IS NOT NULL)',
      [now.toISOString()],
    );
    const stale = host.store.db.all<{ hash: string }>('SELECT hash FROM m_rss_img WHERE used_at < ?', [cutoff]);
    for (const { hash } of stale) {
      await abortable(signal, host.store.blob.delete(imgKey(hash)));
      await abortable(signal, host.store.blob.delete(thumbKey(hash)));
      host.store.db.run('DELETE FROM m_rss_img WHERE hash = ?', [hash]);
    }
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_rss_items (
          instance_id TEXT NOT NULL,
          id TEXT NOT NULL,
          feed_url TEXT NOT NULL,
          feed_title TEXT NOT NULL,
          title TEXT NOT NULL,
          link TEXT,
          summary TEXT NOT NULL,
          published_at TEXT,
          image_url TEXT,
          image_hash TEXT,
          image_tried INTEGER NOT NULL DEFAULT 0,
          first_seen TEXT NOT NULL,
          PRIMARY KEY (instance_id, id)
        );
        CREATE INDEX m_rss_items_feed ON m_rss_items (instance_id, feed_url);
        CREATE TABLE m_rss_feeds (
          instance_id TEXT NOT NULL,
          url TEXT NOT NULL,
          error INTEGER NOT NULL,
          checked_at TEXT NOT NULL,
          PRIMARY KEY (instance_id, url)
        );
        CREATE TABLE m_rss_read (
          user_id TEXT NOT NULL,
          item_id TEXT NOT NULL,
          at TEXT NOT NULL,
          PRIMARY KEY (user_id, item_id)
        );
        CREATE INDEX m_rss_read_at ON m_rss_read (at);
        CREATE TABLE m_rss_img (
          hash TEXT PRIMARY KEY,
          used_at TEXT NOT NULL
        );`,
      },
    ],

    async setup(host) {
      pusher = createSnapshotPusher(host);
      epoch = newId(host.now());
      revs.clear();
      lastContent.clear();
      for (const key of await host.store.keys(REV_PREFIX)) {
        const rev = await host.store.get<number>(key);
        if (typeof rev === 'number') revs.set(key.slice(REV_PREFIX.length), rev);
      }
      // Data of tiles that were removed while this module was not running.
      const live = (await host.instances()).map((i) => i.id);
      const known = host.store.db.all<{ instance_id: string }>('SELECT DISTINCT instance_id FROM m_rss_items UNION SELECT DISTINCT instance_id FROM m_rss_feeds');
      for (const { instance_id } of known) {
        if (!live.includes(instance_id)) {
          host.store.db.run('DELETE FROM m_rss_items WHERE instance_id = ?', [instance_id]);
          host.store.db.run('DELETE FROM m_rss_feeds WHERE instance_id = ?', [instance_id]);
        }
      }
    },

    onInstanceChange(kind, instance, host) {
      if (kind === 'removed') {
        host.store.db.run('DELETE FROM m_rss_items WHERE instance_id = ?', [instance.id]);
        host.store.db.run('DELETE FROM m_rss_feeds WHERE instance_id = ?', [instance.id]);
        pusherOf().forget(instance.id);
        lastContent.delete(instance.id);
      } else if (kind === 'updated') {
        const settings = settingsOf(instance);
        dropOtherFeeds(host, instance.id, settings.feeds.map((f) => f.url));
        pushFor(host, instance);
      }
      return Promise.resolve();
    },

    jobs: {
      fetch: async ({ host, instance, signal }) => {
        if (!instance) return;
        const settings = settingsOf(instance);
        if (settings.feeds.length === 0) {
          pushFor(host, instance);
          return;
        }
        const results = await Promise.allSettled(settings.feeds.map((f) => loadFeed(host, signal, f.url)));
        if (signal.aborted) throw new DashError('upstream', 'aborted');
        const nowIso = host.now().toISOString();
        let ok = 0;
        let failure: DashError | undefined;
        settings.feeds.forEach((feed, i) => {
          const res = results[i];
          if (res?.status === 'fulfilled') {
            ok++;
            storeFeed(host, instance.id, feed.url, feed.title || res.value.title, res.value.items, nowIso);
            setFeedState(host, instance.id, feed.url, false, nowIso);
          } else {
            const reason: unknown = res?.reason;
            failure = reason instanceof DashError ? reason : new DashError('upstream', 'feed failed');
            host.log.warn('rss: feed failed', { feed: feed.url, err: failure.message });
            setFeedState(host, instance.id, feed.url, true, nowIso);
          }
        });
        dropOtherFeeds(host, instance.id, settings.feeds.map((f) => f.url));
        // Every feed failed: keep the last snapshot (the error flags are stored for the detail view).
        if (ok === 0) throw failure ?? new DashError('upstream', 'no feed could be read');
        if (settings.showImages) await fetchImages(host, signal, instance.id, nowIso);
        await housekeeping(host, signal);
        pushFor(host, instance);
      },
    },

    routes(r, host) {
      r.get('/items', { level: 'view', instance: 'required' }, (req): ItemsData => {
        if (!req.instance) throw new DashError('not_found', 'Not found');
        return itemsFor(host, req.instance, req.user.id);
      });

      // Own state only (the caller's read marks), so it is a view-level write. Only ids of items that exist are stored.
      r.post('/read', { level: 'view', instance: 'required' }, async (req) => {
        if (!req.instance) throw new DashError('not_found', 'Not found');
        const parsed = ReadBody.safeParse(req.body);
        if (!parsed.success) throw new DashError('invalid', 'invalid body', parsed.error.issues);
        const at = host.now().toISOString();
        const ids = [...new Set(parsed.data.ids)];
        // Only items of the (visible) instance named by the header.
        host.store.db.run(
          `INSERT OR IGNORE INTO m_rss_read (user_id, item_id, at)
           SELECT DISTINCT ?, id, ? FROM m_rss_items WHERE instance_id = ? AND id IN (${placeholders(ids.length)})`,
          [req.user.id, at, req.instance.id, ...ids],
        );
        bump(host, req.user.id); // right after the write
        const answer = itemsFor(host, req.instance, req.user.id);
        for (const instance of await host.instances()) {
          if (instance.ownerId === req.user.id) pushFor(host, instance, true);
        }
        return answer;
      });

      // The body is parsed after the instance check, so a caller who may not see the instance gets 404, not 422.
      r.post('/later', { level: 'edit', instance: 'required' }, (req) => {
        if (!req.instance) throw new DashError('not_found', 'Not found');
        const parsed = LaterBody.safeParse(req.body);
        if (!parsed.success) throw new DashError('invalid', 'invalid body', parsed.error.issues);
        const { id } = parsed.data;
        const row = host.store.db.get<{ title: string; link: string | null; feed_title: string }>(
          'SELECT title, link, feed_title FROM m_rss_items WHERE instance_id = ? AND id = ?',
          [req.instance.id, id],
        );
        if (!row) throw new DashError('not_found', 'Not found');
        if (!row.link) throw new DashError('invalid', 'this item has no link');
        host.bus.publish('item.readLater', { title: row.title, url: row.link, source: row.feed_title, userId: req.user.id });
        return { ok: true };
      });

      // For the settings form: is this a feed, and what is it called. Failures are answered with a short reason, not the upstream text.
      r.post('/test', { level: 'edit', body: TestBody }, async (req) => {
        try {
          const feed = await loadFeed(host, new AbortController().signal, req.body.url);
          return { ok: true, title: feed.title, count: feed.items.length };
        } catch (err) {
          host.log.debug('rss: feed test failed', { err: String(err) });
          return { ok: false, title: '', count: 0 };
        }
      });

      r.get('/img/:hash', { level: 'view', query: ImgQuery }, async (req) => {
        const hash = req.params['hash'] ?? '';
        if (!HASH.test(hash)) throw new DashError('not_found', 'Not found');
        const blob = await host.store.blob.get(req.query.thumb === '1' ? thumbKey(hash) : imgKey(hash));
        if (!blob) throw new DashError('not_found', 'Not found');
        return new BinaryResponse(blob.data, 'image/webp', 'private, max-age=604800');
      });
    },
  });
}

export default createServer();
