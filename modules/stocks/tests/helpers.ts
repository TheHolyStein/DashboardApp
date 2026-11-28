import type { HttpOptions, ModuleInstance } from '@dash/contract';
import { createMockHostWithSetup, loadFixture, type MockHost } from '@dash/module-kit/testing';
import { settings as settingsSchema, type Settings } from '../manifest.js';
import { createStocksServer } from '../server/index.js';

export const dir = import.meta.dirname + '/..';
export const KEY = 'sekret-finnhub-key-123';

export const instance = (id: string, over: Partial<Settings> = {}, ownerId = 'u1'): ModuleInstance<Settings> => ({
  id,
  ownerId,
  pageId: 'p1',
  settings: settingsSchema.parse(over),
});

export const quoteBody = (c: number, pc = 190) => ({ c, d: c - pc, dp: 0, h: c, l: c, o: c, pc, t: 1788000000 });

export function respondOk(host: MockHost): void {
  host.respond('/stock/candle', { data: loadFixture(dir, 'candles') });
  host.respond('/search', { data: loadFixture(dir, 'search') });
  host.respond('/quote', { data: loadFixture(dir, 'quote') });
}

/** A server whose limiter runs on a virtual clock: sleeping advances it instantly. */
export async function setup(opts: { key?: string | null; instances?: Array<ModuleInstance<Settings>>; respond?: boolean } = {}) {
  let clock = 0;
  const sleeps: number[] = [];
  const server = createStocksServer({
    now: () => clock,
    sleep: (ms) => {
      sleeps.push(ms);
      clock += ms;
      return Promise.resolve();
    },
  });
  const host = await createMockHostWithSetup(server, {
    now: new Date('2026-08-30T12:00:00.000Z'),
    prepare: (h) => {
      h.setConfig({ provider: 'finnhub' });
      h.setInstances(opts.instances ?? []);
      if (opts.respond !== false) respondOk(h);
    },
  });
  // Per-symbol quote prices a test can change between runs (the mock host answers with its first matching rule).
  const prices = new Map<string, number>();
  const real = host.http.fetch.bind(host.http);
  host.http.fetch = ((url: string, o?: HttpOptions) => {
    const u = new URL(url);
    const p = u.pathname.endsWith('/quote') ? prices.get(u.searchParams.get('symbol') ?? '') : undefined;
    if (p === undefined) return real(url, o);
    host.requests.push(o === undefined ? { url } : { url, opts: o });
    return Promise.resolve({ status: 200, headers: {}, data: quoteBody(p), fromCache: false });
  }) as typeof host.http.fetch;
  if (opts.key !== null) await host.secrets.set('apiKey', opts.key ?? KEY);
  const job = (name: 'quotes' | 'watch', signal = new AbortController().signal): Promise<void> => {
    const fn = server.jobs?.[name];
    if (!fn) throw new Error(`no job ${name}`);
    return fn({ host, instance: null, signal });
  };
  return { host, job, server, prices, sleeps, clock: () => clock };
}
