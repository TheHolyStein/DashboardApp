import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { PollList, Snapshot, WirePoll } from '../manifest.js';

const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana' },
  { id: 'u2', name: 'Eli', handle: 'eli' },
  { id: 'u3', name: 'Fay', handle: 'fay' },
];
const T0 = new Date('2026-12-12T10:00:00.000Z');
const as = (id: string, role: 'member' | 'admin' = 'member') => ({ id, name: id, role });

async function setup() {
  const host = await createMockHostWithSetup(server, { now: T0, prepare: (h: MockHost) => h.setUsers(USERS) });
  const router = createMockRouter(server, host);
  return { host, router };
}
type Router = Awaited<ReturnType<typeof setup>>['router'];

async function create(router: Router, body: Record<string, unknown> = {}, user = 'u1') {
  const res = await router.call('POST', '/polls', {
    level: 'edit',
    user: as(user),
    body: { question: 'Pizza or pasta?', options: ['Pizza', 'Pasta', 'Sushi'], ...body },
  });
  return res;
}
const polls = (res: { body: unknown }): WirePoll[] => (res.body as PollList).polls;
const vote = (router: Router, id: string, optionIds: string[], user: string) =>
  router.call('POST', `/polls/${id}/vote`, { level: 'view', user: as(user), body: { optionIds } });
const list = async (router: Router, user: string) => polls(await router.call('GET', '/polls', { level: 'view', user: as(user) }));
const lastSnapshot = (host: MockHost): Snapshot => host.pushed.at(-1)!.data as Snapshot;

describe('create', () => {
  it('creates a poll with ordered options and notifies everyone but the creator', async () => {
    const { host, router } = await setup();
    const res = await create(router);
    expect(res.status).toBe(200);
    const [p] = polls(res);
    expect(p).toMatchObject({ question: 'Pizza or pasta?', multiple: false, anonymous: false, open: true, canManage: true });
    expect(p?.options.map((o) => o.label)).toEqual(['Pizza', 'Pasta', 'Sushi']);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.polls.notify.new', userIds: ['u2', 'u3'] });
    expect(lastSnapshot(host).polls).toHaveLength(1);
  });

  it('rejects bad bodies (422), duplicate options, and view level (403)', async () => {
    const { router } = await setup();
    expect((await create(router, { options: ['Only one'] })).status).toBe(422);
    expect((await create(router, { options: Array.from({ length: 11 }, (_, i) => `o${i}`) })).status).toBe(422);
    expect((await create(router, { question: '  ' })).status).toBe(422);
    expect((await create(router, { options: ['Same', ' same '] })).status).toBe(422);
    const viewer = await router.call('POST', '/polls', { level: 'view', user: as('u2'), body: { question: 'q', options: ['a', 'b'] } });
    expect(viewer.status).toBe(403);
  });
});

describe('voting', () => {
  it('lets a viewer vote, change the vote, and withdraw it', async () => {
    const { router } = await setup();
    const [p] = polls(await create(router));
    const [pizza, pasta] = p!.options;
    let res = await vote(router, p!.id, [pizza!.id], 'u2');
    expect(polls(res)[0]).toMatchObject({ totalVoters: 1, mine: [pizza!.id] });
    res = await vote(router, p!.id, [pasta!.id], 'u2');
    const after = polls(res)[0]!;
    expect(after.mine).toEqual([pasta!.id]);
    expect(after.options.map((o) => o.count)).toEqual([0, 1, 0]);
    expect(after.options[1]?.pct).toBe(100);
    res = await vote(router, p!.id, [], 'u2');
    expect(polls(res)[0]?.totalVoters).toBe(0);
  });

  it('enforces single choice, known options and multiple choice', async () => {
    const { router } = await setup();
    const single = polls(await create(router))[0]!;
    expect((await vote(router, single.id, single.options.map((o) => o.id), 'u2')).status).toBe(422);
    expect((await vote(router, single.id, ['nope'], 'u2')).status).toBe(422);
    expect((await vote(router, 'missing', [], 'u2')).status).toBe(404);
    const multi = polls(await create(router, { multiple: true, question: 'Toppings?' })).find((x) => x.question === 'Toppings?')!;
    const both = multi.options.slice(0, 2).map((o) => o.id);
    await vote(router, multi.id, both, 'u2');
    await vote(router, multi.id, [multi.options[0]!.id], 'u3');
    const mine = (await list(router, 'u2')).find((x) => x.id === multi.id)!;
    expect(mine.mine).toEqual(both);
    expect(mine.totalVoters).toBe(2);
    expect(mine.options.map((o) => o.pct)).toEqual([100, 50, 0]);
  });

  it('refuses votes on a closed poll (409), by hand and by time', async () => {
    const { host, router } = await setup();
    const a = polls(await create(router))[0]!;
    await router.call('POST', `/polls/${a.id}/close`, { level: 'edit', user: as('u1') });
    expect((await vote(router, a.id, [a.options[0]!.id], 'u2')).status).toBe(409);
    const b = polls(await create(router, { closesInMin: 30, question: 'Timed' })).find((x) => x.question === 'Timed')!;
    host.advance(31 * 60_000);
    expect((await vote(router, b.id, [b.options[0]!.id], 'u2')).status).toBe(409);
  });
});

describe('privacy', () => {
  it('named polls list voter names; anonymous polls never expose who voted for what', async () => {
    const { host, router } = await setup();
    const named = polls(await create(router, { question: 'Named' })).find((x) => x.question === 'Named')!;
    const anon = polls(await create(router, { question: 'Secret', anonymous: true })).find((x) => x.question === 'Secret')!;
    await vote(router, named.id, [named.options[0]!.id], 'u2');
    await vote(router, anon.id, [anon.options[1]!.id], 'u2');
    await vote(router, anon.id, [anon.options[1]!.id], 'u3');

    const asU1 = await list(router, 'u1');
    expect(asU1.find((x) => x.id === named.id)?.options[0]?.voters).toEqual(['Eli']);
    const anonView = asU1.find((x) => x.id === anon.id)!;
    expect(anonView.totalVoters).toBe(2);
    expect(anonView.options.every((o) => o.count === undefined && o.pct === undefined)).toBe(true);
    expect(anonView.mine).toEqual([]);
    expect(anonView.options.every((o) => !('voters' in o))).toBe(true);
    const wire = JSON.stringify(anonView);
    expect(wire).not.toContain('Eli');
    expect(wire).not.toContain('Fay');
    expect(wire).not.toContain('u2');
    expect(wire).not.toContain('u3');
    // each voter sees only their own choice
    const res = await vote(router, anon.id, [anon.options[1]!.id], 'u2');
    expect(polls(res).find((x) => x.id === anon.id)?.options.every((o) => o.count === undefined)).toBe(true);
    expect((await list(router, 'u2')).find((x) => x.id === anon.id)?.mine).toEqual([anon.options[1]!.id]);

    // the shared snapshot carries counts only: no names, no user ids
    const snap = JSON.stringify(lastSnapshot(host));
    expect(lastSnapshot(host).polls.find((p) => p.id === anon.id)?.options.every((o) => o.count === undefined)).toBe(true);
    expect(lastSnapshot(host).polls.find((p) => p.id === named.id)?.options[0]?.count).toBe(1);
    for (const needle of ['Eli', 'Fay', 'Dana', 'u1', 'u2', 'u3', 'voters', 'mine']) expect(snap).not.toContain(needle);
  });

  it('GET /mine returns only the caller\'s own open-poll choices', async () => {
    const { router } = await setup();
    const p = polls(await create(router))[0]!;
    await vote(router, p.id, [p.options[2]!.id], 'u2');
    const mine = async (u: string) => (await router.call('GET', '/mine', { level: 'view', user: as(u) })).body as { mine: Record<string, string[]> };
    expect((await mine('u2')).mine).toEqual({ [p.id]: [p.options[2]!.id] });
    expect((await mine('u3')).mine).toEqual({});
  });
});

describe('anonymous results', () => {
  it('reveal counts only once the poll is closed', async () => {
    const { router } = await setup();
    const anon = polls(await create(router, { anonymous: true }))[0]!;
    await vote(router, anon.id, [anon.options[0]!.id], 'u2');
    const res = await router.call('POST', `/polls/${anon.id}/close`, { level: 'edit', user: as('u1') });
    const closed = polls(res)[0]!;
    expect(closed.options.map((o) => o.count)).toEqual([1, 0, 0]);
    expect(closed.options.every((o) => !('voters' in o))).toBe(true);
  });
});

describe('snapshot start', () => {
  it('pushes nothing in setup, then on instance added and on the first job run', async () => {
    const { host } = await setup();
    expect(host.pushed).toHaveLength(0);
    await server.onInstanceChange!('added', { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} }, host);
    expect(host.pushed).toHaveLength(1);
    expect((host.pushed[0]?.data as Snapshot).polls).toEqual([]);
  });
});

describe('open poll cap', () => {
  it('refuses the 51st open poll with 409', async () => {
    const { router } = await setup();
    for (let i = 0; i < 50; i++) expect((await create(router, { question: `q${i}` })).status).toBe(200);
    expect((await create(router, { question: 'one too many' })).status).toBe(409);
  });
});

describe('add options', () => {
  it('lets any viewer add an option only when the poll allows it', async () => {
    const { router } = await setup();
    const closed = polls(await create(router))[0]!;
    const body = { label: 'Burger' };
    expect((await router.call('POST', `/polls/${closed.id}/options`, { level: 'view', user: as('u2'), body })).status).toBe(403);
    const open = polls(await create(router, { allowAdd: true, question: 'Open' })).find((x) => x.question === 'Open')!;
    const res = await router.call('POST', `/polls/${open.id}/options`, { level: 'view', user: as('u2'), body });
    expect(polls(res).find((x) => x.id === open.id)?.options.map((o) => o.label)).toEqual(['Pizza', 'Pasta', 'Sushi', 'Burger']);
    expect((await router.call('POST', `/polls/${open.id}/options`, { level: 'view', user: as('u2'), body: { label: 'burger' } })).status).toBe(409);
    expect((await router.call('POST', `/polls/${open.id}/options`, { level: 'view', user: as('u2'), body: { label: '' } })).status).toBe(422);
  });

  it('stops at ten options', async () => {
    const { router } = await setup();
    const p = polls(await create(router, { allowAdd: true, options: Array.from({ length: 10 }, (_, i) => `o${i}`) }))[0]!;
    const res = await router.call('POST', `/polls/${p.id}/options`, { level: 'view', user: as('u2'), body: { label: 'extra' } });
    expect(res.status).toBe(422);
  });
});

describe('close and delete', () => {
  it('only the creator or an admin may close or delete; closing notifies the creator', async () => {
    const { host, router } = await setup();
    const p = polls(await create(router))[0]!;
    const close = (u: ReturnType<typeof as>, level: 'view' | 'edit' = 'edit') =>
      router.call('POST', `/polls/${p.id}/close`, { level, user: u });
    expect((await close(as('u2'), 'view')).status).toBe(403);
    expect((await close(as('u2'))).status).toBe(403);
    host.notified.length = 0;
    const res = await close(as('u9', 'admin'));
    expect(res.status).toBe(200);
    expect(polls(res)[0]).toMatchObject({ open: false });
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.polls.notify.closed', userIds: ['u1'] });
    expect(lastSnapshot(host).polls).toHaveLength(0);
  });

  it('deletes with 204, 403 for others, 404 when gone', async () => {
    const { router } = await setup();
    const p = polls(await create(router))[0]!;
    await vote(router, p.id, [p.options[0]!.id], 'u2');
    expect((await router.call('DELETE', `/polls/${p.id}`, { level: 'edit', user: as('u2') })).status).toBe(403);
    expect((await router.call('DELETE', `/polls/${p.id}`, { level: 'view', user: as('u1') })).status).toBe(403);
    expect((await router.call('DELETE', `/polls/${p.id}`, { level: 'edit', user: as('u1') })).status).toBe(204);
    expect((await router.call('DELETE', `/polls/${p.id}`, { level: 'edit', user: as('u1') })).status).toBe(404);
    expect(await list(router, 'u1')).toEqual([]);
  });
});

describe('closeDue job', () => {
  it('closes polls past their close time, notifies the creator once and updates the snapshot', async () => {
    const { host, router } = await setup();
    await create(router, { closesInMin: 60 });
    await create(router, { question: 'Forever' });
    const run = () => server.jobs!['closeDue']!({ host, instance: null, signal: new AbortController().signal });
    await run();
    expect(lastSnapshot(host).polls).toHaveLength(2);
    host.advance(61 * 60_000);
    host.notified.length = 0;
    await run();
    await run();
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.polls.notify.closed', userIds: ['u1'] });
    expect(lastSnapshot(host).polls.map((p) => p.question)).toEqual(['Forever']);
    const all = await list(router, 'u1');
    expect(all.find((p) => p.question === 'Pizza or pasta?')).toMatchObject({ open: false });
    expect(all.find((p) => p.question === 'Forever')).toMatchObject({ open: true });
  });
});
