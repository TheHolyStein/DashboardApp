import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { DevicesResponse, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const UPDATED = '2026-03-01T12:00:00.000Z';
const NOW = Date.parse(UPDATED);

const mounted: Array<() => void> = [];
afterEach(() => {
  for (const u of mounted.splice(0)) u();
  document.body.replaceChildren();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the client's components are generic over their data
function render(component: Component<any>, props: object): HTMLElement {
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mount(component, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i++) await tick();
};

const reject = () => Promise.reject(new Error('offline'));
const noApi: ModuleApi = { get: reject, post: reject, put: reject, patch: reject, delete: reject };

const tileProps = (over: Partial<TileProps<Snapshot>> = {}): TileProps<Snapshot> => ({
  data: snapshot, updatedAt: UPDATED, stale: false, settings: {}, level: 'view', size: { w: 4, h: 2 }, mode: 'day', api: noApi,
  t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, instanceId: 'i1', openDetail: () => undefined, ...over,
});
const detailProps = (api: ModuleApi, over: Partial<DetailProps<Snapshot>> = {}): DetailProps<Snapshot> => ({
  data: snapshot, updatedAt: UPDATED, stale: false, settings: {}, level: 'edit', mode: 'day', api, t: identityT, locale: 'en',
  timeZone: 'UTC', isOwner: true, instanceId: 'i1', params: {}, close: () => undefined, ...over,
});

const devices: DevicesResponse = {
  available: true,
  devices: [
    { mac: 'aa:bb:cc:00:00:01', ip: '192.168.0.20', vendor: 'Synology', firstSeen: UPDATED, lastSeen: UPDATED, random: false, known: false, name: null, icon: null },
    { mac: 'aa:bb:cc:00:00:02', ip: '192.168.0.21', vendor: null, firstSeen: UPDATED, lastSeen: UPDATED, random: false, known: true, name: 'Printer', icon: '' },
  ],
};

function routedApi(over: Partial<Record<'get' | 'put' | 'post', (path: string, arg?: unknown) => unknown>> = {}) {
  const get = vi.fn((path: string, query?: unknown) => {
    if (over.get) return Promise.resolve(over.get(path, query));
    if (path === '/history') return Promise.resolve({ series: (query as { series: string }).series, points: [[NOW - 60_000, 12], [NOW, 14]] });
    if (path === '/outages') return Promise.resolve([{ start: '2026-02-28T10:00:00.000Z', end: '2026-02-28T10:05:30.000Z' }]);
    if (path === '/devices') return Promise.resolve(devices);
    return Promise.reject(new Error(`unexpected ${path}`));
  });
  const put = vi.fn((path: string, body?: unknown) => Promise.resolve(over.put ? over.put(path, body) : {}));
  const post = vi.fn((path: string) => Promise.resolve(over.post ? over.post(path) : {}));
  return { api: { ...noApi, get, put, post } as unknown as ModuleApi, get, put, post };
}

describe('Tile', () => {
  it('offline state rendered with since time', () => {
    const el = render(client.Tile, tileProps({ data: { ...snapshot, online: false, since: '2026-03-01T09:30:00.000Z', latencyMs: null } }));
    expect(el.textContent).toContain('Offline');
    expect(el.textContent).toMatch(/Offline since.*Mar 1, 2026.*9:30\s?AM/);
    expect(el.querySelector('.lat')).toBeNull();
  });

  it('shows state, latency, rates, sparkline and the unknown badge; min size only state and latency', () => {
    const el = render(client.Tile, tileProps());
    expect(el.querySelector('.state')?.textContent).toContain('Online');
    expect(el.querySelector('.lat')?.textContent).toBe('14.5ms');
    expect(el.querySelector('.rates')?.textContent).toContain('42.5 Mbit/s');
    expect(el.querySelector('svg[role="img"]')?.getAttribute('aria-label')).toBe('Latency, last 30 minutes');
    expect(el.querySelector('.badge')?.textContent).toContain('1 unknown device');
    expect(el.querySelector('.badge')?.textContent).not.toContain('devices');
    const many = render(client.Tile, tileProps({ data: { ...snapshot, devices: { ...snapshot.devices, unknown: 3 } } }));
    expect(many.querySelector('.badge')?.textContent).toContain('3 unknown devices');
    const small = render(client.Tile, tileProps({ size: { w: 2, h: 1 } }));
    expect(small.querySelector('.lat')).not.toBeNull();
    expect(small.querySelector('.rates, .spark, .badge')).toBeNull();
  });

  it('formats numbers with the user locale', () => {
    const el = render(client.Tile, tileProps({ locale: 'de-DE' }));
    expect(el.querySelector('.lat')?.textContent).toContain('14,5');
  });
});

describe('Detail', () => {
  it('range switch requests matching history', async () => {
    const { api, get } = routedApi();
    const el = render(client.Detail, detailProps(api));
    await settle();
    const day = 86_400_000;
    expect(get).toHaveBeenCalledWith('/history', { series: 'latency', from: NOW - day, to: NOW });
    expect(get).toHaveBeenCalledWith('/history', { series: 'rx', from: NOW - day, to: NOW });
    get.mockClear();
    const week = [...el.querySelectorAll<HTMLButtonElement>('.ranges button')].find((b) => b.textContent === '7 d');
    week?.click();
    await settle();
    expect(get).toHaveBeenCalledWith('/history', { series: 'latency', from: NOW - 7 * day, to: NOW });
    expect(get).toHaveBeenCalledWith('/history', { series: 'dns', from: NOW - 7 * day, to: NOW });
    expect(week?.getAttribute('aria-pressed')).toBe('true');
  });

  it('lists outages with durations and devices', async () => {
    const { api } = routedApi();
    const el = render(client.Detail, detailProps(api));
    await settle();
    expect(el.querySelector('.outages li')?.textContent).toContain('5m 30s');
    expect(el.querySelectorAll('.devices tbody tr')).toHaveLength(2);
    expect(el.querySelector('.devices tbody tr.unknown')?.textContent).toContain('Synology');
    expect(el.textContent).toContain('Printer');
  });

  it('naming a device calls PUT', async () => {
    const { api, put } = routedApi();
    const el = render(client.Detail, detailProps(api));
    await settle();
    const input = el.querySelector<HTMLInputElement>('.name input');
    expect(input).not.toBeNull();
    input!.value = ' Backup NAS ';
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector<HTMLFormElement>('.name')?.requestSubmit();
    await settle();
    expect(put).toHaveBeenCalledWith('/devices/aa:bb:cc:00:00:01', { name: 'Backup NAS', icon: '' });
  });

  it('a viewer sees no naming or speed test controls', async () => {
    const { api } = routedApi();
    const el = render(client.Detail, detailProps(api, { level: 'view' }));
    await settle();
    expect(el.querySelector('[data-edit]')).toBeNull();
    expect(el.querySelectorAll('.devices tbody tr')).toHaveLength(2);
  });

  it('run now posts the speed test and reloads', async () => {
    const { api, post, get } = routedApi();
    const el = render(client.Detail, detailProps(api));
    await settle();
    get.mockClear();
    [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Run now')?.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/speedtest');
    expect(get).toHaveBeenCalledWith('/history', expect.objectContaining({ series: 'speed_down' }));
  });

  it('shows error lines when the routes fail', async () => {
    const el = render(client.Detail, detailProps(noApi));
    await settle();
    const alerts = [...el.querySelectorAll('[role="alert"] .msg')].map((a) => a.textContent);
    expect(alerts).toContain('Could not load the history.');
    expect(alerts).toContain('Could not load the device list.');
  });

  it('says so when the scanner is not running', async () => {
    const { api } = routedApi({ get: (p, q) => (p === '/devices' ? { available: false, devices: [] } : p === '/outages' ? [] : { series: (q as { series: string }).series, points: [] }) });
    const el = render(client.Detail, detailProps(api));
    await settle();
    expect(el.textContent).toContain('The device scanner is not running');
    expect(el.textContent).toContain('No outages recorded.');
  });
});
