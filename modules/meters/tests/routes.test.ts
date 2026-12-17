import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import type { Overview, Snapshot } from '../manifest.js';
import server from '../server/index.js';

const NOW = new Date('2026-12-16T10:00:00Z');
const ed = { level: 'edit' as const, user: { id: 'u1', name: 'Anna', role: 'member' as const } };

async function setup() {
  const host = await createMockHostWithSetup(server, {
    now: NOW,
    prepare: (h) => h.setUsers([{ id: 'u1', name: 'Anna', handle: 'anna', role: 'admin', timeZone: 'Europe/Berlin' }]),
  });
  return { host, router: createMockRouter(server, host) };
}
type R = Awaited<ReturnType<typeof setup>>['router'];

async function meter(router: R, body: object = {}): Promise<string> {
  const res = await router.call('POST', '/meters', { ...ed, body: { name: 'Power', kind: 'electricity', unit: 'kWh', price: '0.3', baseFee: '10', ...body } });
  expect(res.status).toBe(200);
  return (res.body as { id: string }).id;
}
const reading = (router: R, id: string, value: string, at: string, replaced = false) =>
  router.call('POST', `/meters/${id}/readings`, { ...ed, body: { value, at, replaced } });
const overview = async (router: R) => (await router.call('GET', '/overview', { level: 'view' })).body as Overview;

describe('meters routes', () => {
  it('creates meters and readings, computes consumption and projection', async () => {
    const { host, router } = await setup();
    const id = await meter(router);
    expect((await reading(router, id, '1000', '2026-11-01T00:00:00Z')).status).toBe(200);
    expect((await reading(router, id, '1030.5', '2026-12-01T00:00:00Z')).status).toBe(200);
    const m = (await overview(router)).meters[0];
    expect(m?.latestMilli).toBe(1_030_500);
    expect(m?.readings[0]).toMatchObject({ value: '1030.5', who: 'Anna', deltaMilli: 30_500 });
    expect(m?.avgPerDayMilli).toBe(1_017); // 30.5 kWh / 30 days, rounded
    expect(m?.projectedYearMilli).toBe(371_083); // 30.5 * 365 / 30
    expect(m?.projectedYearCostCents).toBe(11_132 + 12_000);
    expect(m?.months.at(-2)).toMatchObject({ month: '2026-11', milli: 30_458, partial: true });
    expect(host.pushed.length).toBeGreaterThan(0);
    const snap = host.pushed.at(-1)?.data as Snapshot;
    expect(snap.meters[0]?.name).toBe('Power');
  });

  it('rejects a lower reading unless replaced, and a higher one before a later reading', async () => {
    const { router } = await setup();
    const id = await meter(router);
    await reading(router, id, '500', '2026-11-01T00:00:00Z');
    await reading(router, id, '600', '2026-12-01T00:00:00Z');
    const low = await reading(router, id, '499', '2026-12-05T00:00:00Z');
    expect(low.status).toBe(422);
    expect(JSON.stringify(low.body)).toContain('lower');
    expect((await reading(router, id, '650', '2026-11-15T00:00:00Z')).status).toBe(422);
    expect((await reading(router, id, '2', '2026-12-05T00:00:00Z', true)).status).toBe(200);
    expect((await reading(router, id, '12', '2026-12-10T00:00:00Z')).status).toBe(200);
    const m = (await overview(router)).meters[0];
    const dec = m?.months.at(-1);
    expect(dec?.milli).toBeGreaterThan(0);
    expect(m?.readings.find((r) => r.replaced)?.deltaMilli).toBeNull();
  });

  it('rejects future readings, bad decimals and a missing meter', async () => {
    const { router } = await setup();
    const id = await meter(router);
    expect((await reading(router, id, '1', '2027-01-01T00:00:00Z')).status).toBe(422);
    expect((await reading(router, id, '1.2345', '2026-12-01T00:00:00Z')).status).toBe(422);
    expect((await reading(router, 'nope', '1', '2026-12-01T00:00:00Z')).status).toBe(404);
    expect((await router.call('POST', '/meters', { ...ed, body: { name: '', kind: 'gas', unit: 'm3' } })).status).toBe(422);
  });

  it('viewers get 403 on every change, 204 on deletes', async () => {
    const { router } = await setup();
    const id = await meter(router);
    await reading(router, id, '1', '2026-12-01T00:00:00Z');
    const v = { level: 'view' as const };
    expect((await router.call('POST', '/meters', { ...v, body: { name: 'x', kind: 'gas', unit: 'm3' } })).status).toBe(403);
    expect((await router.call('PATCH', `/meters/${id}`, { ...v, body: { name: 'x' } })).status).toBe(403);
    expect((await router.call('DELETE', `/meters/${id}`, v)).status).toBe(403);
    const rid = (await overview(router)).meters[0]?.readings[0]?.id ?? '';
    expect((await router.call('DELETE', `/meters/${id}/readings/${rid}`, ed)).status).toBe(204);
    expect((await router.call('DELETE', `/meters/${id}`, ed)).status).toBe(204);
    expect((await overview(router)).meters).toHaveLength(0);
  });

  it('refuses deleting a replacement that would leave a falling reading', async () => {
    const { router } = await setup();
    const id = await meter(router);
    await reading(router, id, '900', '2026-10-01T00:00:00Z');
    await reading(router, id, '5', '2026-11-01T00:00:00Z', true);
    await reading(router, id, '20', '2026-12-01T00:00:00Z');
    const rep = (await overview(router)).meters[0]?.readings.find((r) => r.replaced);
    expect((await router.call('DELETE', `/meters/${id}/readings/${rep?.id ?? ''}`, ed)).status).toBe(409);
  });

  it('patches price and clears it', async () => {
    const { router } = await setup();
    const id = await meter(router);
    expect((await router.call('PATCH', `/meters/${id}`, { ...ed, body: { price: null, baseFee: '0' } })).status).toBe(200);
    expect((await overview(router)).meters[0]).toMatchObject({ price: null, baseFee: '0.00' });
  });
});

describe('limits', () => {
  it('caps readings per meter', async () => {
    const { host, router } = await setup();
    const id = await meter(router);
    host.store.db.transaction(() => {
      for (let i = 0; i < 5000; i++) {
        host.store.db.run(
          'INSERT INTO m_meters_readings (id, meter_id, at, value_milli, user_id, user_name, replaced, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
          [`r${i}`, id, new Date(Date.UTC(2020, 0, 1) + i * 3_600_000).toISOString(), i, 'u1', 'Anna', '2020-01-01T00:00:00Z'],
        );
      }
    });
    const res = await reading(router, id, '9999', '2026-12-01T00:00:00Z');
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.body)).toContain('limit');
  });

  it('leaves readings older than the lookback out of the overview but keeps a baseline', async () => {
    const { router } = await setup();
    const id = await meter(router);
    for (const [v, at] of [['1', '2020-01-01T00:00:00Z'], ['2', '2021-01-01T00:00:00Z'], ['3', '2026-11-01T00:00:00Z'], ['4', '2026-12-01T00:00:00Z']] as const) {
      await reading(router, id, v, at);
    }
    const m = (await overview(router)).meters[0];
    expect(m?.readings.map((r) => r.value)).toEqual(['4', '3', '2']);
    expect(m?.months.at(-2)?.milli).toBe(999);
  });

  it('prorates the base fee in month costs', async () => {
    const { router } = await setup();
    const id = await meter(router, { price: null, baseFee: '31' });
    await reading(router, id, '0', '2026-11-16T00:00:00Z');
    await reading(router, id, '5', '2026-12-01T00:00:00Z');
    const nov = (await overview(router)).meters[0]?.months.find((x) => x.month === '2026-11');
    expect(nov?.costCents).toBeGreaterThan(1400);
    expect(nov?.costCents).toBeLessThan(1600); // about half of 3100
  });
});

describe('reminder job', () => {
  const run = async (host: Awaited<ReturnType<typeof setup>>['host']) => {
    const job = server.jobs?.['refresh'];
    await job?.({ host, instance: null, signal: new AbortController().signal });
  };

  it('notifies once per month, only for unread meters, after the reminder day and hour', async () => {
    const { host, router } = await setup();
    host.setConfig({ reminderDay: 10 });
    await meter(router);
    host.setNow(new Date('2026-12-09T12:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-10T07:00:00Z')); // 08:00 Berlin, before 09:00
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-10T09:00:00Z'));
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.meters.notify.title', dedupeKey: 'meters:reminder:2026-12' });
    host.setNow(new Date('2027-01-12T09:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(2);
  });

  it('stays quiet when every meter was read this month', async () => {
    const { host, router } = await setup();
    const id = await meter(router);
    await reading(router, id, '5', '2026-12-02T00:00:00Z');
    await run(host);
    expect(host.notified).toHaveLength(0);
  });
});
