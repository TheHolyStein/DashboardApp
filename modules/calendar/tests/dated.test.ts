import { describe, expect, it } from 'vitest';
import { applyMigrations, createMockHost, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { NOW, USERS, as, create, personal, base } from './api-helpers.js';

const ITEM = {
  id: 't1', kind: 'todo', title: 'Buy flowers', start: '2027-01-05', end: null, allDay: true, icon: null, color: null, done: false,
  createdBy: 'u1', creatorLabel: null, href: '/?p=todo', toggleUrl: '/api/m/todo/items/t1/toggle',
};

async function datedSetup(provider: (args: unknown, as: string) => Promise<unknown[]>) {
  const host = createMockHost(server.manifest, { now: NOW, providers: { 'dated.items': provider } });
  applyMigrations(host, server.migrations ?? []);
  host.setUsers(USERS);
  await server.setup?.(host);
  return { host, router: createMockRouter(server, host) };
}

describe('calendar dated items', () => {
  it('declares the page, the query and the query.changed subscription', () => {
    expect(server.manifest.page).toEqual({ order: 10, title: 'Calendar', icon: 'calendar' });
    expect(server.manifest.queries).toEqual(['dated.items']);
    expect(server.manifest.subscribes).toContain('query.changed');
  });

  it('GET /dated merges the providers for the calling user', async () => {
    const { host, router } = await datedSetup(() => Promise.resolve([ITEM]));
    const res = await router.call('GET', '/dated', { ...as('u2', 'view'), query: { from: '2027-01-01T00:00:00Z', to: '2027-02-01T00:00:00Z' } });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [{ ...ITEM, source: 'mock' }], failed: [] });
    expect(host.queried).toEqual([{ name: 'dated.items', args: { from: '2027-01-01T00:00:00Z', to: '2027-02-01T00:00:00Z' }, as: 'u2' }]);
  });

  it('reports a failing provider in failed', async () => {
    const { router } = await datedSetup(() => Promise.reject(new Error('boom')));
    const res = await router.call('GET', '/dated', { ...as('u1', 'view'), query: { from: '2027-01-01T00:00:00Z', to: '2027-02-01T00:00:00Z' } });
    expect(res.body).toEqual({ items: [], failed: ['mock'] });
  });

  it('query.changed for dated.items pushes a refresh signal to the page, other queries do not', async () => {
    const { host } = await datedSetup(() => Promise.resolve([]));
    const handler = server.on?.['query.changed'];
    expect(handler).toBeTypeOf('function');
    await handler!({ name: 'shopping.needs', source: 'basket' }, host);
    expect(host.pushed).toEqual([]);
    await handler!({ name: 'dated.items', source: 'todo' }, host);
    expect(host.pushed).toHaveLength(1);
    expect(host.pushed[0]!.instanceId).toBeNull();
  });

  it('GET /events carries the creator of each event', async () => {
    const { router } = await datedSetup(() => Promise.resolve([]));
    const cal = await personal(router, 'u2');
    await create(router, 'u2', { calendarId: cal, title: 'Dentist', ...base });
    const res = await router.call('GET', '/events', { ...as('u2', 'view'), query: { from: '2027-01-01T00:00:00Z', to: '2027-02-01T00:00:00Z' } });
    const list = (res.body as { events: Array<{ title: string; creatorId: string }> }).events;
    expect(list.map((e) => [e.title, e.creatorId])).toEqual([['Dentist', 'u2']]);
  });
});
