import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushSync, mount, tick, unmount, type Component } from 'svelte';
import type { ModuleApi, PageProps } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';

beforeEach(() => vi.setSystemTime(new Date('2026-12-14T07:00:00Z')));
afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await tick();
  }
  flushSync();
};

test('a change of the page data reloads the dated items once', async () => {
  const get = vi.fn((path: string) => Promise.resolve(path === '/calendars' ? { calendars: [] } : path === '/dated' ? { items: [], failed: [] } : { events: [] }));
  const api = { get, put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi;
  const props = $state<PageProps>({
    data: null, updatedAt: null, stale: false, level: 'edit', api, t: identityT, locale: 'en-GB', timeZone: 'Europe/Berlin', now: () => Date.parse('2026-12-14T09:00:00Z'),
    params: { view: 'week', date: '2026-12-14' }, navigate: vi.fn(), users: [], me: 'anna', call: vi.fn(() => Promise.resolve(undefined)),
  });
  const target = document.body.appendChild(document.createElement('div'));
  const inst = mount(client.page as unknown as Component<Record<string, unknown>>, { target, props: props as unknown as Record<string, unknown> });
  await settle();
  const dated = (): number => get.mock.calls.filter((c) => c[0] === '/dated').length;
  const before = dated();
  props.data = { datedChangedAt: 123 };
  await settle();
  expect(dated()).toBe(before + 1);
  void unmount(inst);
});
