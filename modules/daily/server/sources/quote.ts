import { z } from 'zod';
import type { HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import type { QuoteSnapshot } from '../../manifest.js';
import { plainText } from '../text.js';
import quotes from '../quotes.json' with { type: 'json' };
import { NEVER_ABORTED, type DailySource } from './types.js';

const Zen = z.array(z.object({ q: z.string(), a: z.string() })).min(1);
const bundled = quotes as Array<{ text: string; author: string }>;

/** Day of year (1-based, UTC) of a `YYYY-MM-DD` date. */
export function dayOfYear(date: string): number {
  return Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${date.slice(0, 4)}-01-01T00:00:00Z`)) / 86_400_000) + 1;
}

export function bundledQuote(date: string): QuoteSnapshot {
  const q = bundled[dayOfYear(date) % bundled.length];
  if (!q) throw new Error('daily: no bundled quotes');
  return { kind: 'quote', text: q.text, author: q.author, date };
}

export const quoteSource = {
  async pick(host: HostServices, date: string, signal: AbortSignal = NEVER_ABORTED): Promise<QuoteSnapshot> {
    try {
      const res = await abortable(signal, host.http.fetch('https://zenquotes.io/api/today', { ttlSec: 600 }));
      if (res.status !== 200) throw new Error(`status ${res.status}`);
      const [first] = Zen.parse(res.data);
      const text = plainText(first?.q, 600);
      const author = plainText(first?.a, 120);
      // ZenQuotes answers a rate-limit notice as a "quote" from itself.
      if (!text || !author || /zenquotes/i.test(author)) throw new Error('unusable quote');
      return { kind: 'quote', text, author, date };
    } catch (err) {
      if (signal.aborted) throw err;
      host.log.warn('daily: quote upstream failed, using a bundled quote', { err: String(err) });
      return bundledQuote(date);
    }
  },
} satisfies DailySource;
