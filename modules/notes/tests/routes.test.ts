import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { NoteList, Snapshot } from '../manifest.js';

const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dani' },
  { id: 'u2', name: 'Eli', handle: 'eli' },
];
const T0 = new Date('2026-11-20T09:00:00.000Z');
const LIST = (instance: string, boardId: 'shared' | 'private' = 'shared', max = 3) => ({
  id: instance,
  ownerId: 'u1',
  pageId: 'p1',
  settings: { boardId, max },
});

async function setup(instances = [LIST('i1')]) {
  const host = await createMockHostWithSetup(server, {
    now: T0,
    prepare: (h: MockHost) => {
      h.setUsers(USERS);
      h.setInstances(instances);
    },
  });
  // Any signed-in user may reach the page of the instance (a shared page), so the board rules decide.
  const router = createMockRouter(server, host, { canView: () => true });
  return { host, router };
}

const as = (id: string) => ({ id, name: id, role: 'member' as const });

async function post(router: ReturnType<typeof createMockRouter>, text: string, user = 'u1', instance = 'i1') {
  return router.call('POST', '/notes', { level: 'edit', body: { text }, user: as(user), instance });
}

const lastSnapshot = (host: MockHost, instance = 'i1'): Snapshot => {
  const hit = host.pushed.filter((p) => p.instanceId === instance).at(-1);
  if (!hit) throw new Error('nothing pushed');
  return hit.data as Snapshot;
};

describe('notes routes', () => {
  it('creates a note on the board, answers the list at the stamp and pushes one snapshot', async () => {
    const { host, router } = await setup();
    const res = await post(router, 'Milk and eggs');
    expect(res.status).toBe(200);
    const list = res.body as NoteList;
    expect(list.notes).toHaveLength(1);
    expect(list.notes[0]).toMatchObject({ text: 'Milk and eggs', authorName: 'Dana', version: 1, pinned: false });
    expect(list.rev).toBeGreaterThan(0);
    expect(lastSnapshot(host).notes.map((n) => n.text)).toEqual(['Milk and eggs']);
  });

  it('validates the body (422), refuses control characters, and keeps viewers out of edit routes (403)', async () => {
    const { router } = await setup();
    expect((await post(router, '   ')).status).toBe(422);
    expect((await post(router, 'bad\u0007bell')).status).toBe(422);
    const viewer = await router.call('POST', '/notes', { level: 'view', body: { text: 'x' }, user: as('u1'), instance: 'i1' });
    expect(viewer.status).toBe(403);
  });

  it('a stale version answers 409 with the current note; the current version applies', async () => {
    const { router } = await setup();
    const created = (await post(router, 'Draft')).body as NoteList;
    const id = created.notes[0]!.id;
    const first = await router.call('PATCH', `/notes/${id}`, { level: 'edit', body: { version: 1, text: 'Final' }, user: as('u1'), instance: 'i1' });
    expect(first.status).toBe(200);
    const stale = await router.call('PATCH', `/notes/${id}`, { level: 'edit', body: { version: 1, text: 'Other' }, user: as('u2'), instance: 'i1' });
    expect(stale.status).toBe(409);
    const details = (stale.body as { error: { details: { note: { text: string; version: number } } } }).error.details;
    expect(details.note).toMatchObject({ text: 'Final', version: 2 });
    const ok = await router.call('PATCH', `/notes/${id}`, { level: 'edit', body: { version: 2, pinned: true }, user: as('u2'), instance: 'i1' });
    expect((ok.body as NoteList).notes[0]).toMatchObject({ pinned: true, version: 3, text: 'Final' });
  });

  it('a delete needs the current version; a stale delete answers 409 and keeps the note', async () => {
    const { router } = await setup();
    const id = ((await post(router, 'Bin it')).body as NoteList).notes[0]!.id;
    const stale = await router.call('DELETE', `/notes/${id}`, { level: 'edit', query: { version: 9 }, user: as('u1'), instance: 'i1' });
    expect(stale.status).toBe(409);
    const gone = await router.call('DELETE', `/notes/${id}`, { level: 'edit', query: { version: 1 }, user: as('u1'), instance: 'i1' });
    expect((gone.body as NoteList).notes).toEqual([]);
  });

  it('@mention in a new shared note notifies that user once, never the author', async () => {
    const { host, router } = await setup();
    await post(router, 'Hey @eli, ask @Eli again and @dani too, mail a@b.de');
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ userIds: ['u2'], titleKey: 'm.notes.notify.mention' });
    expect(host.notified[0]?.title).not.toContain('Hey');
    await router.call('PATCH', '/notes/none', { level: 'edit', body: { version: 1, text: '@eli' }, user: as('u1'), instance: 'i1' });
    expect(host.notified).toHaveLength(1); // an edit does not notify
  });

  it('a private board is invisible to everybody but its owner, and its snapshot carries no notes', async () => {
    const { host, router } = await setup([LIST('i1', 'private')]);
    const own = await post(router, 'Secret plan', 'u1');
    expect(own.status).toBe(200);
    expect(lastSnapshot(host)).toMatchObject({ hidden: true, total: 0, notes: [] });
    expect(JSON.stringify(host.pushed)).not.toContain('Secret plan');
    expect((await router.call('GET', '/notes', { level: 'view', user: as('u2'), instance: 'i1' })).status).toBe(404);
    expect((await post(router, 'Intrusion', 'u2')).status).toBe(404);
    expect(host.notified).toHaveLength(0); // no mentions from a private board
  });

  it('the snapshot lists pinned notes first, then the newest, at most `max`', async () => {
    const { host, router } = await setup([LIST('i1', 'shared', 2)]);
    const ids: string[] = [];
    for (const text of ['one', 'two', 'three']) {
      host.advance(1000);
      ids.push(((await post(router, text)).body as NoteList).notes[0]!.id);
    }
    // `three` is the newest; `one` is pinned.
    const oneId = ((await router.call('GET', '/notes', { level: 'view', user: as('u1'), instance: 'i1' })).body as NoteList).notes.find((n) => n.text === 'one')!.id;
    await router.call('PATCH', `/notes/${oneId}`, { level: 'edit', body: { version: 1, pinned: true }, user: as('u1'), instance: 'i1' });
    expect(lastSnapshot(host).notes.map((n) => n.text)).toEqual(['one', 'three']);
    expect(lastSnapshot(host).total).toBe(3);
  });

  it('a note from another board is not reachable through this instance', async () => {
    const { host, router } = await setup([LIST('i1'), LIST('i2', 'private')]);
    host.setInstances([LIST('i1'), LIST('i2', 'private')]);
    const shared = ((await post(router, 'Shared note', 'u1', 'i1')).body as NoteList).notes[0]!.id;
    const res = await router.call('DELETE', `/notes/${shared}`, { level: 'edit', query: { version: 1 }, user: as('u1'), instance: 'i2' });
    expect(res.status).toBe(404);
  });
});
