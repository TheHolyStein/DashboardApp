import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { Settings, Snapshot, WireItem } from '../manifest.js';
import { reactiveProps } from './reactive.svelte.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });

const fixture = loadFixture<Snapshot>(moduleDir, 'tile');
const settings: Settings = { max: 4, show: 'all' };

const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
});

function show(component: unknown, props: object): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  const instance = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(instance));
  flushSync();
  return target;
}

type Api = { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn>; patch: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
function fakeApi(over: Partial<Api> = {}): Api {
  const reject = () => vi.fn(() => Promise.reject(new Error('unexpected call')));
  return { get: reject(), post: reject(), patch: reject(), put: reject(), delete: reject(), ...over };
}

const common = { updatedAt: null, stale: false, settings, instanceId: 'i1', size: { w: 3, h: 2 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined };
const asApi = (api: Api) => api as unknown as ModuleApi;

const wire = (over: Partial<WireItem> & { id: string; title: string }): WireItem => ({
  kind: 'countdown', icon: 'countdown', date: '2026-12-10', yearly: false, yearOfBirth: null, visibility: 'private', mine: true,
  nextDate: '2026-12-10', days: 12, turns: null, ...over,
});

const stamp = (rev: number, epoch = fixture.epoch) => ({ epoch, rev });

async function settle(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
}

describe('Tile', () => {
  test('lists the snapshot items with their days, birthdays with the age they turn', () => {
    const root = show(client.Tile, { ...common, data: fixture, level: 'edit', api: asApi(fakeApi()) });
    const rows = [...root.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim());
    expect(rows).toEqual(['Mia 97 days turns 37', 'Trip 12 days', 'Launch Today']);
  });

  test('shows loading before the first snapshot and an empty note for none', () => {
    expect(show(client.Tile, { ...common, data: undefined, level: 'view', api: asApi(fakeApi()) }).textContent).toContain('Loading');
    expect(show(client.Tile, { ...common, data: { ...fixture, items: [] }, level: 'view', api: asApi(fakeApi()) }).textContent).toContain('Nothing coming up');
  });
});

describe('ordering', () => {
  const titles = (root: HTMLElement) => [...root.querySelectorAll('li [data-user]')].map((e) => e.textContent);
  const snap = (rev: number, epoch: string, title: string): Snapshot => ({ ...fixture, rev, epoch, items: [{ ...fixture.items[0]!, id: title, title }] });

  function tile(isOwner: boolean) {
    const target = document.body.appendChild(document.createElement('div'));
    const props = reactiveProps({ ...common, mode: 'day' as const, data: snap(5, 'e1', 'First'), level: 'view' as const, isOwner, api: asApi(fakeApi()) });
    const instance = mount(client.Tile, { target, props });
    mounted.push(() => void unmount(instance));
    flushSync();
    return { target, props };
  }

  test('a stale push is ignored, a newer one and a new epoch are applied', async () => {
    const { target, props } = tile(false);
    props.data = snap(4, 'e1', 'Stale');
    await settle();
    expect(titles(target)).toEqual(['First']);
    props.data = snap(6, 'e1', 'Newer');
    await settle();
    expect(titles(target)).toEqual(['Newer']);
    props.data = snap(1, 'e2', 'Restarted'); // a restart wins even with a lower rev
    await settle();
    expect(titles(target)).toEqual(['Restarted']);
  });
});

describe('Tile for the owner', () => {
  test('shows the owner’s private items from the items route, with the same settings applied', async () => {
    const api = fakeApi({
      get: vi.fn(() =>
        Promise.resolve({
          ...stamp(1),
          items: [
            wire({ id: 'p1', title: 'Private trip', days: 3, nextDate: '2026-12-01', mine: true }),
            wire({ id: 'p2', title: 'Private birthday', kind: 'birthday', days: 5, nextDate: '2026-12-03', turns: 40, mine: true }),
          ],
        }),
      ),
    });
    const root = show(client.Tile, { ...common, data: fixture, level: 'view', settings: { max: 4, show: 'countdowns' }, api: asApi(api) });
    await settle();
    expect(api.get).toHaveBeenCalledWith('/items');
    const titles = [...root.querySelectorAll('li [data-user]')].map((e) => e.textContent);
    expect(titles).toEqual(['Private trip']);
  });

  test('a non-owner never calls the items route', async () => {
    const api = fakeApi();
    const root = show(client.Tile, { ...common, data: fixture, level: 'view', isOwner: false, api: asApi(api) });
    await settle();
    expect(api.get).not.toHaveBeenCalled();
    expect(root.querySelectorAll('li')).toHaveLength(3);
  });
});

describe('Detail', () => {
  test('a non-owner sees the snapshot and no caller route is called', async () => {
    const api = fakeApi();
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', isOwner: false, api: asApi(api), params: {}, close: () => undefined });
    await settle();
    expect(api.get).not.toHaveBeenCalled();
    expect(root.querySelector('[data-edit]')).toBeNull();
    expect(root.querySelectorAll('li')).toHaveLength(3);
  });

  test('the owner lists items, adds one and reloads the list', async () => {
    const items = [wire({ id: 'a', title: 'Trip' })];
    const get = vi.fn(() => Promise.resolve({ ...stamp(1), items }));
    const post = vi.fn(() => Promise.resolve(wire({ id: 'b', title: 'Launch' })));
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: asApi(fakeApi({ get, post })), params: {}, close: () => undefined });
    await settle();
    expect(get).toHaveBeenCalledWith('/items');
    expect(root.querySelector('li')?.textContent).toContain('Trip');

    const title = root.querySelector<HTMLInputElement>('form input[maxlength="80"]')!;
    title.value = 'Launch';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    const date = root.querySelector<HTMLInputElement>('form input[type="date"]')!;
    date.value = '2026-12-24';
    date.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(post).toHaveBeenCalledWith('/items', { kind: 'countdown', title: 'Launch', date: '2026-12-24', visibility: 'private' });
    expect(get).toHaveBeenCalledTimes(2);
  });

  test('a failed add shows an alert and keeps the typed title', async () => {
    const api = fakeApi({
      get: vi.fn(() => Promise.resolve({ ...stamp(1), items: [] })),
      post: vi.fn(() => Promise.reject(new Error('offline'))),
    });
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: asApi(api), params: {}, close: () => undefined });
    await settle();
    const title = root.querySelector<HTMLInputElement>('form input[maxlength="80"]')!;
    title.value = 'Keep me';
    title.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Could not save');
    expect(root.querySelector<HTMLInputElement>('form input[maxlength="80"]')!.value).toBe('Keep me');
  });

  test('delete is offered only for the owner’s own items', async () => {
    const items = [wire({ id: 'mine', title: 'Trip' }), wire({ id: 'theirs', title: 'Party', mine: false, visibility: 'shared' })];
    const api = fakeApi({ get: vi.fn(() => Promise.resolve({ ...stamp(1), items })), delete: vi.fn(() => Promise.resolve(undefined)) });
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: asApi(api), params: {}, close: () => undefined });
    await settle();
    const buttons = root.querySelectorAll<HTMLButtonElement>('li button');
    expect(buttons).toHaveLength(1);
    buttons[0]!.click();
    await settle();
    expect(api.delete).not.toHaveBeenCalled();
    [...root.querySelectorAll<HTMLButtonElement>('li button')].find((b) => b.textContent === 'Delete?')!.click();
    await settle();
    expect(api.delete).toHaveBeenCalledWith('/items/mine');
  });
});
