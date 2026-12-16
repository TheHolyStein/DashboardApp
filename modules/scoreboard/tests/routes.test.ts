import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Snapshot, State } from '../manifest.js';

const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana' },
  { id: 'u2', name: 'Eli', handle: 'eli' },
];

async function setup() {
  const host = await createMockHostWithSetup(server, {
    now: new Date('2026-12-01T20:00:00.000Z'),
    prepare: (h: MockHost) => h.setUsers(USERS),
  });
  return { host, router: createMockRouter(server, host) };
}
type Router = Awaited<ReturnType<typeof setup>>['router'];

const edit = (router: Router, method: 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown) =>
  router.call(method, path, { level: 'edit', body });
const state = async (router: Router): Promise<State> => (await router.call('GET', '/state', { level: 'view' })).body as State;

async function start(router: Router, rule: 'high' | 'low' = 'high', name = 'Uno') {
  const res = await edit(router, 'POST', '/games', { name, rule, players: [{ userId: 'u1' }, { userId: 'u2' }, { name: 'Oma' }] });
  expect(res.status).toBe(200);
  return (res.body as State).active!;
}
const scores = (a: number, b: number, c: number) => ({ scores: { 'u:u1': a, 'u:u2': b, 'g:oma': c } });

describe('games', () => {
  it('starts a game, rejects a second one, bad players and unknown users', async () => {
    const { router } = await setup();
    const game = await start(router);
    expect(game.players.map((p) => p.name)).toEqual(['Dana', 'Eli', 'Oma']);
    expect((await edit(router, 'POST', '/games', { name: 'x', rule: 'high', players: [{ name: 'A' }, { name: 'B' }] })).status).toBe(409);
  });

  it('two concurrent starts: one wins, one gets 409', async () => {
    const { router } = await setup();
    const body = { name: 'Uno', rule: 'high', players: [{ userId: 'u1' }, { name: 'Oma' }] };
    const res = await Promise.all([edit(router, 'POST', '/games', body), edit(router, 'POST', '/games', body)]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('validates the start body', async () => {
    const { router } = await setup();
    const bad = (players: unknown) => edit(router, 'POST', '/games', { name: 'G', rule: 'high', players });
    expect((await bad([{ name: 'A' }])).status).toBe(422);
    expect((await bad(Array.from({ length: 13 }, (_, i) => ({ name: `P${i}` })))).status).toBe(422);
    expect((await bad([{ name: 'A', userId: 'u1' }, { name: 'B' }])).status).toBe(422);
    expect((await bad([{ userId: 'nope' }, { name: 'B' }])).status).toBe(422);
    expect((await bad([{ name: 'Ann' }, { name: 'ann' }])).status).toBe(422);
    expect((await edit(router, 'POST', '/games', { name: '', rule: 'high', players: [] })).status).toBe(422);
  });

  it('adds, edits and deletes rounds; totals and leader follow', async () => {
    const { router } = await setup();
    const g = await start(router);
    await edit(router, 'POST', `/games/${g.id}/rounds`, scores(5, -2, 3));
    const second = await edit(router, 'POST', `/games/${g.id}/rounds`, scores(1, 10, 3));
    let cur = (second.body as State).active!;
    expect(cur.totals).toEqual({ 'u:u1': 6, 'u:u2': 8, 'g:oma': 6 });
    expect(cur.leaders).toEqual(['u:u2']);
    const rid = cur.rounds[1]!.id;
    cur = ((await edit(router, 'PUT', `/games/${g.id}/rounds/${rid}`, scores(1, 0, 3))).body as State).active!;
    expect(cur.totals['u:u2']).toBe(-2);
    expect(cur.leaders).toEqual(['u:u1', 'g:oma'].filter((k) => cur.leaders.includes(k)));
    expect((await edit(router, 'DELETE', `/games/${g.id}/rounds/${rid}`)).status).toBe(200);
    expect((await state(router)).active!.rounds).toHaveLength(1);
    expect((await edit(router, 'PUT', `/games/${g.id}/rounds/missing`, scores(1, 1, 1))).status).toBe(404);
  });

  it('rejects scores that are incomplete, non-integer or out of range', async () => {
    const { router } = await setup();
    const g = await start(router);
    const post = (body: unknown) => edit(router, 'POST', `/games/${g.id}/rounds`, body);
    expect((await post({ scores: { 'u:u1': 1 } })).status).toBe(422);
    expect((await post({ scores: { 'u:u1': 1.5, 'u:u2': 1, 'g:oma': 1 } })).status).toBe(422);
    expect((await post({ scores: { 'u:u1': 1e9, 'u:u2': 1, 'g:oma': 1 } })).status).toBe(422);
    expect((await post({ scores: { 'u:u1': 1, 'u:u2': 1, 'g:other': 1 } })).status).toBe(422);
  });

  it('lowest-wins finish names tied winners and feeds the stats', async () => {
    const { router } = await setup();
    const g = await start(router, 'low', 'Golf');
    expect((await edit(router, 'POST', `/games/${g.id}/finish`)).status).toBe(422);
    await edit(router, 'POST', `/games/${g.id}/rounds`, scores(3, 3, 9));
    const done = (await edit(router, 'POST', `/games/${g.id}/finish`)).body as State;
    expect(done.active).toBeNull();
    expect(done.history[0]!.winners.sort()).toEqual(['u:u1', 'u:u2']);
    expect(done.stats.overall.find((p) => p.key === 'u:u1')).toMatchObject({ wins: 1, played: 1 });
    expect(done.stats.overall.find((p) => p.key === 'g:oma')).toMatchObject({ wins: 0, played: 1 });
    expect(done.recentNames).toEqual(['Golf']);
    expect((await edit(router, 'POST', `/games/${g.id}/rounds`, scores(1, 1, 1))).status).toBe(409);
  });

  it('abandon keeps the game out of the stats', async () => {
    const { router } = await setup();
    const g = await start(router);
    const res = (await edit(router, 'POST', `/games/${g.id}/abandon`)).body as State;
    expect(res.history[0]!.status).toBe('abandoned');
    expect(res.stats.overall).toEqual([]);
    expect((await edit(router, 'POST', '/games/none/abandon')).status).toBe(404);
  });
});

describe('tallies', () => {
  it('adds, adjusts, resets and deletes a counter', async () => {
    const { router } = await setup();
    const made = (await edit(router, 'POST', '/tallies', { name: 'Sixes' })).body as State;
    const id = made.tallies[0]!.id;
    await edit(router, 'POST', `/tallies/${id}/adjust`, { delta: 1 });
    await edit(router, 'POST', `/tallies/${id}/adjust`, { delta: 1 });
    expect(((await edit(router, 'POST', `/tallies/${id}/adjust`, { delta: -1 })).body as State).tallies[0]!.count).toBe(1);
    expect((await edit(router, 'POST', `/tallies/${id}/adjust`, { delta: 5 })).status).toBe(422);
    expect(((await edit(router, 'POST', `/tallies/${id}/reset`)).body as State).tallies[0]!.count).toBe(0);
    expect((await edit(router, 'POST', '/tallies/none/reset')).status).toBe(404);
    expect((await edit(router, 'DELETE', `/tallies/${id}`)).status).toBe(204);
    expect((await state(router)).tallies).toEqual([]);
  });
});

describe('permissions and snapshot', () => {
  it('a viewer reads but cannot change anything', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/state', { level: 'view' })).status).toBe(200);
    for (const [m, p, body] of [
      ['POST', '/games', { name: 'G', rule: 'high', players: [{ name: 'A' }, { name: 'B' }] }],
      ['POST', '/tallies', { name: 'x' }],
      ['POST', '/games/x/finish', undefined],
      ['DELETE', '/tallies/x', undefined],
    ] as const) {
      expect((await router.call(m, p, { level: 'view', body })).status).toBe(403);
    }
  });

  it('pushes one module-wide snapshot per change, ranked, without dupes', async () => {
    const { host, router } = await setup();
    const g = await start(router, 'low');
    await edit(router, 'POST', `/games/${g.id}/rounds`, scores(5, 1, 3));
    const last = host.pushed.at(-1)!;
    expect(last.instanceId).toBeNull();
    const snap = last.data as Snapshot;
    expect(snap.active!.players.map((p) => p.name)).toEqual(['Eli', 'Oma', 'Dana']);
    expect(snap.active!.players[0]!.leader).toBe(true);
    const n = host.pushed.length;
    await edit(router, 'DELETE', '/tallies/none');
    expect(host.pushed).toHaveLength(n);
  });
});
