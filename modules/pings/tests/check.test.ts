import { describe, expect, it } from 'vitest';
import { DashError, type HttpOptions, type ModuleInstance } from '@dash/contract';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import { config as configSchema, settings as settingsSchema, type DetailData, type HistoryData, type Snapshot, type Target } from '../manifest.js';
import server from '../server/index.js';
import { advance, emptyState } from '../server/check.js';
import { DAY, HOUR, MINUTE } from '../server/samples.js';

const NOW = new Date('2026-06-01T12:00:00.000Z');
const NAS: Target = { id: 'nas', name: 'NAS', url: 'http://192.168.1.10:5000/', kind: 'lan', icon: 'nas', expectStatus: 200, alert: true };
const SITE: Target = { id: 'site', name: 'Site', url: 'https://example.com/health', kind: 'public', icon: 'link', expectStatus: 200, alert: false };

type Behavior = number | Error | ((opts?: HttpOptions) => number | Error);

async function setup(targets: Target[], instances: Array<Partial<ModuleInstance>> = []) {
  const host = await createMockHostWithSetup(server, {
    now: NOW,
    prepare: (h) => {
      h.setConfig(configSchema.parse({ targets }));
      h.setInstances(
        instances.map((i, n) => ({ id: `i${n + 1}`, ownerId: 'u1', pageId: 'p1', settings: settingsSchema.parse({}), ...i })),
      );
    },
  });
  const behavior = new Map<string, Behavior>();
  const calls: Array<{ url: string; opts?: HttpOptions }> = [];
  host.http.fetch = <T = unknown>(url: string, opts?: HttpOptions) => {
    calls.push(opts === undefined ? { url } : { url, opts });
    const raw = behavior.get(url) ?? 200;
    const b = typeof raw === 'function' ? raw(opts) : raw;
    if (b instanceof Error) return Promise.reject(b);
    return Promise.resolve({ status: b, headers: {}, data: '' as T, fromCache: false });
  };
  const check = (): Promise<void> => {
    const fn = server.jobs?.['check'];
    if (!fn) throw new Error('no check job');
    return fn({ host, instance: null, signal: new AbortController().signal });
  };
  const compact = (): Promise<void> => {
    const fn = server.jobs?.['compact'];
    if (!fn) throw new Error('no compact job');
    return fn({ host, instance: null, signal: new AbortController().signal });
  };
  return { host, behavior, calls, check, compact };
}

const lastSnapshot = (host: MockHost): Snapshot => host.pushed.at(-1)?.data as Snapshot;

describe('check job', () => {
  it('2 failures flip down once', async () => {
    const { host, behavior, check } = await setup([NAS], [{}]);
    behavior.set(NAS.url, 503);
    await check();
    expect(host.notified).toEqual([]);
    expect(host.published).toEqual([]);
    expect(lastSnapshot(host).targets[0]?.up).toBeNull();
    host.advance(MINUTE);
    await check();
    expect(host.published).toEqual([{ name: 'device.offline', payload: { kind: 'ping', id: 'nas', name: 'NAS' } }]);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ level: 'warn', title: 'NAS is down', titleKey: 'm.pings.notify.down' });
    expect(lastSnapshot(host).targets[0]).toMatchObject({ up: false, ms: null, since: '2026-06-01T12:01:00.000Z' });
    host.advance(MINUTE);
    await check();
    expect(host.published).toHaveLength(1);
    expect(host.notified).toHaveLength(1);
  });

  it('a single failure between successes does not flip', async () => {
    const { host, behavior, check } = await setup([NAS], [{}]);
    await check();
    behavior.set(NAS.url, 500);
    await check();
    behavior.set(NAS.url, 200);
    await check();
    expect(host.published).toEqual([]);
    expect(host.notified).toEqual([]);
    expect(lastSnapshot(host).targets[0]?.up).toBe(true);
  });

  it('recovery notifies info', async () => {
    const { host, behavior, check } = await setup([NAS], [{}]);
    behavior.set(NAS.url, 500);
    await check();
    await check();
    behavior.set(NAS.url, 200);
    host.advance(MINUTE);
    await check();
    expect(host.notified).toHaveLength(2);
    expect(host.notified[1]).toMatchObject({ level: 'info', title: 'NAS is back up', titleKey: 'm.pings.notify.up' });
    expect(lastSnapshot(host).targets[0]).toMatchObject({ up: true, since: '2026-06-01T12:01:00.000Z' });
  });

  it('a target without alert publishes the event but sends no notification', async () => {
    const { host, behavior, check } = await setup([SITE], [{}]);
    behavior.set(SITE.url, 500);
    await check();
    await check();
    expect(host.published).toHaveLength(1);
    expect(host.notified).toEqual([]);
  });

  it('lan target with public address rejected by host (upstream) → shown as down, not crash', async () => {
    const { host, behavior, check } = await setup([NAS], [{}]);
    behavior.set(NAS.url, new DashError('upstream', 'address not allowed'));
    await check();
    await expect(check()).resolves.toBeUndefined();
    expect(lastSnapshot(host).targets[0]).toMatchObject({ up: false, ms: null });
  });

  it('uses the host rule of the target kind, a 5 s timeout and a 64 KiB cap', async () => {
    const { calls, check } = await setup([NAS, SITE]);
    await check();
    const byUrl = new Map(calls.map((c) => [c.url, c.opts]));
    expect(byUrl.get(NAS.url)).toMatchObject({ method: 'GET', rule: 'lanDevice', timeoutMs: 5000, maxBytes: 65536 });
    expect(byUrl.get(SITE.url)).toMatchObject({ method: 'GET', rule: 'publicUrl', timeoutMs: 5000, maxBytes: 65536 });
  });

  it('expectStatus 0 counts anything below 500 as up; another value must match exactly', async () => {
    const any: Target = { ...SITE, id: 'any', url: 'https://any.example.com/', expectStatus: 0 };
    const exact: Target = { ...SITE, id: 'exact', url: 'https://exact.example.com/', expectStatus: 204 };
    const { host, behavior, check } = await setup([any, exact], [{}]);
    behavior.set(any.url, 404);
    behavior.set(exact.url, 200);
    await check();
    const t = lastSnapshot(host).targets;
    expect(t.find((x) => x.id === 'any')?.up).toBe(true);
    expect(t.find((x) => x.id === 'exact')?.up).toBeNull(); // first failure only
    behavior.set(any.url, 503);
    await check();
    expect(lastSnapshot(host).targets.find((x) => x.id === 'exact')?.up).toBe(false);
  });

  it('a down target stays quiet after a restart (state persists in host.store)', async () => {
    const { host, behavior, check } = await setup([NAS], [{}]);
    await host.store.set('state:nas', { up: false, fails: 5, since: '2026-06-01T08:00:00.000Z', ms: null });
    behavior.set(NAS.url, 500);
    await check();
    expect(host.published).toEqual([]);
    expect(host.notified).toEqual([]);
    expect(lastSnapshot(host).targets[0]).toMatchObject({ up: false, since: '2026-06-01T08:00:00.000Z' });
  });

  it('writes up:<id> and ms:<id> samples in one run and forgets removed targets', async () => {
    const { host, behavior, check } = await setup([NAS, SITE]);
    behavior.set(SITE.url, 500);
    await check();
    const rows = host.store.db.all<{ series: string; v: number }>('SELECT series, v FROM m_pings_samples ORDER BY series');
    expect(rows).toEqual([
      { series: 'ms:nas', v: 0 },
      { series: 'up:nas', v: 1 },
      { series: 'up:site', v: 0 },
    ]);
    await host.store.set('state:gone', emptyState());
    await check();
    expect(await host.store.keys('state:')).toEqual(['state:nas', 'state:site']);
  });

  it('shows each instance only its targetIds (empty = all)', async () => {
    const { host, check } = await setup([NAS, SITE], [{}, { settings: { targetIds: ['site'] } }]);
    await check();
    const byInstance = new Map(host.pushed.map((p) => [p.instanceId, p.data as Snapshot]));
    expect(byInstance.get('i1')?.targets.map((t) => t.id)).toEqual(['nas', 'site']);
    expect(byInstance.get('i2')?.targets.map((t) => t.id)).toEqual(['site']);
  });
});

describe('response bigger than the cap', () => {
  const tooLarge = new DashError('upstream', 'Response too large');
  const run = async (head: number | Error) => {
    const s = await setup([NAS], [{}]);
    s.behavior.set(NAS.url, (o) => ((o?.method as string | undefined) === 'HEAD' ? head : tooLarge));
    await s.check();
    return s;
  };

  it('retries with HEAD and judges its status', async () => {
    const ok = await run(200);
    expect(ok.calls.map((c) => c.opts?.method as string | undefined)).toEqual(['GET', 'HEAD']);
    expect(lastSnapshot(ok.host).targets[0]?.up).toBe(true);
  });
  it('HEAD 405 and 501 count as up', async () => {
    for (const status of [405, 501]) expect(lastSnapshot((await run(status)).host).targets[0]?.up).toBe(true);
  });
  it('HEAD 503 is a failure; so is a failing HEAD', async () => {
    expect(lastSnapshot((await run(503)).host).targets[0]).toMatchObject({ up: null, ms: null });
    expect(lastSnapshot((await run(new DashError('upstream', 'timeout'))).host).targets[0]?.up).toBeNull();
  });
  it('other errors do not trigger a HEAD', async () => {
    const s = await setup([NAS], [{}]);
    s.behavior.set(NAS.url, new DashError('upstream', 'ECONNREFUSED'));
    await s.check();
    expect(s.calls).toHaveLength(1);
  });
});

describe('corrupt stored config', () => {
  it('check keeps state and compact keeps samples', async () => {
    const s = await setup([NAS], [{}]);
    await s.check();
    await s.host.store.set('state:nas', { up: true, fails: 0, since: 'x', ms: 1 });
    s.host.setConfig({ targets: 'garbage' });
    await s.check();
    await s.compact();
    expect(await s.host.store.keys('state:')).toEqual(['state:nas']);
    expect(s.host.store.db.all('SELECT * FROM m_pings_samples').length).toBeGreaterThan(0);
  });
});

describe('advance', () => {
  it('counts failures and only reports a flip on the change', () => {
    const a = advance(emptyState(), { ok: false, ms: null }, 't1');
    expect(a).toMatchObject({ flip: null, state: { up: null, fails: 1 } });
    const b = advance(a.state, { ok: false, ms: null }, 't2');
    expect(b).toMatchObject({ flip: 'down', state: { up: false, since: 't2' } });
    expect(advance(b.state, { ok: false, ms: null }, 't3').flip).toBeNull();
    expect(advance(b.state, { ok: true, ms: 5 }, 't4')).toMatchObject({ flip: 'up', state: { up: true, fails: 0, since: 't4', ms: 5 } });
  });
});

describe('config', () => {
  it('derives lanHosts from the lan targets on parse', () => {
    const c = configSchema.parse({ targets: [NAS, SITE], lanHosts: ['evil.example'] });
    expect(c.lanHosts).toEqual(['192.168.1.10:5000']);
  });
  it('rejects duplicate ids, non-http urls and more than 30 targets', () => {
    expect(configSchema.safeParse({ targets: [NAS, NAS] }).success).toBe(false);
    expect(configSchema.safeParse({ targets: [{ ...NAS, url: 'ftp://x' }] }).success).toBe(false);
    const many = Array.from({ length: 31 }, (_, i) => ({ ...SITE, id: `t${i}` }));
    expect(configSchema.safeParse({ targets: many }).success).toBe(false);
  });
  it('applies the defaults', () => {
    const t = configSchema.parse({ targets: [{ id: 'a', name: 'A', url: 'https://a.example' }] }).targets[0];
    expect(t).toMatchObject({ kind: 'public', expectStatus: 200, alert: false });
  });
});

describe('routes', () => {
  async function routes(targets: Target[] = [NAS, SITE]) {
    const s = await setup(targets, [{}, { settings: { targetIds: ['site'] } }]);
    return { ...s, router: createMockRouter(server, s.host) };
  }

  it('uptime pct computed', async () => {
    const { host, behavior, check, router } = await routes();
    for (const status of [200, 200, 500, 200]) {
      behavior.set(NAS.url, status);
      await check();
      host.advance(MINUTE);
    }
    const res = await router.call('GET', '/detail', { level: 'view', instance: 'i1', query: { id: 'nas' } });
    expect(res.status).toBe(200);
    expect(res.body as DetailData).toMatchObject({ id: 'nas', name: 'NAS', kind: 'lan', up: true, uptime: { h24: 75, d30: 75 } });
  });

  it('uptime is null without samples; hidden or unknown targets are 404', async () => {
    const { router } = await routes();
    const fresh = await router.call('GET', '/detail', { level: 'view', instance: 'i1', query: { id: 'site' } });
    expect((fresh.body as DetailData).uptime).toEqual({ h24: null, d30: null });
    expect((await router.call('GET', '/detail', { level: 'view', instance: 'i2', query: { id: 'nas' } })).status).toBe(404);
    expect((await router.call('GET', '/detail', { level: 'view', instance: 'i1', query: { id: 'nope' } })).status).toBe(404);
    expect((await router.call('GET', '/detail', { level: 'view', query: { id: 'nas' } })).status).toBe(404);
    expect((await router.call('GET', '/detail', { level: 'view', instance: 'i1', query: {} })).status).toBe(422);
  });

  it('history returns the raw tier for a recent range and at most 600 points', async () => {
    const { host, router } = await routes();
    const t0 = NOW.getTime();
    host.store.db.transaction(() => {
      for (let i = 0; i < 1000; i++) host.store.db.run('INSERT INTO m_pings_samples (series, res, t, v) VALUES (?, 0, ?, ?)', ['ms:nas', t0 - i * 60, i]);
    });
    const res = await router.call('GET', '/history', { level: 'view', instance: 'i1', query: { series: 'ms:nas', from: t0 - HOUR, to: t0 } });
    const body = res.body as HistoryData;
    expect(res.status).toBe(200);
    expect(body.points.length).toBeLessThanOrEqual(600);
    expect(body.points.length).toBeGreaterThan(400);
    const times = body.points.map((p) => p[0]);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    const bad = await router.call('GET', '/history', { level: 'view', instance: 'i1', query: { series: 'ms:nas', from: 10, to: 5 } });
    expect(bad.status).toBe(422);
    expect((await router.call('GET', '/history', { level: 'view', instance: 'i2', query: { series: 'ms:nas', from: 1, to: 5 } })).status).toBe(404);
  });
});

describe('history tail', () => {
  it('a long range also returns the raw tail newer than the minute tier', async () => {
    const { host, router } = await (async () => {
      const s = await setup([NAS], [{}]);
      return { host: s.host, router: createMockRouter(server, s.host) };
    })();
    const now = NOW.getTime();
    const ins = (res: number, t: number): void => {
      host.store.db.run('INSERT INTO m_pings_samples (series, res, t, v) VALUES (?, ?, ?, 1)', ['ms:nas', res, t]);
    };
    ins(60, now - 3 * DAY);
    ins(0, now - 1000);
    const res = await router.call('GET', '/history', { level: 'view', instance: 'i1', query: { series: 'ms:nas', from: now - 2 * DAY - DAY, to: now } });
    expect((res.body as HistoryData).points.map((p) => p[0])).toEqual([now - 3 * DAY, now - 1000]);
  });
});

describe('compact job', () => {
  it('rolls raw into minute averages, minute into hour averages, and deletes by tier', async () => {
    const { host, compact } = await setup([NAS]);
    const now = NOW.getTime();
    const ins = (res: number, t: number, v: number): void => {
      host.store.db.run('INSERT INTO m_pings_samples (series, res, t, v) VALUES (?, ?, ?, ?)', ['ms:nas', res, t, v]);
    };
    const base = Math.floor((now - 2 * DAY) / HOUR) * HOUR;
    ins(0, base + 5_000, 10);
    ins(0, base + 35_000, 20); // same minute -> 15
    ins(0, now - 1000, 7); // recent: stays raw
    ins(60, now - 40 * DAY, 1); // beyond 30 d: deleted
    ins(3600, now - 400 * DAY, 1); // beyond 365 d: deleted
    await compact();
    const all = host.store.db.all<{ res: number; t: number; v: number }>('SELECT res, t, v FROM m_pings_samples ORDER BY res, t');
    expect(all.filter((r) => r.res === 0)).toEqual([{ res: 0, t: now - 1000, v: 7 }]);
    expect(all.filter((r) => r.res === 60).map((r) => [r.t, r.v])).toEqual([
      [base, 15],
      [Math.floor((now - 1000) / MINUTE) * MINUTE, 7],
    ]);
    // the 40-day-old minute row was rolled into an hour before it was deleted; the 400-day-old hour row is gone
    expect(all.filter((r) => r.res === 3600).map((r) => [r.t, r.v])).toEqual([
      [Math.floor((now - 40 * DAY) / HOUR) * HOUR, 1],
      [base, 15],
      [Math.floor((now - 1000) / HOUR) * HOUR, 7],
    ]);
    await compact(); // idempotent
    expect(host.store.db.all('SELECT * FROM m_pings_samples')).toHaveLength(6);
  });

  it('drops samples of targets that are no longer configured', async () => {
    const { host, compact } = await setup([NAS]);
    host.store.db.run("INSERT INTO m_pings_samples (series, res, t, v) VALUES ('up:old', 0, ?, 1)", [NOW.getTime()]);
    host.store.db.run("INSERT INTO m_pings_samples (series, res, t, v) VALUES ('up:nas', 0, ?, 1)", [NOW.getTime()]);
    await compact();
    expect(host.store.db.all<{ series: string }>('SELECT DISTINCT series FROM m_pings_samples').map((r) => r.series)).toEqual(['up:nas']);
  });
});
