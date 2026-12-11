import { z } from 'zod';
import { DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  RANGES,
  settings as settingsSchema,
  symbol,
  type HistoryData,
  type SearchData,
  type Settings,
  type Snapshot,
  type ThresholdsData,
} from '../manifest.js';
import { createFinnhub } from './finnhub.js';
import { createLimiter, realSleep, type QuoteProvider, type Sleep } from './provider.js';
import { applyPrices, symbolsWithThresholds, THRESHOLDS_SQL, thresholdsOf } from './thresholds.js';

const MAX_SPARK_POINTS = 40;
const MAX_THRESHOLDS_PER_USER = 30;
/** Upstream allows 30 requests a minute and a run lasts at most 120 s: 50 requests take about 70 s. */
const MAX_REQUESTS_PER_RUN = 50;
const SPARK_EVERY_MS = 30 * 60_000;

const HistoryQuery = z.object({ symbol, range: z.enum(RANGES) });
const SearchQuery = z.object({ q: z.string().trim().min(1).max(40) });
const direction = z.enum(['above', 'below']);
const ThresholdBody = z.object({ symbol, direction, price: z.number().positive().finite() });
const ThresholdKey = z.object({ symbol, direction });

type Entry = Snapshot['quotes'][number];

/** Keeps the newest point and at most `max` evenly spaced ones. */
function thin(points: Array<[number, number]>, max: number): Array<[number, number]> {
  if (points.length <= max) return points;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < max; i++) {
    const p = points[Math.round((i * (points.length - 1)) / (max - 1))];
    if (p) out.push(p);
  }
  return out;
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The day's change as a fraction of the previous close (0 when there is none). */
const changePct = (price: number, prevClose: number): number => (prevClose === 0 ? 0 : (price - prevClose) / prevClose);

export interface StocksDeps {
  /** Monotonic ms clock for the rate limiter (default `performance.now`). */
  now?: () => number;
  sleep?: Sleep;
  provider?: (limiter: ReturnType<typeof createLimiter>) => QuoteProvider;
}

export function createStocksServer(deps: StocksDeps = {}) {
  let pusher: SnapshotPusher | undefined;
  let provider: QuoteProvider | undefined;
  /** Last good entry per symbol: a symbol that fails once keeps its previous values. */
  const last = new Map<string, Entry>();
  /** When each symbol's sparkline was last fetched (ms, host clock). */
  const sparkAt = new Map<string, number>();

  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('stocks: setup has not run');
    return pusher;
  };
  const providerOf = (): QuoteProvider => {
    if (!provider) throw new Error('stocks: setup has not run');
    return provider;
  };

  const settingsOf = (instance: ModuleInstance): Settings => {
    const parsed = settingsSchema.safeParse(instance.settings ?? {});
    return parsed.success ? parsed.data : settingsSchema.parse({});
  };

  /**
   * Fetches the given symbols one after another (the limiter spaces the requests); `done(symbol)` is called after each
   * one, worked or not. Returns how many failed.
   */
  async function fetchAll(
    host: HostServices,
    signal: AbortSignal,
    symbols: string[],
    withSpark: ReadonlySet<string>,
    done: (symbol: string) => void,
  ): Promise<{ failed: number }> {
    let failed = 0;
    for (const sym of symbols) {
      if (signal.aborted) break;
      try {
        const q = await providerOf().quote(host, sym, signal);
        let spark = last.get(sym)?.spark ?? [];
        if (withSpark.has(sym)) {
          try {
            spark = thin(await providerOf().history(host, sym, '1d', signal), MAX_SPARK_POINTS);
            sparkAt.set(sym, host.now().getTime());
          } catch (e) {
            if (signal.aborted) throw e;
            host.log.warn('stocks: sparkline failed', { symbol: sym });
          }
        }
        last.set(sym, { symbol: sym, price: q.price, changePct: changePct(q.price, q.prevClose), spark });
      } catch (e) {
        if (signal.aborted) throw e;
        failed++;
        host.log.warn('stocks: quote failed', { symbol: sym, error: errorMessage(e) });
      }
      done(sym);
    }
    return { failed };
  }

  /**
   * Which symbols this run fetches: starting at the stored cursor, as many as fit the request budget (a symbol costs one
   * request, two with a sparkline that is due), the rest rotate to the next run. Sparklines refresh every SPARK_EVERY_MS
   * only; in between the last one is kept.
   */
  async function plan(
    host: HostServices,
    signal: AbortSignal,
    key: string,
    symbols: string[],
    wantSpark: ReadonlySet<string>,
  ): Promise<{ chosen: string[]; spark: Set<string>; advance: () => Promise<void> }> {
    const n = symbols.length;
    const stored = await abortable(signal, host.store.get<number>(key));
    const start = typeof stored === 'number' && Number.isInteger(stored) && stored >= 0 && n > 0 ? stored % n : 0;
    const nowMs = host.now().getTime();
    const chosen: string[] = [];
    const spark = new Set<string>();
    let cost = 0;
    for (let i = 0; i < n; i++) {
      const sym = symbols[(start + i) % n];
      if (sym === undefined) break;
      const due = wantSpark.has(sym) && (!last.has(sym) || nowMs - (sparkAt.get(sym) ?? 0) >= SPARK_EVERY_MS);
      const c = due ? 2 : 1;
      if (chosen.length > 0 && cost + c > MAX_REQUESTS_PER_RUN) break;
      chosen.push(sym);
      cost += c;
      if (due) spark.add(sym);
    }
    const next = n === 0 ? 0 : (start + chosen.length) % n;
    return {
      chosen,
      spark,
      advance: async () => {
        try {
          await host.store.set(key, next);
        } catch (e) {
          host.log.warn('stocks: saving the cursor failed', { error: errorMessage(e) });
        }
      },
    };
  }

  /** Nothing worked and nothing is remembered: fail the run instead of pushing an empty snapshot. */
  const failIfNothingKnown = (chosen: string[], failed: number): void => {
    if (chosen.length > 0 && failed === chosen.length && chosen.every((s) => !last.has(s))) {
      throw new DashError('upstream', 'stocks: no quote could be fetched');
    }
  };

  const pricesOf = (symbols: string[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const s of symbols) {
      const e = last.get(s);
      if (e) m.set(s, e.price);
    }
    return m;
  };

  return defineServer({
    manifest,
    migrations: [{ id: 1, up: THRESHOLDS_SQL }],

    setup(host) {
      pusher = createSnapshotPusher(host);
      const limiter = createLimiter({ now: deps.now ?? (() => performance.now()), sleep: deps.sleep ?? realSleep });
      provider = deps.provider ? deps.provider(limiter) : createFinnhub(limiter);
    },

    onInstanceChange(kind, instance) {
      if (kind === 'removed') pusherOf().forget(instance.id);
      return Promise.resolve();
    },

    jobs: {
      quotes: async ({ host, signal }) => {
        const instances = await abortable(signal, host.instances<unknown>());
        if (!(await abortable(signal, host.secrets.get('apiKey')))) {
          for (const i of instances) pusherOf().push(i.id, { needsSetup: true, quotes: [] } satisfies Snapshot);
          return;
        }
        // The union of every instance's symbols, each fetched once; sparklines only where some instance shows them.
        const all = new Set<string>();
        const spark = new Set<string>();
        const parsed = instances.map((i) => ({ instance: i, settings: settingsOf(i) }));
        for (const { settings } of parsed) {
          for (const s of settings.symbols) {
            all.add(s);
            if (settings.showSparkline) spark.add(s);
          }
        }
        for (const s of symbolsWithThresholds(host)) all.add(s);
        const symbols = [...all].sort();
        const { chosen, spark: due, advance } = await plan(host, signal, 'cursor:quotes', symbols, spark);
        const pending = new Set(chosen);
        // Each instance gets its snapshot as soon as its symbols are done, so a run that is cut short still delivers.
        const pushed = new Set<string>();
        const pushReady = (all: boolean): void => {
          for (const { instance, settings } of parsed) {
            if (pushed.has(instance.id) || (!all && settings.symbols.some((s) => pending.has(s)))) continue;
            const quotes = settings.symbols.flatMap((s) => {
              const e = last.get(s);
              return e ? [{ ...e, spark: settings.showSparkline ? e.spark : [] }] : [];
            });
            if (quotes.length === 0) continue; // never an empty snapshot over good data
            pusherOf().push(instance.id, { quotes } satisfies Snapshot);
            if (!all) pushed.add(instance.id);
          }
        };
        try {
          const { failed } = await fetchAll(host, signal, chosen, due, (sym) => {
            pending.delete(sym);
            pushReady(false);
          });
          failIfNothingKnown(chosen, failed);
        } finally {
          applyPrices(host, pricesOf(symbols));
          pushReady(true); // also after an abort: what is known goes out
          await advance();
        }
      },

      // Runs without viewers: only symbols that have a threshold, so alerts fire (and re-arm) while nobody looks.
      watch: async ({ host, signal }) => {
        if (!(await abortable(signal, host.secrets.get('apiKey')))) return;
        const symbols = symbolsWithThresholds(host);
        if (symbols.length === 0) return;
        const { chosen, advance } = await plan(host, signal, 'cursor:watch', symbols.sort(), new Set());
        try {
          const { failed } = await fetchAll(host, signal, chosen, new Set(), () => undefined);
          failIfNothingKnown(chosen, failed);
        } finally {
          applyPrices(host, pricesOf(symbols));
          await advance();
        }
      },
    },

    routes(r, host) {
      const signal = new AbortController().signal;
      const needKey = async (): Promise<void> => {
        if (!(await host.secrets.get('apiKey'))) throw new DashError('upstream', 'stocks: no API key set');
      };

      r.get('/history', { level: 'view', query: HistoryQuery }, async (req): Promise<HistoryData> => {
        await needKey();
        const points = await providerOf().history(host, req.query.symbol, req.query.range, signal);
        return { symbol: req.query.symbol, range: req.query.range, points };
      });

      r.get('/search', { level: 'view', query: SearchQuery }, async (req): Promise<SearchData> => {
        await needKey();
        return { results: await providerOf().search(host, req.query.q, signal) };
      });

      r.get('/thresholds', { level: 'edit' }, (req): ThresholdsData => ({ thresholds: thresholdsOf(host, req.user.id) }));

      // One threshold per symbol and direction; saving it again moves the line and arms it.
      r.put('/thresholds', { level: 'edit', body: ThresholdBody }, (req): ThresholdsData => {
        const { symbol: sym, direction, price } = req.body;
        const db = host.store.db;
        const exists = db.get('SELECT 1 AS x FROM m_stocks_thresholds WHERE user_id = ? AND symbol = ? AND direction = ?', [req.user.id, sym, direction]);
        const count = db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_stocks_thresholds WHERE user_id = ?', [req.user.id])?.n ?? 0;
        if (!exists && count >= MAX_THRESHOLDS_PER_USER) throw new DashError('conflict', `at most ${MAX_THRESHOLDS_PER_USER} thresholds`);
        db.run(
          `INSERT INTO m_stocks_thresholds (user_id, symbol, direction, price, armed) VALUES (?, ?, ?, ?, 1)
           ON CONFLICT (user_id, symbol, direction) DO UPDATE SET price = excluded.price, armed = 1`,
          [req.user.id, sym, direction, price],
        );
        return { thresholds: thresholdsOf(host, req.user.id) };
      });

      const removeThreshold = (userId: string, key: z.infer<typeof ThresholdKey>): undefined => {
        host.store.db.run('DELETE FROM m_stocks_thresholds WHERE user_id = ? AND symbol = ? AND direction = ?', [
          userId,
          key.symbol,
          key.direction,
        ]);
        return undefined;
      };
      // The shell's module API refuses paths with '?', so the client removes through the body.
      r.post('/thresholds/remove', { level: 'edit', body: ThresholdKey }, (req) => removeThreshold(req.user.id, req.body));
      r.delete('/thresholds', { level: 'edit', query: ThresholdKey }, (req) => {
        return removeThreshold(req.user.id, req.query);
      });
    },
  });
}

export default createStocksServer();
