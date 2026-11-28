import { describe, expect, it } from 'vitest';
import { createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { CUXHAVEN, instance, setup } from './helpers.js';

describe('GET /detail', () => {
  it('answers the moon, the whole month of phases, and no tide without a tide point', async () => {
    const a = instance('i1');
    const { host } = await setup({ instances: [a] });
    const res = await createMockRouter(server, host).call('GET', '/detail', { level: 'view', instance: a });
    expect(res.status).toBe(200);
    const body = res.body as { moon: { name: string; nextFull: string }; month: Array<{ date: string }>; tide: unknown };
    expect(body.month).toHaveLength(30); // November 2026
    expect(body.month[0]?.date).toBe('2026-11-01');
    expect(body.moon.nextFull).toMatch(/^\d{4}-/);
    expect(body.tide).toBeNull();
  });

  it('returns the 7-day series and its extremes once the tides are fetched', async () => {
    const a = instance('i1', { showTides: true, tidePoint: CUXHAVEN });
    const { host, job } = await setup({ instances: [a] });
    await job('tides', a);
    const res = await createMockRouter(server, host).call('GET', '/detail', { level: 'view', instance: a });
    const tide = (res.body as { tide: { place: string; series: unknown[]; extremes: unknown[] } }).tide;
    expect(tide.place).toBe('Cuxhaven');
    expect(tide.series).toHaveLength(168);
    expect(tide.extremes.length).toBeGreaterThan(10);
  });

  it('is not open to a viewer of an instance the caller may not see', async () => {
    const a = instance('i1');
    const { host } = await setup({ instances: [a] });
    const res = await createMockRouter(server, host).call('GET', '/detail', { level: 'view', instance: 'nope' });
    expect(res.status).toBe(404);
  });
});
