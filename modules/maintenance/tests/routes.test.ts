import { describe, expect, it } from 'vitest';
import type { QueryResult } from '@dash/contract';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { HistoryList, TaskList } from '../manifest.js';

const NOW = new Date('2026-12-16T09:00:00Z');
const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana', role: 'admin' as const, timeZone: 'Europe/Berlin' },
  { id: 'u2', name: 'Eli', handle: 'eli', role: 'member' as const, timeZone: 'UTC' },
];

async function setup() {
  const host = await createMockHostWithSetup(server, { now: NOW, prepare: (h) => h.setUsers(USERS) });
  host.setInstances([{ id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} }]);
  const router = createMockRouter(server, host);
  const edit = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, user = 'u1') =>
    router.call(method, path, { level: 'edit', ...(body === undefined ? {} : { body }), user: { id: user, name: user, role: 'admin' } });
  return { host, router, edit };
}

const smoke = { title: 'Smoke detector', every: 1, unit: 'year', lastDone: '2025-12-20', remindDays: 7 };

describe('routes', () => {
  it('creates a task, computes next due and days, pushes a snapshot and publishes query.changed', async () => {
    const { host, edit } = await setup();
    const res = await edit('POST', '/tasks', smoke);
    expect(res.status).toBe(200);
    const list = res.body as TaskList;
    expect(list.tasks[0]).toMatchObject({ title: 'Smoke detector', area: 'home', nextDue: '2026-12-20', days: 4 });
    expect(host.pushed.at(-1)).toEqual({ instanceId: 'i1', data: { total: 1, tasks: [{ id: list.tasks[0]?.id, title: 'Smoke detector', area: 'home', nextDue: '2026-12-20' }] } });
    expect(host.published.some((e) => e.name === 'query.changed')).toBe(true);
  });

  it('sorts by next due and a missing last done defaults to today', async () => {
    const { edit } = await setup();
    await edit('POST', '/tasks', { title: 'B', every: 1, unit: 'week' });
    const res = await edit('POST', '/tasks', smoke);
    const list = res.body as TaskList;
    expect(list.tasks.map((t) => t.title)).toEqual(['Smoke detector', 'B']);
    expect(list.tasks[1]?.nextDue).toBe('2026-12-23');
  });

  it('rejects bad bodies with 422, a viewer with 403, a future last done with 422', async () => {
    const { router, edit } = await setup();
    expect((await edit('POST', '/tasks', { title: '', every: 1, unit: 'day' })).status).toBe(422);
    expect((await edit('POST', '/tasks', { title: 'x', every: 1, unit: 'decade' })).status).toBe(422);
    expect((await edit('POST', '/tasks', { title: 'x', every: 99, unit: 'year' })).status).toBe(422);
    expect((await edit('POST', '/tasks', { title: 'x', every: 1, unit: 'day', lastDone: '2027-01-01' })).status).toBe(422);
    expect((await edit('POST', '/tasks', { title: 'x', every: 1, unit: 'day', lastDone: '2026-02-30' })).status).toBe(422);
    for (const [m, p] of [['POST', '/tasks'], ['PATCH', '/tasks/x'], ['DELETE', '/tasks/x'], ['POST', '/tasks/x/done'], ['DELETE', '/history/x']] as const) {
      expect((await router.call(m, p, { level: 'view', body: smoke })).status).toBe(403);
    }
    expect((await router.call('GET', '/tasks', { level: 'view' })).status).toBe(200);
  });

  it('mark done logs history, resets next due, and sums cost per year', async () => {
    const { edit } = await setup();
    const id = ((await edit('POST', '/tasks', smoke)).body as TaskList).tasks[0]?.id ?? '';
    const done = (await edit('POST', `/tasks/${id}/done`, { note: 'new battery', costCents: 1250 }, 'u2')).body as TaskList;
    expect(done.tasks[0]).toMatchObject({ lastDone: '2026-12-16', nextDue: '2027-12-16' });
    await edit('POST', `/tasks/${id}/done`, { doneOn: '2025-03-01', costCents: 500 });
    const hist = (await edit('GET', `/tasks/${id}/history`)).body as HistoryList;
    expect(hist.entries.map((e) => [e.doneOn, e.doneBy, e.costCents])).toEqual([['2026-12-16', 'Eli', 1250], ['2025-03-01', 'Dana', 500]]);
    expect(hist.years).toEqual([{ year: 2026, cents: 1250, count: 1 }, { year: 2025, cents: 500, count: 1 }]);
    // backfilled older entry did not move last done
    expect(((await edit('GET', '/tasks')).body as TaskList).tasks[0]?.lastDone).toBe('2026-12-16');
    expect((await edit('POST', `/tasks/${id}/done`, { doneOn: '2027-01-01' })).status).toBe(422);
    expect((await edit('POST', `/tasks/${id}/done`, { costCents: -1 })).status).toBe(422);
    expect((await edit('POST', '/tasks/nope/done', {})).status).toBe(404);
  });

  it('deleting a history entry recomputes last done; deleting a task is 204 and drops history', async () => {
    const { edit } = await setup();
    const id = ((await edit('POST', '/tasks', smoke)).body as TaskList).tasks[0]?.id ?? '';
    await edit('POST', `/tasks/${id}/done`, {});
    const hist = (await edit('GET', `/tasks/${id}/history`)).body as HistoryList;
    expect((await edit('DELETE', `/history/${hist.entries[0]?.id}`)).status).toBe(204);
    expect(((await edit('GET', '/tasks')).body as TaskList).tasks[0]?.lastDone).toBe('2025-12-20');
    await edit('POST', `/tasks/${id}/done`, {});
    expect((await edit('DELETE', `/tasks/${id}`)).status).toBe(204);
    expect((await edit('GET', `/tasks/${id}/history`)).status).toBe(404);
  });

  it('patch updates fields; month math clamps to month end', async () => {
    const { edit } = await setup();
    const id = ((await edit('POST', '/tasks', smoke)).body as TaskList).tasks[0]?.id ?? '';
    const res = (await edit('PATCH', `/tasks/${id}`, { every: 1, unit: 'month', lastDone: '2026-01-31', remindDays: null, notes: 'n' })).body as TaskList;
    expect(res.tasks[0]).toMatchObject({ nextDue: '2026-02-28', remindDays: null, notes: 'n' });
    expect((await edit('PATCH', '/tasks/none', { title: 'x' })).status).toBe(404);
  });
});

describe('regressions', () => {
  it('patching other fields keeps base_done, so deleting a mistaken entry restores the earlier date', async () => {
    const { edit } = await setup();
    const id = ((await edit('POST', '/tasks', smoke)).body as TaskList).tasks[0]?.id ?? '';
    await edit('POST', `/tasks/${id}/done`, {});
    await edit('PATCH', `/tasks/${id}`, { notes: 'edited' }); // editor without lastDone
    const hist = (await edit('GET', `/tasks/${id}/history`)).body as HistoryList;
    await edit('DELETE', `/history/${hist.entries[0]?.id}`);
    expect(((await edit('GET', '/tasks')).body as TaskList).tasks[0]?.lastDone).toBe('2025-12-20');
  });

  it('concurrent done calls never leave the older date', async () => {
    const { edit } = await setup();
    const id = ((await edit('POST', '/tasks', smoke)).body as TaskList).tasks[0]?.id ?? '';
    await Promise.all([edit('POST', `/tasks/${id}/done`, { doneOn: '2026-12-10' }), edit('POST', `/tasks/${id}/done`, { doneOn: '2026-12-15' }), edit('POST', `/tasks/${id}/done`, { doneOn: '2026-12-12' })]);
    expect(((await edit('GET', '/tasks')).body as TaskList).tasks[0]?.lastDone).toBe('2026-12-15');
  });
});

describe('dated.items', () => {
  it('lists next due dates in range as all-day items in the asker zone', async () => {
    const { host, edit } = await setup();
    await edit('POST', '/tasks', smoke);
    const ask = async (userId: string, from: string, to: string): Promise<Array<QueryResult<'dated.items'>>> =>
      (await server.answer?.['dated.items']?.({ userId, now: NOW }, { from, to }, host)) ?? [];
    const berlin = await ask('u1', '2026-12-19T23:00:00Z', '2026-12-20T23:00:00Z');
    expect(berlin).toHaveLength(1);
    expect(berlin[0]).toMatchObject({ kind: 'maintenance', allDay: true, start: '2026-12-19T23:00:00.000Z', toggleUrl: null });
    expect(await ask('u2', '2026-12-19T23:00:00Z', '2026-12-20T00:00:00Z')).toHaveLength(0);
    expect(await ask('u2', '2026-12-20T00:00:00Z', '2026-12-21T00:00:00Z')).toHaveLength(1);
  });
});

describe('remind job', () => {
  const run = (host: Awaited<ReturnType<typeof setup>>['host']) =>
    server.jobs?.['remind']?.({ host, instance: null, signal: new AbortController().signal });

  it('notifies once in the reminder window and once on the due date, not before 08:00 home time', async () => {
    const { host, edit } = await setup();
    await edit('POST', '/tasks', smoke); // due 2026-12-20, remind 7 days before
    host.setNow(new Date('2026-12-16T06:30:00Z')); // 07:30 Berlin: too early
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-16T08:00:00Z'));
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.maintenance.notify.soon', vars: { days: 4 } });
    host.setNow(new Date('2026-12-20T08:00:00Z'));
    await run(host);
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.maintenance.notify.soon', 'm.maintenance.notify.today']);
  });

  it('re-arms after mark done (new due date) and uses the first admin zone, UTC when no users', async () => {
    const { host, edit } = await setup();
    const id = ((await edit('POST', '/tasks', { ...smoke, lastDone: '2026-12-10', unit: 'day', every: 6 })).body as TaskList).tasks[0]?.id ?? '';
    host.setNow(new Date('2026-12-16T08:00:00Z'));
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.maintenance.notify.today']);
    await edit('POST', `/tasks/${id}/done`, {});
    host.setNow(new Date('2026-12-22T08:00:00Z'));
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.maintenance.notify.today', 'm.maintenance.notify.today']);
    host.setUsers([]);
    host.setNow(new Date('2026-12-28T07:30:00Z')); // before 08:00 UTC: default zone is UTC
    await run(host);
    expect(host.notified).toHaveLength(2);
  });

  it('falls back to UTC for an invalid admin zone', async () => {
    const { host, edit } = await setup();
    host.setUsers([{ ...USERS[0]!, timeZone: 'Mars/Base' }]);
    await edit('POST', '/tasks', { title: 'x', every: 1, unit: 'day', lastDone: '2026-12-10' });
    host.setNow(new Date('2026-12-16T07:59:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-16T08:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(1);
  });
});
