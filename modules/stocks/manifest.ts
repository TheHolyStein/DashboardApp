import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const SYMBOL_RE = /^[A-Z0-9.\-:]{1,15}$/;
export const symbol = z.string().regex(SYMBOL_RE, 'upper-case letters, digits, . - :');
export const RANGES = ['1d', '1m', '1y'] as const;
export type Range = (typeof RANGES)[number];

/** Module-wide (admin) config. The API key is the declared secret `apiKey`, never a config value. */
export const config = z.object({
  provider: z.enum(['finnhub']).default('finnhub').meta({ label: 'Quote provider' }),
});
export type Config = z.infer<typeof config>;

/** Per-instance settings. */
export const settings = z.object({
  symbols: z.array(symbol).min(1).max(15).default(['AAPL', 'MSFT']).meta({ label: 'Symbols' }),
  showSparkline: z.boolean().default(true).meta({ label: 'Show sparkline' }),
});
export type Settings = z.infer<typeof settings>;

/** `changePct` is a fraction: (price - prevClose) / prevClose, so 0.0132 is +1.32 %. `spark` is `[epoch ms, price]`. */
export type Snapshot = {
  needsSetup?: true;
  quotes: Array<{ symbol: string; price: number; changePct: number; spark: Array<[number, number]> }>;
};

/** Body of `GET /history`: `[epoch ms, price]`. */
export type HistoryData = { symbol: string; range: Range; points: Array<[number, number]> };
export type SearchData = { results: Array<{ symbol: string; name: string }> };
export type Direction = 'above' | 'below';
export type ThresholdRow = { symbol: string; direction: Direction; price: number; armed: boolean };
export type ThresholdsData = { thresholds: ThresholdRow[] };

export default defineManifest({
  id: 'stocks',
  name: 'Stocks',
  description: 'Share prices with a daily change and sparkline, and alerts when a price crosses a line you set.',
  version: '0.1.0',
  icon: 'stocks',
  scope: 'user',
  multiInstance: true,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 6 }, staleAfterSec: 3600 },
  settings,
  config,
  levels: ['view', 'edit'],
  jobs: [
    // Up to 30 requests/minute upstream: 15 symbols with a sparkline take about a minute.
    { name: 'quotes', intervalSec: 300, mode: 'whenViewed', per: 'module', timeoutSec: 120 },
    { name: 'watch', intervalSec: 900, mode: 'always', per: 'module', timeoutSec: 120 },
  ],
  publishes: ['stock.threshold'],
  subscribes: [],
  outbound: [{ kind: 'host', host: 'finnhub.io' }],
  secrets: [{ name: 'apiKey', label: 'Finnhub API key' }],
});
