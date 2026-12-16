import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import type { ModuleInstance } from '@dash/contract';
import server from '../server/index.js';
import type { Entry, GoalList, Snapshot } from '../manifest.js';

const INSTANCES: ModuleInstance[] = [
  { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
  { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
];
const U2 = { id: 'u2' };

async function setup(now = '2026-12-12T10:00:00Z'): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: 'Europe/Berlin' },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances(INSTANCES);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const goalBody = { title: 'Run', unit: 'km', target: 100, start: '2026-12-01', deadline: '2026-12-31' };
async function create(router: MockRouter, extra: Record<string, unknown> = {}, user = { id: 'u1' }): Promise<string> {
  const res = await router.call('POST', '/goals', { level: 'edit', user, body: { ...goalBody, ...extra } });
  expect(res.status).toBe(200);
  const title = (extra['title'] as string | undefined) ?? goalBody.title;
  return (res.body as GoalList).goals.find((g) => g.mine && g.title === title)!.id;
}
const snap = (host: MockHost, instanceId: string): Snapshot =>
  [...host.pushed].reverse().find((p) => p.instanceId === instanceId)!.data as Snapshot;
const lastSnap = (host: MockHost, instanceId: string): Snapshot | undefined =>
  [...host.pushed].reverse().find((p) => p.instanceId === instanceId)?.data as Snapshot | undefined;

describe('goals routes', () => {
  it('creates a goal and pushes the owner snapshot only', async () => {
    const { host, router } = await setup();
    const res = await router.call('POST', '/goals', { level: 'edit', body: { ...goalBody, milestones: [{ label: 'Half', at: 50 }] } });
    const list = res.body as GoalList;
    expect(list.date).toBe('2026-12-12');
    expect(list.goals[0]).toMatchObject({ title: 'Run', progress: 0, percent: 0, mine: true, milestones: [{ label: 'Half', at: 50, reached: false }] });
    expect(snap(host, 'i1').goals).toHaveLength(0); // private: not in the pushed snapshot
    expect(lastSnap(host, 'i2')?.goals ?? []).toHaveLength(0);
  });

  it('never pushes a private goal (title or numbers) and bumps rev on writes', async () => {
    const { host, router } = await setup();
    const id = await create(router, { title: 'Quit smoking secretly', target: 7777.5 });
    await router.call('POST', `/goals/${id}/entries`, { level: 'edit', body: { amount: 1234.5, note: 'diary' } });
    await create(router, { title: 'Open one', shared: true });
    const pushed = JSON.stringify(host.pushed);
    expect(pushed).not.toContain('smoking');
    expect(pushed).not.toContain('7777');
    expect(pushed).not.toContain('1234');
    expect(pushed).not.toContain('diary');
    const first = (host.pushed[0]!.data as Snapshot).rev;
    expect(snap(host, 'i1').rev).not.toBe(first);
    expect(snap(host, 'i1').goals.map((g) => g.title)).toEqual(['Open one']);
  });

  it('enforces the goal, milestone and entry caps', async () => {
    const { host, router } = await setup();
    const many = Array.from({ length: 21 }, (_, i) => ({ label: `m${i}`, at: 1 }));
    expect((await router.call('POST', '/goals', { level: 'edit', body: { ...goalBody, milestones: many } })).status).toBe(422);
    for (let i = 0; i < 100; i++) host.store.db.run("INSERT INTO m_goals_goals (id, owner_id, title, unit, target, start_date, deadline, shared) VALUES (?, 'u1', 't', '', 1, '2026-12-01', '2026-12-31', 0)", [`x${i}`]);
    expect((await router.call('POST', '/goals', { level: 'edit', body: goalBody })).status).toBe(422);
    host.store.db.run("INSERT INTO m_goals_goals (id, owner_id, title, unit, target, start_date, deadline, shared) VALUES ('u2g', 'u2', 't', '', 1, '2026-12-01', '2026-12-31', 0)");
    for (let i = 0; i < 2000; i++) host.store.db.run("INSERT INTO m_goals_entries (id, goal_id, amount, note, date, created_at) VALUES (?, 'u2g', 1, '', '2026-12-01', 'x')", [`e${i}`]);
    const res = await router.call('POST', '/goals/u2g/entries', { level: 'edit', user: U2, body: { amount: 1 } });
    expect(res.status).toBe(422);
  });

  it('logs progress, computes pace and reaches milestones and done', async () => {
    const { router } = await setup(); // day 11 of 30 span -> expected 100*11/30
    const id = await create(router, { milestones: [{ label: 'Half', at: 50 }] });
    let res = await router.call('POST', `/goals/${id}/entries`, { level: 'edit', body: { amount: 60, note: 'long run' } });
    let g = (res.body as GoalList).goals[0]!;
    expect(g).toMatchObject({ progress: 60, percent: 60, expected: 36.67, delta: 23.33, done: false });
    expect(g.milestones[0]!.reached).toBe(true);
    res = await router.call('POST', `/goals/${id}/entries`, { level: 'edit', body: { amount: 40, date: '2026-12-10' } });
    g = (res.body as GoalList).goals[0]!;
    expect(g.done).toBe(true);
    expect(res.status).toBe(200);
    const hist = await router.call('GET', `/goals/${id}/entries`, { level: 'view' });
    expect((hist.body as Entry[]).map((e) => e.amount)).toEqual([60, 40]);
  });

  it('pace follows the owner time zone date (midnight job moves it)', async () => {
    const { host, router } = await setup('2026-12-12T23:30:00Z'); // Berlin already 13th
    await create(router);
    expect(snap(host, 'i1').date).toBe('2026-12-13');
    host.setNow(new Date('2026-12-13T23:30:00Z'));
    const job = server.jobs!['midnight']!;
    await job({ host, instance: null, signal: new AbortController().signal });
    expect(snap(host, 'i1').date).toBe('2026-12-14');
  });

  it('keeps private goals private and shows shared ones read-only', async () => {
    const { host, router } = await setup();
    const priv = await create(router, { title: 'Secret' });
    const pub = await create(router, { title: 'Open', shared: true });
    await router.call('POST', `/goals/${priv}/entries`, { level: 'edit', body: { amount: 5, note: 'hidden' } });
    const mine = await router.call('GET', '/goals', { level: 'view', user: U2 });
    const goals = (mine.body as GoalList).goals;
    expect(goals.map((g) => g.title)).toEqual(['Open']);
    expect(goals[0]).toMatchObject({ mine: false, ownerName: 'Dana' });
    expect(JSON.stringify(host.pushed.filter((p) => p.instanceId === 'i2'))).not.toContain('Secret');
    expect((await router.call('GET', `/goals/${priv}/entries`, { level: 'view', user: U2 })).status).toBe(404);
    expect((await router.call('GET', `/goals/${pub}/entries`, { level: 'view', user: U2 })).status).toBe(200);
    // only the owner edits
    expect((await router.call('PATCH', `/goals/${pub}`, { level: 'edit', user: U2, body: { title: 'x' } })).status).toBe(404);
    expect((await router.call('POST', `/goals/${pub}/entries`, { level: 'edit', user: U2, body: { amount: 1 } })).status).toBe(404);
    expect((await router.call('DELETE', `/goals/${pub}`, { level: 'edit', user: U2 })).status).toBe(404);
  });

  it('unsharing removes the goal from the snapshot', async () => {
    const { host, router } = await setup();
    const id = await create(router, { shared: true });
    expect(snap(host, 'i1').goals).toHaveLength(1);
    await router.call('PATCH', `/goals/${id}`, { level: 'edit', body: { shared: false } });
    expect(snap(host, 'i1').goals).toHaveLength(0);
  });

  it('edits a goal and validates milestones against the target', async () => {
    const { router } = await setup();
    const id = await create(router, { milestones: [{ label: 'Half', at: 50 }] });
    expect((await router.call('PATCH', `/goals/${id}`, { level: 'edit', body: { target: 40 } })).status).toBe(422);
    const ok = await router.call('PATCH', `/goals/${id}`, { level: 'edit', body: { target: 200, milestones: [] } });
    expect((ok.body as GoalList).goals[0]).toMatchObject({ target: 200, milestones: [] });
    expect((await router.call('PATCH', `/goals/${id}`, { level: 'edit', body: {} })).status).toBe(422);
  });

  it('rejects bad input with 422 and viewers with 403', async () => {
    const { router } = await setup();
    const post = (body: unknown, level: 'edit' | 'view' = 'edit') => router.call('POST', '/goals', { level, body });
    expect((await post({ ...goalBody, title: '' })).status).toBe(422);
    expect((await post({ ...goalBody, target: 0 })).status).toBe(422);
    expect((await post({ ...goalBody, deadline: '2026-11-30' })).status).toBe(422);
    expect((await post({ ...goalBody, deadline: '2026-02-30' })).status).toBe(422);
    expect((await post(goalBody, 'view')).status).toBe(403);
    const id = await create(router);
    const entry = (body: unknown) => router.call('POST', `/goals/${id}/entries`, { level: 'edit', body });
    expect((await entry({ amount: 0 })).status).toBe(422);
    expect((await entry({ amount: 1, date: '2026-12-13' })).status).toBe(422);
    expect((await entry({ amount: 1, date: 'nope' })).status).toBe(422);
    expect((await router.call('POST', `/goals/${id}/entries`, { level: 'view', body: { amount: 1 } })).status).toBe(403);
    expect((await router.call('DELETE', `/goals/${id}`, { level: 'view' })).status).toBe(403);
  });

  it('deletes entries and goals with 204', async () => {
    const { router } = await setup();
    const id = await create(router);
    await router.call('POST', `/goals/${id}/entries`, { level: 'edit', body: { amount: 5 } });
    const [e] = (await router.call('GET', `/goals/${id}/entries`, { level: 'view' })).body as Entry[];
    expect((await router.call('DELETE', `/goals/${id}/entries/${e!.id}`, { level: 'edit' })).status).toBe(204);
    expect((await router.call('DELETE', `/goals/${id}/entries/${e!.id}`, { level: 'edit' })).status).toBe(404);
    expect((await router.call('DELETE', `/goals/${id}`, { level: 'edit' })).status).toBe(204);
    expect((await router.call('GET', `/goals/${id}/entries`, { level: 'view' })).status).toBe(404);
  });

  it('sorts open goals by deadline before finished ones', async () => {
    const { router } = await setup();
    await create(router, { title: 'Late', deadline: '2027-01-31' });
    await create(router, { title: 'Soon', deadline: '2026-12-20' });
    const res = await router.call('GET', '/goals', { level: 'view' });
    expect((res.body as GoalList).goals.map((g) => g.title)).toEqual(['Soon', 'Late']);
  });
});
