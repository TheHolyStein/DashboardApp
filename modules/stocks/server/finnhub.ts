import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import type { Range } from '../manifest.js';
import type { Limiter, Quote, QuoteProvider } from './provider.js';

const BASE = 'https://finnhub.io/api/v1';
const QUOTE_TTL = 240;

const QuoteBody = z.object({ c: z.number(), pc: z.number(), t: z.number().optional() });
const CandleBody = z.union([
  z.object({ s: z.literal('no_data') }),
  z.object({ s: z.literal('ok'), c: z.array(z.number()), t: z.array(z.number()) }),
]);
const SearchBody = z.object({ result: z.array(z.object({ symbol: z.string(), description: z.string() })) });

const RANGES: Record<Range, { resolution: string; spanSec: number; ttlSec: number }> = {
  // Five days back so a weekend still shows the last session; the result is cut to the last 24 h of data.
  '1d': { resolution: '15', spanSec: 5 * 86_400, ttlSec: 900 },
  '1m': { resolution: '60', spanSec: 31 * 86_400, ttlSec: 3600 },
  '1y': { resolution: 'D', spanSec: 366 * 86_400, ttlSec: 21_600 },
};

export function createFinnhub(limiter: Limiter): QuoteProvider {
  /** The key travels only in the `X-Finnhub-Token` header, never in the URL. */
  async function get<T>(host: HostServices, path: string, params: Record<string, string>, ttlSec: number, schema: z.ZodType<T>, signal?: AbortSignal): Promise<T> {
    const key = await host.secrets.get('apiKey');
    if (!key) throw new DashError('upstream', 'stocks: no API key set');
    await limiter.acquire(signal);
    const url = `${BASE}${path}?${new URLSearchParams(params).toString()}`;
    const res = await host.http.fetch<unknown>(url, { headers: { 'X-Finnhub-Token': key }, ttlSec, rule: 'host' });
    if (res.status === 429) throw new DashError('upstream', 'finnhub: rate limited');
    if (res.status < 200 || res.status >= 300) throw new DashError('upstream', `finnhub: HTTP ${res.status}`);
    const parsed = schema.safeParse(res.data);
    if (!parsed.success) throw new DashError('upstream', 'finnhub: unexpected response');
    return parsed.data;
  }

  return {
    async quote(host, symbol, signal): Promise<Quote> {
      const q = await get(host, '/quote', { symbol }, QUOTE_TTL, QuoteBody, signal);
      // Finnhub answers an unknown symbol with all zeros.
      if (q.c === 0 && q.pc === 0) throw new DashError('upstream', `finnhub: no quote for ${symbol}`);
      const at = q.t ? new Date(q.t * 1000) : host.now();
      return { price: q.c, prevClose: q.pc, at: at.toISOString(), currency: null };
    },

    async history(host, symbol, range, signal) {
      const spec = RANGES[range];
      const to = Math.floor(host.now().getTime() / 1000);
      const body = await get(
        host,
        '/stock/candle',
        { symbol, resolution: spec.resolution, from: String(to - spec.spanSec), to: String(to) },
        spec.ttlSec,
        CandleBody,
        signal,
      );
      if (body.s !== 'ok') return [];
      const points: Array<[number, number]> = [];
      for (const [i, t] of body.t.entries()) {
        const c = body.c[i];
        if (c !== undefined) points.push([t * 1000, c]);
      }
      const last = points.at(-1);
      return range === '1d' && last ? points.filter(([t]) => t >= last[0] - 86_400_000) : points;
    },

    async search(host, q, signal) {
      const body = await get(host, '/search', { q }, 3600, SearchBody, signal);
      return body.result.slice(0, 10).map((r) => ({ symbol: r.symbol, name: r.description }));
    },
  };
}
