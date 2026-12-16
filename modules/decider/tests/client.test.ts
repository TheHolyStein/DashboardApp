import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { breakdown, newest } from '../client/results.js';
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
async function settle(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await tick();
  }
}
const common = { updatedAt: null, stale: false, settings: { quickList: '' }, instanceId: 'i1', size: { w: 3, h: 2 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined, close: () => undefined, params: {} };
const api = (over: Record<string, unknown> = {}) =>
  ({ get: vi.fn(() => Promise.resolve([])), post: vi.fn(() => Promise.reject(new Error('x'))), put: vi.fn(), patch: vi.fn(), delete: vi.fn(), ...over }) as unknown as ModuleApi & Record<string, ReturnType<typeof vi.fn>>;

describe('helpers', () => {
  test('breakdown and newest', () => {
    expect(breakdown([3, 5], 1)).toBe('3 + 5 + 1');
    expect(breakdown([3, 5], -2)).toBe('3 + 5 - 2');
    expect(breakdown([4], 0)).toBe('4');
    const [a, b] = fixture.results;
    expect(newest(a, b)).toBe(a);
    expect(newest(b, a)).toBe(a);
    expect(newest(undefined, b)).toBe(b);
  });
});

describe('Tile', () => {
  test('shows the last result and, at edit level, the quick buttons', () => {
    const root = show(client.Tile, { ...common, data: fixture, level: 'edit', api: api() });
    expect(root.querySelector('.big')?.textContent?.trim()).toBe('10');
    const labels = [...root.querySelectorAll('[data-edit] button')].map((b) => b.textContent?.trim());
    expect(labels).toEqual(['d6', 'Coin', 'Dinner']);
  });

  test('the tile button uses the list named in the setting, else the first list', () => {
    const labels = (quickList: string) =>
      [...show(client.Tile, { ...common, settings: { quickList }, data: fixture, level: 'edit', api: api() }).querySelectorAll('[data-edit] button')].map((b) => b.textContent?.trim());
    expect(labels('bins')).toEqual(['d6', 'Coin', 'Bins']);
    expect(labels('nope')).toEqual(['d6', 'Coin', 'Dinner']);
  });

  test('a viewer gets no buttons', () => {
    const root = show(client.Tile, { ...common, data: fixture, level: 'view', api: api() });
    expect(root.querySelector('button')).toBeNull();
  });

  test('the buttons call the roll, coin and pick routes', async () => {
    const post = vi.fn(() => Promise.resolve(fixture.results[0]));
    const root = show(client.Tile, { ...common, data: fixture, level: 'edit', api: api({ post }) });
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-edit] button')) {
      b.click();
      await settle();
    }
    expect(post.mock.calls).toEqual([['/roll', { notation: 'd6' }], ['/coin', undefined], ['/lists/l1/pick', undefined]]);
  });

  test('empty and loading states', () => {
    expect(show(client.Tile, { ...common, data: undefined, level: 'view', api: api() }).textContent).toContain('Loading');
    expect(show(client.Tile, { ...common, data: { results: [], lists: [] }, level: 'view', api: api() }).textContent).toContain('Nothing decided yet');
  });
});

describe('Detail', () => {
  const lists = [
    { id: 'l1', kind: 'pick', name: 'Dinner', items: ['Pizza', 'Soup'], used: [] },
    { id: 'l2', kind: 'rotation', name: 'Bins', items: ['Ann', 'Ben', 'Cy'], used: ['Ann'] },
  ];

  test('lists lists with rotation progress and history', async () => {
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api({ get: vi.fn(() => Promise.resolve(lists)) }) });
    await settle();
    expect(root.textContent).toContain('Pizza, Soup');
    expect(root.textContent).toContain('Had a turn: Ann');
    expect(root.querySelectorAll('ol li')).toHaveLength(3);
  });

  test('a rolled notation is posted; a rejected one shows the hint', async () => {
    const post = vi.fn(() => Promise.reject(new Error('422')));
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api({ post }) });
    await settle();
    const input = root.querySelector<HTMLInputElement>('input[maxlength="20"]')!;
    input.value = '99d6';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await settle();
    expect(post).toHaveBeenCalledWith('/roll', { notation: '99d6' });
    expect(root.textContent).toContain('Use a form like 2d6+1');
  });

  test('a viewer sees no controls', async () => {
    const root = show(client.Detail, { ...common, data: fixture, level: 'view', api: api({ get: vi.fn(() => Promise.resolve(lists)) }) });
    await settle();
    expect(root.querySelector('[data-edit]')).toBeNull();
    expect(root.textContent).toContain('Dinner');
  });
});
