import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import type { QueryResult } from '@dash/contract';
import server from '../server/index.js';
import type { KanbanSnapshot, MineDto } from '../server/model.js';

const NOW = new Date('2026-12-12T09:00:00Z');
const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dana', role: 'admin' as const, timeZone: 'UTC' },
  { id: 'u2', name: 'Eli', handle: 'eli', role: 'member' as const, timeZone: 'Asia/Kolkata' },
];
const as = (id: string, level: 'view' | 'edit' = 'edit') => ({ level, user: { id, name: id } });

async function setup() {
  const host = await createMockHostWithSetup(server, { now: NOW, prepare: (h) => h.setUsers(USERS) });
  const router = createMockRouter(server, host);
  const call = async <T = unknown>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, user = 'u1', level: 'view' | 'edit' = 'edit') => {
    const res = await router.call(method, path, { ...as(user, level), ...(body === undefined ? {} : { body }) });
    return { status: res.status, body: res.body as T };
  };
  const board = async () => {
    const res = await call<{ id: string; snapshot: KanbanSnapshot }>('POST', '/boards', { name: 'Home' });
    const b = res.body.snapshot.boards[0]!;
    return { host, call, id: res.body.id, cols: b.columns.map((c) => c.id) as [string, string, string] };
  };
  return { host, router, call, board };
}

const view = async (call: Awaited<ReturnType<typeof setup>>['call']) => (await call<KanbanSnapshot>('GET', '/view', undefined, 'u1', 'view')).body;

describe('boards and columns', () => {
  it('pushes the household snapshot when a tile is placed, not during setup', async () => {
    const { host } = await setup();
    expect(host.pushed).toEqual([]);
    await server.onInstanceChange!('added', { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} }, host);
    expect(host.pushed).toEqual([{ instanceId: null, data: { boards: [] } }]);
  });

  it('creates a board with the default columns and pushes a household snapshot', async () => {
    const { host, call } = await setup();
    const res = await call<{ id: string; snapshot: KanbanSnapshot }>('POST', '/boards', { name: 'Home' });
    expect(res.status).toBe(200);
    expect(res.body.snapshot.boards[0]?.columns.map((c) => c.name)).toEqual(['To do', 'Doing', 'Done']);
    const last = host.pushed[host.pushed.length - 1];
    expect(last?.instanceId).toBeNull();
    expect((last?.data as KanbanSnapshot).boards).toHaveLength(1);
    expect(host.published).toContainEqual({ name: 'query.changed', payload: { name: 'dated.items', source: 'kanban' } });
  });

  it('takes the column names from the body', async () => {
    const { call } = await setup();
    const res = await call<{ snapshot: KanbanSnapshot }>('POST', '/boards', { name: 'Haus', columns: ['Offen', 'Fertig'] });
    expect(res.body.snapshot.boards[0]?.columns.map((c) => c.name)).toEqual(['Offen', 'Fertig']);
  });

  it('renames, adds with a WIP limit, reorders and removes columns', async () => {
    const { call, board } = await setup();
    const b = await board();
    await call('PATCH', `/columns/${b.cols[0]}`, { name: 'Backlog', wip: 3 });
    const added = (await call<{ id: string }>('POST', `/boards/${b.id}/columns`, { name: 'Review', wip: 2 })).body.id;
    await call('POST', `/columns/${added}/move`, { dir: 'left' });
    let cols = (await view(call)).boards[0]!.columns;
    expect(cols.map((c) => c.name)).toEqual(['Backlog', 'Doing', 'Review', 'Done']);
    expect(cols.map((c) => c.wip)).toEqual([3, null, 2, null]);
    await call('PATCH', `/columns/${b.cols[0]}`, { wip: null });
    expect((await call('DELETE', `/columns/${added}`)).status).toBe(204);
    cols = (await view(call)).boards[0]!.columns;
    expect(cols.map((c) => c.name)).toEqual(['Backlog', 'Doing', 'Done']);
    expect(cols[0]?.wip).toBeNull();
  });

  it('moves the cards of a removed column to the previous one and keeps the last column', async () => {
    const { call, board } = await setup();
    const b = await board();
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' });
    await call('POST', `/columns/${b.cols[1]}/cards`, { title: 'B' });
    await call('DELETE', `/columns/${b.cols[1]}`);
    expect((await view(call)).boards[0]!.columns[0]?.cards.map((c) => c.title)).toEqual(['A', 'B']);
    await call('DELETE', `/columns/${b.cols[2]}`);
    expect((await call('DELETE', `/columns/${b.cols[0]}`)).status).toBe(422);
  });

  it('deleting a board removes its cards; unknown column is 404', async () => {
    const { call, board } = await setup();
    const b = await board();
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' });
    expect((await call('DELETE', `/boards/${b.id}`)).status).toBe(204);
    expect((await view(call)).boards).toEqual([]);
    expect((await call('PATCH', '/columns/nope', { name: 'x' })).status).toBe(404);
  });

  it('caps boards at 10', async () => {
    const { call } = await setup();
    for (let i = 0; i < 10; i++) expect((await call('POST', '/boards', { name: `B${i}` })).status).toBe(200);
    expect((await call('POST', '/boards', { name: 'one more' })).status).toBe(422);
  });
});

describe('cards', () => {
  it('creates, edits and answers the whole board', async () => {
    const { call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'Pay rent', due: '2026-12-15', color: 'red', assigneeId: 'u2', notes: 'online' })).body.id;
    await call('PATCH', `/cards/${id}`, { title: 'Pay the rent', color: null });
    const card = (await view(call)).boards[0]!.columns[0]!.cards[0];
    expect(card).toEqual({ id, title: 'Pay the rent', notes: 'online', assigneeId: 'u2', due: '2026-12-15', color: null });
  });

  it('rejects bad bodies with 422 and unknown assignees', async () => {
    const { call, board } = await setup();
    const b = await board();
    const url = `/columns/${b.cols[0]}/cards`;
    expect((await call('POST', url, { title: '' })).status).toBe(422);
    expect((await call('POST', url, { title: 'x', due: '2026-02-30' })).status).toBe(422);
    expect((await call('POST', url, { title: 'x', color: 'pink' })).status).toBe(422);
    expect((await call('POST', url, { title: 'x', assigneeId: 'ghost' })).status).toBe(422);
    expect((await call('PATCH', '/columns/' + b.cols[0], { wip: 0 })).status).toBe(422);
    expect((await call('POST', '/cards/zz/move', { dir: 'sideways' })).status).toBe(422);
  });

  it('viewers cannot change anything', async () => {
    const { call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' })).body.id;
    for (const [m, p, body] of [
      ['POST', '/boards', { name: 'x' }],
      ['PATCH', `/boards/${b.id}`, { name: 'x' }],
      ['DELETE', `/boards/${b.id}`, undefined],
      ['POST', `/boards/${b.id}/columns`, { name: 'x' }],
      ['PATCH', `/columns/${b.cols[0]}`, { name: 'x' }],
      ['POST', `/columns/${b.cols[0]}/move`, { dir: 'right' }],
      ['DELETE', `/columns/${b.cols[0]}`, undefined],
      ['POST', `/columns/${b.cols[0]}/cards`, { title: 'x' }],
      ['PATCH', `/cards/${id}`, { title: 'x' }],
      ['POST', `/cards/${id}/move`, { dir: 'right' }],
      ['POST', `/cards/${id}/archive`, undefined],
      ['DELETE', `/cards/${id}`, undefined],
    ] as const) {
      expect((await call(m, p, body, 'u1', 'view')).status, `${m} ${p}`).toBe(403);
    }
  });

  it('moves left/right/up/down and persists the order', async () => {
    const { call, board } = await setup();
    const b = await board();
    const add = async (t: string) => (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: t })).body.id;
    const [a, c] = [await add('A'), await add('C')];
    await call('POST', `/cards/${c}/move`, { dir: 'up' });
    expect((await view(call)).boards[0]!.columns[0]!.cards.map((x) => x.title)).toEqual(['C', 'A']);
    await call('POST', `/cards/${a}/move`, { dir: 'right' });
    const cols = (await view(call)).boards[0]!.columns;
    expect(cols.map((x) => x.cards.map((y) => y.title))).toEqual([['C'], ['A'], []]);
    // impossible move: nothing changes, no extra push
    const pushes = b.host.pushed.length;
    expect((await call('POST', `/cards/${c}/move`, { dir: 'left' })).status).toBe(200);
    expect(b.host.pushed).toHaveLength(pushes);
  });

  it('archives only from the last column', async () => {
    const { call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' })).body.id;
    expect((await call('POST', `/cards/${id}/archive`)).status).toBe(422);
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    expect((await call('POST', `/cards/${id}/archive`)).status).toBe(200);
    expect((await view(call)).boards[0]!.columns[2]!.cards).toEqual([]);
    expect((await call('POST', `/cards/${id}/archive`)).status).toBe(404);
  });

  it('delete answers 204, also for an unknown card', async () => {
    const { call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' })).body.id;
    expect((await call('DELETE', `/cards/${id}`)).status).toBe(204);
    expect((await call('DELETE', `/cards/${id}`)).status).toBe(204);
  });

  it('/mine lists the cards assigned to the caller', async () => {
    const { call, board } = await setup();
    const b = await board();
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'Mine', assigneeId: 'u2' });
    await call('POST', `/columns/${b.cols[1]}/cards`, { title: 'Theirs', assigneeId: 'u1' });
    const mine = (await call<MineDto>('GET', '/mine', undefined, 'u2', 'view')).body;
    expect(mine).toEqual({ count: 1, cards: [expect.objectContaining({ title: 'Mine', boardName: 'Home', columnName: 'To do' })] });
  });
});

describe('archive', () => {
  it('lists archived cards, restores to the first column, and deletes', async () => {
    const { call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'A' })).body.id;
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/archive`);
    const list = (await call<Array<{ id: string; title: string; boardId: string }>>('GET', '/archived', undefined, 'u1', 'view')).body;
    expect(list).toEqual([expect.objectContaining({ id, title: 'A', boardId: b.id })]);
    expect((await call('POST', `/cards/${id}/restore`, undefined, 'u1', 'view')).status).toBe(403);
    expect((await call('POST', `/cards/${id}/restore`)).status).toBe(200);
    expect((await view(call)).boards[0]!.columns[0]!.cards.map((c) => c.title)).toEqual(['A']);
    expect((await call('POST', `/cards/${id}/restore`)).status).toBe(404);
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/archive`);
    expect((await call('DELETE', `/cards/${id}`)).status).toBe(204);
    expect((await call<unknown[]>('GET', '/archived', undefined, 'u1', 'view')).body).toEqual([]);
  });

  it('keeps only the newest 200 archived cards per board', async () => {
    const { host, call, board } = await setup();
    const b = await board();
    for (let i = 0; i < 202; i++) {
      host.advance(1000);
      const id = (await call<{ id: string }>('POST', `/columns/${b.cols[2]}/cards`, { title: `C${i}` })).body.id;
      await call('POST', `/cards/${id}/archive`);
    }
    const list = (await call<Array<{ title: string }>>('GET', '/archived', undefined, 'u1', 'view')).body;
    expect(list).toHaveLength(200);
    expect(list[0]?.title).toBe('C201');
    expect(list.some((x) => x.title === 'C0')).toBe(false);
  });
});

describe('dated.items', () => {
  const range = { from: '2026-12-10T00:00:00.000Z', to: '2026-12-20T00:00:00.000Z' };
  it('lists due cards for everyone in the household, at local midnight of the asker', async () => {
    const { host, call, board } = await setup();
    const b = await board();
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'Rent', due: '2026-12-15', assigneeId: 'u2' });
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'Later', due: '2027-01-15' });
    await call('POST', `/columns/${b.cols[0]}/cards`, { title: 'No date' });
    const ask = async (userId: string): Promise<Array<QueryResult<'dated.items'>>> =>
      (await server.answer?.['dated.items']?.({ userId, now: host.now() }, range, host)) ?? [];
    const u1 = await ask('u1');
    expect(u1).toHaveLength(1);
    expect(u1[0]).toMatchObject({ kind: 'kanban', title: 'Rent', allDay: true, done: false, start: '2026-12-15T00:00:00.000Z', creatorLabel: 'Eli', href: '?p=kanban', toggleUrl: null });
    expect((await ask('u2'))[0]?.start).toBe('2026-12-14T18:30:00.000Z');
  });

  it('marks cards in the last column done and drops archived ones', async () => {
    const { host, call, board } = await setup();
    const b = await board();
    const id = (await call<{ id: string }>('POST', `/columns/${b.cols[0]}/cards`, { title: 'Rent', due: '2026-12-15' })).body.id;
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    await call('POST', `/cards/${id}/move`, { dir: 'right' });
    const ask = async () => (await server.answer?.['dated.items']?.({ userId: 'u1', now: host.now() }, range, host)) ?? [];
    expect((await ask())[0]?.done).toBe(true);
    await call('POST', `/cards/${id}/archive`);
    expect(await ask()).toEqual([]);
  });
});
