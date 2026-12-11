import { describe, expect, it } from 'vitest';
import type { EventPayload } from '@dash/contract';
import server from '../server/index.js';
import { as, events, setup } from './api-helpers.js';
import { davSetup, multistatus, propfindBody } from './caldav/helpers.js';

type Summary = EventPayload<'todo.day.summary'>;
const summary = (userId: string, date: string, titles: Array<[string, string]>): Summary => ({
  userId,
  date,
  overdue: 0,
  due: titles.map(([title, list], i) => ({ id: `t${i}`, title, list: list as Summary['due'][number]['list'] })),
});

const handler = server.on?.['todo.day.summary'];
const calendars = async (router: Awaited<ReturnType<typeof setup>>['router'], user: string) =>
  ((await router.call('GET', '/calendars', as(user, 'view'))).body as { calendars: Array<{ id: string; name: string; kind: string; access: string }> }).calendars;

describe('chores calendar', () => {
  it('subscribes to todo.day.summary', () => {
    expect(server.manifest.subscribes).toContain('todo.day.summary');
    expect(handler).toBeTypeOf('function');
  });

  it('shows nothing while showChores is absent or false', async () => {
    const { host, router } = await setup();
    await handler!(summary('u1', '2027-01-05', [['Bins', 'chores']]), host);
    expect((await calendars(router, 'u1')).map((c) => c.name)).toEqual(['Personal']);
    expect(await events(router, 'u1')).toEqual([]);
    await host.store.set('showChores', false);
    expect((await calendars(router, 'u1')).map((c) => c.name)).toEqual(['Personal']);
    expect(await events(router, 'u1')).toEqual([]);
  });

  it('shows a read-only Chores calendar with the user\'s own chores as all-day events', async () => {
    const { host, router } = await setup();
    await host.store.set('showChores', true);
    await handler!(summary('u1', '2027-01-05', [['Bins', 'chores'], ['Milk', 'shopping']]), host);
    await handler!(summary('u2', '2027-01-05', [['Vacuum', 'chores']]), host);

    const cals = await calendars(router, 'u1');
    expect(cals.find((c) => c.id === 'chores')).toMatchObject({ name: 'Chores', kind: 'subscription', access: 'view' });
    const list = await events(router, 'u1');
    expect(list.map((e) => [e.title, e.calendarId, e.allDay, e.start, e.end, e.editable])).toEqual([['Bins', 'chores', true, '2027-01-05', '2027-01-06', false]]);
    expect(list[0]!.startUtc).toBe('2027-01-05T00:00:00.000Z');
    expect((await events(router, 'u2')).map((e) => e.title)).toEqual(['Vacuum']);
    // outside the range, or with the calendar filtered out
    expect(await events(router, 'u1', '2027-02-01T00:00:00Z', '2027-03-01T00:00:00Z')).toEqual([]);
    const only = await router.call('GET', '/events', { ...as('u1'), query: { from: '2027-01-01T00:00:00Z', to: '2027-02-01T00:00:00Z', calendarIds: 'other' } });
    expect((only.body as { events: unknown[] }).events).toEqual([]);
  });

  it('the latest summary per user and date wins', async () => {
    const { host, router } = await setup();
    await host.store.set('showChores', true);
    await handler!(summary('u1', '2027-01-05', [['Bins', 'chores'], ['Dishes', 'chores']]), host);
    await handler!(summary('u1', '2027-01-05', [['Dishes', 'chores']]), host);
    expect((await events(router, 'u1')).map((e) => e.title)).toEqual(['Dishes']);
    await handler!(summary('u1', '2027-01-05', [['Milk', 'shopping']]), host);
    expect(await events(router, 'u1')).toEqual([]);
  });

  it('drops entries older than 60 days', async () => {
    const { host } = await setup(); // now = 2027-01-04
    await host.store.set('showChores', true);
    await handler!(summary('u1', '2026-10-01', [['Old', 'chores']]), host);
    await handler!(summary('u1', '2026-11-10', [['Recent', 'chores']]), host);
    await handler!(summary('u1', '2027-01-04', [['Today', 'chores']]), host);
    const dates = host.store.db.all<{ date: string }>('SELECT date FROM m_calendar_chores ORDER BY date').map((r) => r.date);
    expect(dates).toEqual(['2026-11-10', '2027-01-04']);
  });

  it('is never part of CalDAV', async () => {
    const { host, router, call } = await davSetup();
    await host.store.set('showChores', true);
    await handler!(summary('u1', '2027-01-05', [['Bins', 'chores']]), host);
    expect((await calendars(router, 'u1')).some((c) => c.id === 'chores')).toBe(true);
    const list = multistatus(await call('u1', 'PROPFIND', '/dav/calendars/dani/', { headers: { depth: '1' }, body: propfindBody('D:displayname') }));
    expect(list.map((r) => r.href).some((h) => h.includes('chores'))).toBe(false);
    expect(list).toHaveLength(2);
  });
});
