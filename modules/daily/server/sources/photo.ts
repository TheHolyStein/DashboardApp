import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import type { ImageSnapshot } from '../../manifest.js';
import { ingestImage } from '../images.js';
import { plainText } from '../text.js';
import { NEVER_ABORTED, type DailySource } from './types.js';

const Src = z.object({ source: z.string() }).partial();
const Feed = z.object({
  image: z.object({
    title: z.string().optional(),
    thumbnail: Src.optional(),
    image: Src.optional(),
    file_page: z.string().optional(),
    description: z.object({ text: z.string().optional() }).partial().optional(),
    artist: z.object({ text: z.string().optional(), html: z.string().optional() }).partial().optional(),
    credit: z.object({ text: z.string().optional(), html: z.string().optional() }).partial().optional(),
  }),
});

const httpsOn = (url: string | undefined, host: string): string | undefined => {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === host ? u.toString() : undefined;
  } catch {
    return undefined;
  }
};

const fileTitle = (t: string): string => t.replace(/^File:/i, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ');

export const photoSource = {
  async pick(host: HostServices, date: string, signal: AbortSignal = NEVER_ABORTED): Promise<ImageSnapshot> {
    const [y, m, d] = date.split('-');
    const res = await abortable(
      signal,
      host.http.fetch(`https://api.wikimedia.org/feed/v1/wikipedia/en/featured/${y}/${m}/${d}`, { ttlSec: 3600 }),
    );
    if (res.status !== 200) throw new DashError('upstream', `featured feed answered ${res.status}`);
    const parsed = Feed.safeParse(res.data);
    if (!parsed.success) throw new DashError('upstream', 'featured feed has no picture of the day');
    const img = parsed.data.image;
    const candidates = [httpsOn(img.image?.source, 'upload.wikimedia.org'), httpsOn(img.thumbnail?.source, 'upload.wikimedia.org')].filter(
      (u): u is string => u !== undefined,
    );
    if (candidates.length === 0) throw new DashError('upstream', 'picture of the day has no usable image URL');

    let stored: Awaited<ReturnType<typeof ingestImage>> | undefined;
    let lastErr: unknown;
    for (const url of candidates) {
      try {
        stored = await ingestImage(host, signal, url);
        break;
      } catch (err) {
        if (signal.aborted) throw err;
        lastErr = err;
      }
    }
    if (!stored) throw lastErr instanceof Error ? lastErr : new DashError('upstream', 'image failed');

    const title = plainText(img.description?.text, 160) || plainText(fileTitle(img.title ?? ''), 160) || 'Picture of the day';
    const credit = plainText([img.artist?.text ?? img.artist?.html, img.credit?.text ?? img.credit?.html].filter(Boolean).join(' / '), 200);
    const sourceUrl =
      httpsOn(img.file_page, 'commons.wikimedia.org') ??
      `https://commons.wikimedia.org/wiki/${encodeURIComponent((img.title ?? 'Main_Page').replace(/ /g, '_'))}`;
    return { kind: 'photo', title, credit, sourceUrl, ...stored, date };
  },
} satisfies DailySource;
