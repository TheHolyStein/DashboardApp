import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { Snapshot, TaskList } from '../manifest.js';
import { parseCents, daysUntil } from '../client/format.js';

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
const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await tick();
  }
};
const common = { updatedAt: null, stale: false, settings: {}, instanceId: 'i1', size: { w: 3, h: 2 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined };

describe('format', () => {
  test('parseCents', () => {
    expect([parseCents('12,50'), parseCents('3'), parseCents(''), parseCents('x')]).toEqual([1250, 300, null, 'invalid']);
    expect(daysUntil('2026-12-16', '2026-12-10')).toBe(-6);
  });
});

describe('Tile', () => {
  test('shows at most three tasks', () => {
    const data = { ...fixture, tasks: [...fixture.tasks, { id: 't4', title: 'Four', area: 'home', nextDue: '2030-01-01' }] };
    const root = show(client.Tile, { ...common, data, level: 'view', api: {} });
    expect(root.querySelectorAll('li')).toHaveLength(3);
  });
});

describe('Detail', () => {
  const list: TaskList = { today: '2026-12-16', tasks: [] };
  test('empty state offers suggestions that post a task (edit only)', async () => {
    const post = vi.fn(() => Promise.resolve(list));
    const api = { get: vi.fn(() => Promise.resolve(list)), post } as unknown as ModuleApi;
    const root = show(client.Detail, { ...common, level: 'edit', api });
    await settle();
    const buttons = [...root.querySelectorAll('.suggest button')];
    expect(buttons).toHaveLength(4);
    (buttons[2] as HTMLButtonElement).click();
    await settle();
    expect(post).toHaveBeenCalledWith('/tasks', expect.objectContaining({ title: 'Change tyres', every: 6, unit: 'month', area: 'car' }));
  });
  test('viewer sees no edit controls', async () => {
    const api = { get: vi.fn(() => Promise.resolve(list)) } as unknown as ModuleApi;
    const root = show(client.Detail, { ...common, level: 'view', api });
    await settle();
    expect(root.querySelector('[data-edit]')).toBeNull();
  });
});
