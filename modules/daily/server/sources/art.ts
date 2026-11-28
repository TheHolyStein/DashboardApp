import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import type { ImageSnapshot } from '../../manifest.js';
import { ingestImage } from '../images.js';
import { plainText } from '../text.js';
import { dayNumber, NEVER_ABORTED, type DailySource } from './types.js';

const SEARCH = 'https://api.artic.edu/api/v1/artworks/search';
/** Elasticsearch refuses `from` beyond 10 000. */
const MAX_WINDOW = 9_999;

const Hit = z.object({
  id: z.number().int(),
  title: z.string().optional(),
  artist_display: z.string().nullish(),
  image_id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
  date_display: z.string().nullish(),
  credit_line: z.string().nullish(),
});
const Result = z.object({
  pagination: z.object({ total: z.number().int().min(0) }),
  data: z.array(z.unknown()),
});

const query = (from: number, limit: number): string =>
  JSON.stringify({
    query: { bool: { must: [{ term: { is_public_domain: true } }, { exists: { field: 'image_id' } }] } },
    sort: [{ id: 'asc' }],
    fields: ['id', 'title', 'artist_display', 'image_id', 'date_display', 'credit_line'],
    from,
    limit,
  });

export const artSource = {
  async pick(host: HostServices, date: string, signal: AbortSignal = NEVER_ABORTED): Promise<ImageSnapshot> {
    const search = async (from: number, limit: number): Promise<z.infer<typeof Result>> => {
      const res = await abortable(
        signal,
        host.http.fetch(SEARCH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: query(from, limit) }),
      );
      if (res.status !== 200) throw new DashError('upstream', `art search answered ${res.status}`);
      const parsed = Result.safeParse(res.data);
      if (!parsed.success) throw new DashError('upstream', 'art search answer has an unexpected shape');
      return parsed.data;
    };
    const count = await search(0, 1);
    const window = Math.min(count.pagination.total, MAX_WINDOW);
    if (window === 0) throw new DashError('upstream', 'no public-domain artworks found');
    const index = dayNumber(date) % window;
    const page = index === 0 ? count : await search(index, 1);
    const hit = Hit.safeParse(page.data[0]);
    if (!hit.success) throw new DashError('upstream', 'artwork has no usable image');
    const a = hit.data;

    const stored = await ingestImage(host, signal, `https://www.artic.edu/iiif/2/${a.image_id}/full/1686,/0/default.jpg`);
    const credit = plainText([a.artist_display, a.date_display, a.credit_line].filter(Boolean).join(', '), 240);
    return {
      kind: 'art',
      title: plainText(a.title, 160) || 'Untitled',
      credit,
      sourceUrl: `https://www.artic.edu/artworks/${a.id}`,
      ...stored,
      date,
    };
  },
} satisfies DailySource;
