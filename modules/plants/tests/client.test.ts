import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const fixture = loadFixture<Snapshot>(moduleDir, 'tile');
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
const settle = async () => {
  await new Promise((r) => setTimeout(r, 0));
  await tick();
};
const fakeApi = () => ({ get: vi.fn(() => Promise.resolve([])), post: vi.fn(() => Promise.resolve(undefined)), patch: vi.fn(), put: vi.fn(), delete: vi.fn(() => Promise.resolve(undefined)) });
const common = { updatedAt: null, stale: false, settings: {}, instanceId: 'i1', size: { w: 3, h: 2 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined, close: () => undefined };
const asApi = (a: ReturnType<typeof fakeApi>) => a as unknown as ModuleApi;

describe('Tile', () => {
  test('lists plants needing water with one-tap buttons at edit level', async () => {
    const api = fakeApi();
    const root = show(client.Tile, { ...common, data: fixture, level: 'edit', api: asApi(api) });
    expect([...root.querySelectorAll('li [data-user]')].map((e) => e.textContent)).toEqual(['Monstera', 'Basil']);
    root.querySelector<HTMLButtonElement>('button[data-edit]')!.click();
    await settle();
    expect(api.post).toHaveBeenCalledWith('/plants/p1/water');
  });

  test('no buttons at view level; all happy when nothing is due', () => {
    expect(show(client.Tile, { ...common, data: fixture, level: 'view', api: asApi(fakeApi()) }).querySelector('button')).toBeNull();
    const happy: Snapshot = { ...fixture, plants: fixture.plants.filter((p) => p.waterDays > 0) };
    expect(show(client.Tile, { ...common, data: happy, level: 'view', api: asApi(fakeApi()) }).textContent).toContain('All plants are happy');
  });
});

describe('Detail', () => {
  test('watered and undo call the routes; view level has no edit controls', async () => {
    const api = fakeApi();
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: asApi(api) });
    const byText = (s: string) => [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === s)!;
    byText('Watered').click();
    await settle();
    expect(api.post).toHaveBeenCalledWith('/plants/p1/water');
    byText('Undo last').click();
    await settle();
    expect(api.post).toHaveBeenCalledWith('/plants/p1/undo');
    const ro = show(client.Detail, { ...common, data: fixture, level: 'view', api: asApi(fakeApi()) });
    expect(ro.querySelector('[data-edit]')).toBeNull();
  });
});
