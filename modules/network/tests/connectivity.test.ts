import { describe, expect, it } from 'vitest';
import { setup } from './helpers.js';

const outages = (host: Awaited<ReturnType<typeof setup>>['host']) =>
  host.store.db.all<{ start: string; end: string | null }>('SELECT start, "end" FROM m_network_outages ORDER BY id');

describe('connectivity', () => {
  it('3 failures flip offline once, 2 successes flip online once', async () => {
    const { host, net, job } = await setup();
    net.up = false;
    for (let i = 0; i < 5; i++) {
      await job('probe');
      host.advance(10_000);
    }
    expect(host.published).toEqual([
      { name: 'net.connectivity.changed', payload: { online: false, since: '2026-03-01T12:00:00.000Z' } },
    ]);
    expect(host.pushed.at(-1)?.data).toMatchObject({ online: false, latencyMs: null, lossPct: 100, since: '2026-03-01T12:00:00.000Z' });
    net.up = true;
    for (let i = 0; i < 4; i++) {
      await job('probe');
      host.advance(10_000);
    }
    expect(host.published).toHaveLength(2);
    expect(host.published[1]).toEqual({ name: 'net.connectivity.changed', payload: { online: true, since: '2026-03-01T12:00:50.000Z' } });
  });

  it('single failure does not flip', async () => {
    const { host, net, job } = await setup();
    net.up = false;
    await job('probe');
    net.up = true;
    host.advance(10_000);
    await job('probe');
    expect(host.published).toEqual([]);
    expect(host.pushed.at(-1)?.data).toMatchObject({ online: true });
  });

  it('outage row opened and closed', async () => {
    const { host, net, job, router } = await setup();
    net.up = false;
    for (let i = 0; i < 3; i++) {
      await job('probe');
      host.advance(10_000);
    }
    expect(outages(host)).toEqual([{ start: '2026-03-01T12:00:00.000Z', end: null }]);
    net.up = true;
    for (let i = 0; i < 2; i++) {
      await job('probe');
      host.advance(10_000);
    }
    expect(outages(host)).toEqual([{ start: '2026-03-01T12:00:00.000Z', end: '2026-03-01T12:00:30.000Z' }]);
    const res = await router.call('GET', '/outages', { level: 'view' });
    expect(res.body).toEqual([{ start: '2026-03-01T12:00:00.000Z', end: '2026-03-01T12:00:30.000Z' }]);
  });
});

describe('speed test', () => {
  it('runs only when enabled and stores a sample', async () => {
    const off = await setup();
    await off.job('speedtest');
    expect(off.host.requests.filter((r) => r.url.includes('speed.cloudflare.com'))).toHaveLength(0);
    const on = await setup({ config: { speedtest: { enabled: true, maxMb: 1.25 } } });
    on.host.http.fetch = ((url: string) => {
      on.host.advance(1000);
      return Promise.resolve({ status: 200, headers: {}, data: new Uint8Array(1_250_000), fromCache: false, url });
    }) as unknown as typeof on.host.http.fetch;
    await on.job('speedtest');
    const row = on.host.store.db.get<{ v: number }>("SELECT v FROM m_network_samples WHERE series = 'speed_down'");
    expect(row?.v).toBe(10);
  });

  it('POST /speedtest is edit-only, runs, and is throttled', async () => {
    const { router } = await setup({ config: { speedtest: { enabled: true, maxMb: 1 } } });
    expect((await router.call('POST', '/speedtest', { level: 'view' })).status).toBe(403);
    expect((await router.call('POST', '/speedtest', { level: 'edit' })).status).toBe(200);
    expect((await router.call('POST', '/speedtest', { level: 'edit' })).status).toBe(429);
  });
});

describe('speed test when disabled', () => {
  it('POST /speedtest answers 409 and downloads nothing', async () => {
    const { host, router } = await setup();
    expect((await router.call('POST', '/speedtest', { level: 'edit' })).status).toBe(409);
    expect(host.requests.filter((r) => r.url.includes('speed.cloudflare.com'))).toHaveLength(0);
  });
});
