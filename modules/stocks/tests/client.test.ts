import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, tick, unmount, type Component, type ComponentProps } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { DetailProps, ModuleApi, TileProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { HistoryData, Settings, Snapshot, ThresholdsData } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const mounted: Array<() => void> = [];
afterEach(() => {
  for (const u of mounted.splice(0)) u();
  document.body.replaceChildren();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the client's components are generic over their data
function render<C extends Component<any>>(component: C, props: ComponentProps<C>): HTMLElement {
  const target = document.createElement('div');
  document.body.append(target);
  const instance = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}

type Call = { method: string; path: string; query?: unknown; body?: unknown };
const fakeApi = (calls: Call[] = []): ModuleApi => {
  const get = <T,>(path: string, query?: Record<string, string | number | boolean>): Promise<T> => {
    calls.push({ method: 'GET', path, query });
    if (path === '/thresholds') return Promise.resolve({ thresholds: [{ symbol: 'AAPL', direction: 'above', price: 200, armed: true }] } satisfies ThresholdsData as T);
    return Promise.resolve({ symbol: 'AAPL', range: '1d', points: [[1, 10], [2, 20]] } satisfies HistoryData as T);
  };
  const put = <T,>(path: string, body?: unknown): Promise<T> => {
    calls.push({ method: 'PUT', path, body });
    return Promise.resolve({ thresholds: [{ symbol: 'MSFT', direction: 'below', price: 400, armed: true }] } satisfies ThresholdsData as T);
  };
  const del = (path: string): Promise<never> => {
    calls.push({ method: 'DELETE', path });
    return Promise.resolve(undefined as never);
  };
  const post = (path: string, body?: unknown): Promise<never> => {
    calls.push({ method: 'POST', path, body });
    return Promise.resolve(undefined as never);
  };
  const no = (): Promise<never> => Promise.reject(new Error('unused'));
  return { get, post, put, patch: no, delete: del } as ModuleApi;
};

const settings: Settings = { symbols: ['AAPL', 'MSFT'], showSparkline: true };
const tileProps = (over: Partial<TileProps<Snapshot, Settings>> = {}): TileProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings,
  level: 'view',
  size: { w: 3, h: 2 },
  mode: 'day',
  api: fakeApi(),
  t: identityT,
  locale: 'de-DE',
  timeZone: 'Asia/Kolkata',
  isOwner: true,
  instanceId: 'i1',
  openDetail: () => undefined,
  ...over,
});
const detailProps = (calls: Call[], over: Partial<DetailProps<Snapshot, Settings>> = {}): DetailProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-01-01T12:00:00.000Z',
  stale: false,
  settings,
  level: 'view',
  mode: 'day',
  api: fakeApi(calls),
  t: identityT,
  locale: 'de-DE',
  timeZone: 'Asia/Kolkata',
  isOwner: true,
  instanceId: 'i1',
  params: {},
  close: () => undefined,
  ...over,
});

describe('Tile', () => {
  it('shows a line per symbol with price and a worded, signed change in the user locale', () => {
    const el = render(client.Tile, tileProps());
    const rows = [...el.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows[0]).toContain('AAPL');
    expect(rows[0]).toContain('192,50');
    expect(rows[0]).toContain('Up');
    expect(rows[0]).toContain('+1,32');
    expect(rows[1]).toContain('Down');
    expect(rows[1]).toContain('-0,71');
    expect(el.querySelectorAll('svg.spark')).toHaveLength(2);
  });

  it('at one row high only the first symbol shows', () => {
    const el = render(client.Tile, tileProps({ size: { w: 2, h: 1 } }));
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });

  it('needsSetup shows the setup message', () => {
    const el = render(client.Tile, tileProps({ data: { needsSetup: true, quotes: [] } }));
    expect(el.textContent).toContain('Not set up yet');
    expect(el.querySelector('li')).toBeNull();
  });
});

describe('Detail', () => {
  it('loads the history of the picked symbol and range', async () => {
    const calls: Call[] = [];
    const el = render(client.Detail, detailProps(calls));
    el.querySelector<HTMLButtonElement>('button.row')?.click();
    await tick();
    await tick();
    expect(calls).toEqual([{ method: 'GET', path: '/history', query: { symbol: 'AAPL', range: '1d' } }]);
    el.querySelectorAll<HTMLButtonElement>('.ranges button')[1]?.click();
    await tick();
    await tick();
    expect(calls.at(-1)).toEqual({ method: 'GET', path: '/history', query: { symbol: 'AAPL', range: '1m' } });
  });

  it('view level: no alert controls and no threshold request', async () => {
    const calls: Call[] = [];
    const el = render(client.Detail, detailProps(calls));
    await tick();
    expect(el.querySelector('[data-edit]')).toBeNull();
    expect(calls).toEqual([]);
  });

  it('owner with edit sees alerts and can save one', async () => {
    const calls: Call[] = [];
    const el = render(client.Detail, detailProps(calls, { level: 'edit' }));
    await tick();
    await tick();
    expect(el.textContent).toContain('AAPL');
    expect(el.textContent).toContain('200,00');
    const inputs = el.querySelectorAll<HTMLInputElement>('.alert-form input');
    inputs[0]!.value = 'msft';
    inputs[0]!.dispatchEvent(new Event('input', { bubbles: true }));
    inputs[1]!.value = '400';
    inputs[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector<HTMLFormElement>('.alert-form')?.requestSubmit();
    await tick();
    await tick();
    expect(calls.at(-1)).toEqual({ method: 'PUT', path: '/thresholds', body: { symbol: 'MSFT', direction: 'above', price: 400 } });
    await tick();
    el.querySelector<HTMLButtonElement>('li.alert button')?.click();
    await tick();
    await tick();
    expect(calls.at(-1)?.method).toBe('PUT'); // armed only: nothing removed yet
    [...el.querySelectorAll<HTMLButtonElement>('li.alert button')].find((b) => b.textContent === 'Remove alert?')?.click();
    await tick();
    await tick();
    expect(calls.at(-1)).toEqual({ method: 'POST', path: '/thresholds/remove', body: { symbol: 'MSFT', direction: 'below' } });
    // The shell refuses module API paths with '?' (apps/web/src/lib/api.ts checkModulePath).
    expect(calls.every((c) => !c.path.includes('?'))).toBe(true);
  });
});
