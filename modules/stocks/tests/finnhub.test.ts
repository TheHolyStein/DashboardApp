import { describe, expect, it } from 'vitest';
import { DashError } from '@dash/contract';
import { createMockRouter, loadFixture, runServerContractSuite } from '@dash/module-kit/testing';
import { settings as settingsSchema, type Snapshot } from '../manifest.js';
import server from '../server/index.js';
import { createLimiter } from '../server/provider.js';
import { dir, instance, KEY, respondOk, setup } from './helpers.js';

runServerContractSuite(server, {
  moduleDir: dir,
  happyHttp: (host) => {
    respondOk(host);
    void host.secrets.set('apiKey', KEY);
  },
});

describe('quotes job', () => {
  it('maps quote fixture; changePct = (price − prevClose)/prevClose', async () => {
    const a = instance('i1', { symbols: ['AAPL'] });
    const { host, job } = await setup({ instances: [a] });
    await job('quotes');
    expect(host.pushed).toHaveLength(1);
    const snap = host.pushed[0]?.data as Snapshot;
    expect(host.pushed[0]?.instanceId).toBe('i1');
    expect(snap.quotes).toHaveLength(1);
    const q = snap.quotes[0];
    expect(q?.symbol).toBe('AAPL');
    expect(q?.price).toBe(192.5);
    expect(q?.changePct).toBeCloseTo((192.5 - 190) / 190, 10);
    expect(q?.spark).toEqual([
      [1787990400000, 190.4],
      [1787992200000, 191.2],
      [1787994000000, 191.9],
      [1787995800000, 192.5],
    ]);
  });

  it('no api key → needsSetup, no request', async () => {
    const a = instance('i1');
    const { host, job } = await setup({ instances: [a], key: null });
    await job('quotes');
    expect(host.requests).toEqual([]);
    expect(host.pushed).toEqual([{ instanceId: 'i1', data: { needsSetup: true, quotes: [] } }]);
  });

  it('api key not in any request URL; it travels in the X-Finnhub-Token header', async () => {
    const { host, job } = await setup({ instances: [instance('i1', { symbols: ['AAPL', 'MSFT'] })] });
    await job('quotes');
    expect(host.requests.length).toBeGreaterThan(0);
    for (const r of host.requests) {
      expect(r.url).not.toContain(KEY);
      expect(new URL(r.url).origin).toBe('https://finnhub.io');
      expect(r.opts?.headers).toEqual({ 'X-Finnhub-Token': KEY });
    }
    expect(JSON.stringify(host.pushed)).not.toContain(KEY);
  });

  it('fetches the union of all instances symbols once, each with ttlSec 240 for quotes', async () => {
    const a = instance('i1', { symbols: ['AAPL', 'MSFT'], showSparkline: false });
    const b = instance('i2', { symbols: ['MSFT', 'NVDA'], showSparkline: false });
    const { host, job } = await setup({ instances: [a, b] });
    await job('quotes');
    const syms = host.requests.map((r) => new URL(r.url).searchParams.get('symbol'));
    expect(syms.sort()).toEqual(['AAPL', 'MSFT', 'NVDA']);
    expect(host.requests.every((r) => r.opts?.ttlSec === 240)).toBe(true);
    const bySnap = host.pushed.map((p) => [p.instanceId, (p.data as Snapshot).quotes.map((q) => q.symbol)]);
    expect(bySnap).toEqual([['i1', ['AAPL', 'MSFT']], ['i2', ['MSFT', 'NVDA']]]);
    expect((host.pushed[0]?.data as Snapshot).quotes[0]?.spark).toEqual([]);
  });

  it('a failing upstream throws and pushes nothing; one failing symbol keeps the others', async () => {
    const a = instance('i1', { symbols: ['AAPL'] });
    const bad = await setup({ instances: [a], respond: false });
    bad.host.respond('finnhub.io', { status: 503, data: {} });
    await expect(bad.job('quotes')).rejects.toMatchObject({ code: 'upstream' });
    expect(bad.host.pushed).toEqual([]);

    const ok = await setup({ instances: [instance('i1', { symbols: ['AAPL', 'ZZZZ'], showSparkline: false })], respond: false });
    ok.host.respond('symbol=ZZZZ', { data: { c: 0, pc: 0 } });
    ok.host.respond('/quote', { data: loadFixture(dir, 'quote') });
    await ok.job('quotes');
    expect((ok.host.pushed[0]?.data as Snapshot).quotes.map((q) => q.symbol)).toEqual(['AAPL']);
  });

  it('garbage from the provider is an upstream error', async () => {
    const { host, job } = await setup({ instances: [instance('i1')], respond: false });
    host.respond(/.*/, { data: { nope: 1 } });
    await expect(job('quotes')).rejects.toBeInstanceOf(DashError);
  });
});

describe('rate limiter', () => {
  it('rate limiter spaces 40 symbols over > 60 s', async () => {
    let clock = 0;
    const limiter = createLimiter({
      now: () => clock,
      sleep: (ms) => {
        clock += ms;
        return Promise.resolve();
      },
    });
    const starts: number[] = [];
    for (let i = 0; i < 40; i++) {
      await limiter.acquire();
      starts.push(clock);
    }
    expect(starts[39]).toBeGreaterThan(60_000);
    expect(starts[1]).toBeGreaterThan(starts[0] ?? 0);
    // never more than 30 starts inside any 60 s window
    for (let i = 0; i + 30 < starts.length; i++) expect((starts[i + 30] ?? 0) - (starts[i] ?? 0)).toBeGreaterThanOrEqual(60_000);
  });

  it('the job spaces 15 symbols by the minimum gap', async () => {
    const symbols = Array.from({ length: 15 }, (_, i) => `S${i}`);
    const a = instance('i1', { symbols, showSparkline: false });
    const { job, sleeps, clock } = await setup({ instances: [a] });
    await job('quotes');
    expect(sleeps).toHaveLength(14);
    expect(clock()).toBe(7000);
  });
});

describe('request budget', () => {
  const names = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `S${String(from + i).padStart(2, '0')}`);
  const pushedSymbols = (host: { pushed: Array<{ instanceId: string | null; data: unknown }> }, id: string) =>
    (host.pushed.filter((p) => p.instanceId === id).at(-1)?.data as Snapshot | undefined)?.quotes.map((q) => q.symbol);

  it('40 symbols: the first run pushes partial results within the timeout, later runs complete the rest', async () => {
    const instances = [
      instance('i1', { symbols: names(0, 15) }),
      instance('i2', { symbols: names(15, 30) }),
      instance('i3', { symbols: names(30, 40) }),
    ];
    const { host, job, clock } = await setup({ instances });
    await job('quotes');
    expect(host.requests.length).toBeLessThanOrEqual(50);
    expect(clock()).toBeLessThan(120_000); // within the job timeout
    expect(pushedSymbols(host, 'i1')).toEqual(names(0, 15)); // finished: pushed
    expect(pushedSymbols(host, 'i3')).toBeUndefined(); // not reached yet
    await job('quotes');
    await job('quotes');
    expect(pushedSymbols(host, 'i2')).toEqual(names(15, 30));
    expect(pushedSymbols(host, 'i3')).toEqual(names(30, 40));
  });

  it('an aborted run still pushes what it has', async () => {
    const instances = [instance('i1', { symbols: ['AAA', 'BBB'], showSparkline: false })];
    const { host, job } = await setup({ instances });
    const ctl = new AbortController();
    const real = host.http.fetch.bind(host.http);
    let n = 0;
    host.http.fetch = ((url: string, o?: Parameters<typeof real>[1]) => {
      if (++n === 2) {
        ctl.abort();
        return Promise.reject(new Error('aborted'));
      }
      return real(url, o);
    });
    await job('quotes', ctl.signal).catch(() => undefined);
    expect(pushedSymbols(host, 'i1')).toEqual(['AAA']);
  });
});

describe('settings schema and routes', () => {
  it('invalid symbol rejected by schema', () => {
    for (const bad of ['aapl', 'A B', '', 'WAYTOOLONGSYMBOL123', 'A;B']) {
      expect(settingsSchema.safeParse({ symbols: [bad] }).success, bad).toBe(false);
    }
    expect(settingsSchema.safeParse({ symbols: [] }).success).toBe(false);
    expect(settingsSchema.safeParse({ symbols: Array.from({ length: 16 }, () => 'A') }).success).toBe(false);
    expect(settingsSchema.safeParse({ symbols: ['BRK.B', 'XETR:SAP', 'BTC-USD'] }).success).toBe(true);
  });

  it('GET /history and GET /search map the fixtures; bad symbol is 422', async () => {
    const { host, server: s } = await setup();
    const router = createMockRouter(s, host);
    const h = await router.call('GET', '/history', { level: 'view', query: { symbol: 'AAPL', range: '1m' } });
    expect(h.status).toBe(200);
    expect((h.body as { points: unknown[] }).points).toHaveLength(4);
    const se = await router.call('GET', '/search', { level: 'view', query: { q: 'apple' } });
    expect(se.body).toEqual({ results: [{ symbol: 'AAPL', name: 'APPLE INC' }, { symbol: 'APLE', name: 'APPLE HOSPITALITY REIT INC' }] });
    expect((await router.call('GET', '/history', { level: 'view', query: { symbol: 'a b', range: '1d' } })).status).toBe(422);
    expect((await router.call('GET', '/history', { level: 'view', query: { symbol: 'AAPL', range: '5y' } })).status).toBe(422);
    for (const r of host.requests) expect(r.url).not.toContain(KEY);
  });

  it('routes without an api key answer upstream error', async () => {
    const { host, server: s } = await setup({ key: null });
    const router = createMockRouter(s, host);
    expect((await router.call('GET', '/search', { level: 'view', query: { q: 'x' } })).status).toBe(502);
    expect(host.requests).toEqual([]);
  });
});

