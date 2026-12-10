import { describe, expect, it } from 'vitest';
import { runServerContractSuite } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { CUXHAVEN, dir, instance, NOW, respondMarine, setup } from './helpers.js';

runServerContractSuite(server, { moduleDir: dir, happyHttp: respondMarine });

type Pushed = { instanceId: string | null; data: { tide: unknown; southern: boolean; phase: number } };

describe('moon job', () => {
  it('pushes every instance a snapshot without tides when no tide point is set', async () => {
    const a = instance('i1');
    const { host, job } = await setup({ instances: [a] });
    await job('moon');
    expect(host.requests).toEqual([]);
    expect(host.pushed).toHaveLength(1);
    expect(host.pushed[0]).toMatchObject({ instanceId: 'i1', data: { tide: null, southern: false } });
    expect((host.pushed[0] as Pushed).data.phase).toBeGreaterThanOrEqual(0);
  });

  it('marks the southern hemisphere by the sign of the home latitude', async () => {
    const a = instance('i1');
    const { host, job } = await setup({ instances: [a], config: { home: { lat: -33.87, lon: 151.21 } } });
    await job('moon');
    expect((host.pushed[0] as Pushed).data.southern).toBe(true);
  });

  it('publishes moon.updated at startup and again only after the phase moved by 0.01', async () => {
    const { host, job } = await setup();
    await job('moon');
    expect(host.published).toHaveLength(1);
    expect(host.published[0]?.name).toBe('moon.updated');
    host.advance(60_000);
    await job('moon');
    expect(host.published).toHaveLength(1);
    host.advance(24 * 3_600_000);
    await job('moon');
    expect(host.published).toHaveLength(2);
  });

  it('keeps the phase only when there is no home location', async () => {
    const a = instance('i1');
    const { host, job } = await setup({ instances: [a], config: {} });
    await job('moon');
    expect(host.pushed[0]).toMatchObject({ data: { rise: null, set: null, southern: false } });
  });

  it('does not push an unchanged snapshot twice', async () => {
    const a = instance('i1');
    const { host, job } = await setup({ instances: [a] });
    await job('moon');
    await job('moon');
    expect(host.pushed).toHaveLength(1);
  });
});

describe('tides job', () => {
  it('no tide point → tide null and no request', async () => {
    const off = instance('i1', { showTides: false, tidePoint: CUXHAVEN });
    const noPoint = instance('i2', { showTides: true });
    const { host, job } = await setup({ instances: [off, noPoint] });
    await job('moon');
    await job('tides', off);
    await job('tides', noPoint);
    expect(host.pushed.map((p) => (p.data as { tide: unknown }).tide)).toEqual([null, null]);
    expect(host.requests).toEqual([]);
  });

  it('fetches the 7-day series, stores it and pushes the next extremes', async () => {
    const a = instance('i1', { showTides: true, tidePoint: CUXHAVEN });
    const { host, job } = await setup({ instances: [a] });
    await job('tides', a);
    expect(host.requests).toHaveLength(1);
    expect(host.requests[0]?.url).toContain('latitude=53.87');
    expect(host.requests[0]?.opts?.ttlSec).toBe(10000);
    const stored = await host.store.get<{ series: unknown[] }>('tides:i1');
    expect(stored?.series).toHaveLength(168);
    const last = host.pushed.at(-1);
    const tide = (last?.data as { tide: { place: string; next: Array<{ at: string }> } }).tide;
    expect(tide.place).toBe('Cuxhaven');
    expect(tide.next.length).toBeGreaterThan(0);
    expect(tide.next.every((e) => Date.parse(e.at) >= NOW.getTime())).toBe(true);
  });

  it('a tide point moved after fetching shows no old extremes until the next fetch', async () => {
    const a = instance('i1', { showTides: true, tidePoint: CUXHAVEN });
    const { host, job } = await setup({ instances: [a] });
    await job('tides', a);
    const moved = instance('i1', { showTides: true, tidePoint: { name: 'Elsewhere', lat: 10, lon: 10 } });
    await server.onInstanceChange?.('updated', moved, host);
    expect((host.pushed.at(-1)?.data as { tide: { next: unknown[] } }).tide.next).toEqual([]);
  });

  it('a failing marine API is an upstream error and keeps the last snapshot', async () => {
    const a = instance('i1', { showTides: true, tidePoint: CUXHAVEN });
    const { host, job } = await setup({ instances: [a], respond: false });
    host.respond('marine-api.open-meteo.com', { status: 503, data: {} });
    await expect(job('tides', a)).rejects.toMatchObject({ code: 'upstream' });
    expect(host.pushed).toEqual([]);
    expect(await host.store.get('tides:i1')).toBeUndefined();
  });
});

describe('instances', () => {
  it('removing an instance deletes its stored tides', async () => {
    const a = instance('i1', { showTides: true, tidePoint: CUXHAVEN });
    const { host, job } = await setup({ instances: [a] });
    await job('tides', a);
    await server.onInstanceChange?.('removed', a, host);
    expect(await host.store.get('tides:i1')).toBeUndefined();
  });

  it('setup drops stored tides of instances that no longer exist', async () => {
    const { host } = await setup({
      prepare: (h) => {
        void h.store.set('tides:gone', { lat: 1, lon: 1, series: [] });
      },
    });
    expect(await host.store.keys('tides:')).not.toContain('tides:gone');
  });
});
