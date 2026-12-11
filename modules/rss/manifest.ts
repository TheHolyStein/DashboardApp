import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

/** An `http(s)` URL as typed into a form: trimmed, at most 500 characters. */
export const httpUrl = z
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
  }, 'must be an http(s) URL');

const feed = z.object({
  url: httpUrl.meta({ label: 'Feed URL' }),
  title: z.string().trim().max(80).meta({ label: 'Title' }),
});
export type FeedSetting = z.infer<typeof feed>;

/** Per-instance settings. An empty feed list means "not set up yet" (the schema must parse `{}` for a new tile). */
export const settings = z.object({
  feeds: z.array(feed).min(1).max(10).default([]).meta({ label: 'Feeds' }),
  count: z.number().int().min(1).max(30).default(8).meta({ label: 'Headlines on the tile' }),
  showImages: z.boolean().default(false).meta({ label: 'Show images' }),
  showSummary: z.boolean().default(true).meta({ label: 'Show summaries' }),
});
export type Settings = z.infer<typeof settings>;

/** One entry of the list. `summary` is plain text (at most 300 characters); no HTML ever reaches the client. */
export interface FeedItem {
  id: string;
  feedTitle: string;
  title: string;
  link: string | null;
  summary: string;
  publishedAt: string | null;
  imageHash: string | null;
}

export type TileItem = Pick<FeedItem, 'id' | 'feedTitle' | 'title' | 'publishedAt' | 'imageHash'> & { summary: string; read: boolean };
/** Names a boot and a per-owner revision; a client applies a payload of a new epoch always, of the same epoch when `rev` is not lower. */
export interface Stamp {
  epoch: string;
  rev: number;
}

/** What the tile needs: the newest items (read state is the tile owner's). `rev` is the owner's counter. */
export type Snapshot = Stamp & ({ needsSetup: true } | { needsSetup?: undefined; items: TileItem[] });

/** Body of `GET /items`: reader list for the calling user, with the per-feed fetch state. */
/** `rev` is the caller's own counter (unrelated to the snapshot's unless the caller owns the instance). */
export interface ItemsData extends Stamp {
  items: Array<FeedItem & { read: boolean }>;
  feeds: Array<{ url: string; title: string; error: boolean }>;
}

export default defineManifest({
  id: 'rss',
  name: 'News feeds',
  description: 'Headlines from RSS and Atom feeds you choose, with a reader view.',
  version: '0.1.0',
  icon: 'rss',
  scope: 'user',
  multiInstance: true,
  tile: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 8, h: 8 }, staleAfterSec: 7200 },
  settings,
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'fetch', intervalSec: 1800, mode: 'whenViewed', per: 'instance' }],
  publishes: ['item.readLater'],
  subscribes: [],
  outbound: [{ kind: 'publicUrl' }],
});
