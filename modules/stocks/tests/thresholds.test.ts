import { describe, expect, it } from 'vitest';
import { createMockRouter } from '@dash/module-kit/testing';
import { decide } from '../server/thresholds.js';
import { instance, setup } from './helpers.js';

describe('decide', () => {
  it('above fires at or over the line when armed, re-arms below it', () => {
    expect(decide({ direction: 'above', price: 200, armed: 1 }, 199.99)).toBeNull();
    expect(decide({ direction: 'above', price: 200, armed: 1 }, 200)).toBe('fire');
    expect(decide({ direction: 'above', price: 200, armed: 0 }, 205)).toBeNull();
    expect(decide({ direction: 'above', price: 200, armed: 0 }, 199)).toBe('rearm');
  });
  it('below mirrors it', () => {
    expect(decide({ direction: 'below', price: 100, armed: 1 }, 100.5)).toBeNull();
    expect(decide({ direction: 'below', price: 100, armed: 1 }, 100)).toBe('fire');
    expect(decide({ direction: 'below', price: 100, armed: 0 }, 99)).toBeNull();
    expect(decide({ direction: 'below', price: 100, armed: 0 }, 101)).toBe('rearm');
  });
});

describe('thresholds', () => {
  it('threshold fires once and re-arms after crossing back', async () => {
    const a = instance('i1', { symbols: ['AAPL'], showSparkline: false });
    const { host, server, job, prices } = await setup({ instances: [a] });
    const router = createMockRouter(server, host);
    const put = await router.call('PUT', '/thresholds', { level: 'edit', body: { symbol: 'AAPL', direction: 'above', price: 200 } });
    expect(put.status).toBe(200);

    prices.set('AAPL', 150);
    await job('quotes');
    expect(host.published).toEqual([]);

    const set = (c: number): void => void prices.set('AAPL', c);
    set(201);
    await job('quotes');
    expect(host.published).toEqual([{ name: 'stock.threshold', payload: { symbol: 'AAPL', price: 201, direction: 'above' } }]);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ userIds: ['u1'], titleKey: 'm.stocks.notify.above' });

    set(205);
    await job('quotes');
    expect(host.published).toHaveLength(1);
    expect(host.notified).toHaveLength(1);

    set(190); // back across the line: re-armed, silent
    await job('quotes');
    expect(host.published).toHaveLength(1);
    const list = await router.call('GET', '/thresholds', { level: 'edit' });
    expect(list.body).toEqual({ thresholds: [{ symbol: 'AAPL', direction: 'above', price: 200, armed: true }] });

    set(210);
    await job('quotes');
    expect(host.published).toHaveLength(2);
    expect(host.notified).toHaveLength(2);
  });

  it('the watch job covers symbols with thresholds when nobody views, and fires', async () => {
    const { host, server, job, prices } = await setup({ instances: [] });
    prices.set('TSLA', 90);
    const router = createMockRouter(server, host);
    await router.call('PUT', '/thresholds', { level: 'edit', body: { symbol: 'TSLA', direction: 'below', price: 100 } });
    await job('watch');
    expect(host.requests.map((r) => new URL(r.url).searchParams.get('symbol'))).toEqual(['TSLA']);
    expect(host.published).toEqual([{ name: 'stock.threshold', payload: { symbol: 'TSLA', price: 90, direction: 'below' } }]);
    expect(host.pushed).toEqual([]);
  });

  it('watch without thresholds or key makes no request', async () => {
    const none = await setup({ instances: [] });
    await none.job('watch');
    expect(none.host.requests).toEqual([]);
    const nokey = await setup({ instances: [], key: null });
    await createMockRouter(nokey.server, nokey.host).call('PUT', '/thresholds', { level: 'edit', body: { symbol: 'X', direction: 'above', price: 1 } });
    await nokey.job('watch');
    expect(nokey.host.requests).toEqual([]);
  });

  it('thresholds belong to their user; routes need edit; PUT validates', async () => {
    const { host, server } = await setup();
    const router = createMockRouter(server, host);
    const body = { symbol: 'AAPL', direction: 'below', price: 100 };
    expect((await router.call('PUT', '/thresholds', { level: 'view', body })).status).toBe(403);
    expect((await router.call('GET', '/thresholds', { level: 'view' })).status).toBe(403);
    expect((await router.call('PUT', '/thresholds', { level: 'edit', body: { ...body, symbol: 'bad sym' } })).status).toBe(422);
    expect((await router.call('PUT', '/thresholds', { level: 'edit', body: { ...body, price: -1 } })).status).toBe(422);
    await router.call('PUT', '/thresholds', { level: 'edit', body });
    await router.call('PUT', '/thresholds', { level: 'edit', body: { ...body, price: 90 } });
    const mine = await router.call('GET', '/thresholds', { level: 'edit' });
    expect(mine.body).toEqual({ thresholds: [{ symbol: 'AAPL', direction: 'below', price: 90, armed: true }] });
    const other = await router.call('GET', '/thresholds', { level: 'edit', user: { id: 'u2' } });
    expect(other.body).toEqual({ thresholds: [] });
    expect((await router.call('DELETE', '/thresholds?symbol=AAPL&direction=below', { level: 'edit', user: { id: 'u2' }, query: { symbol: 'AAPL', direction: 'below' } })).status).toBe(204);
    expect(((await router.call('GET', '/thresholds', { level: 'edit' })).body as { thresholds: unknown[] }).thresholds).toHaveLength(1);
    expect((await router.call('POST', '/thresholds/remove', { level: 'edit', user: { id: 'u2' }, body: { symbol: 'AAPL', direction: 'below' } })).status).toBe(204);
    expect(((await router.call('GET', '/thresholds', { level: 'edit' })).body as { thresholds: unknown[] }).thresholds).toHaveLength(1);
    expect((await router.call('POST', '/thresholds/remove', { level: 'edit', body: { symbol: 'AAPL', direction: 'below' } })).status).toBe(204);
    expect(((await router.call('GET', '/thresholds', { level: 'edit' })).body as { thresholds: unknown[] }).thresholds).toEqual([]);
  });
});
