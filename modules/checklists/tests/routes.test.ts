import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Snapshot } from '../server/types.js';

async function setup() {
  const host = await createMockHostWithSetup(server, { now: new Date('2026-12-12T08:00:00Z') });
  host.setUsers([
    { id: 'u1', name: 'Alex', handle: 'alex', role: 'admin', timeZone: 'UTC' },
    { id: 'u2', name: 'Sam', handle: 'sam', role: 'member', timeZone: 'UTC' },
  ]);
  const router = createMockRouter(server, host);
  const call = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, body?: unknown, user = 'u1') =>
    router.call(method, path, { level: 'edit', ...(body === undefined ? {} : { body }), user: { id: user, name: user === 'u1' ? 'Alex' : 'Sam', role: 'member' } });
  return { host, router, call };
}
const snapOf = (r: { body: unknown }) => r.body as Snapshot;
const items = [
  { label: 'Clothes', section: true },
  { label: 'Socks', section: false },
  { label: 'Charger', section: false },
];

describe('templates', () => {
  it('creates, edits, reorders and deletes', async () => {
    const { call } = await setup();
    await call('POST', '/templates', { name: 'A', items });
    const s = snapOf(await call('POST', '/templates', { name: 'B' }));
    expect(s.templates.map((t) => t.name)).toEqual(['A', 'B']);
    expect(s.templates[0]!.items).toHaveLength(3);
    expect(s.templates[0]!.items[0]!.id).toBeTruthy();
    const b = s.templates[1]!.id;
    const moved = snapOf(await call('POST', `/templates/${b}/move`, { dir: 'up' }));
    expect(moved.templates.map((t) => t.name)).toEqual(['B', 'A']);
    const put = snapOf(await call('PUT', `/templates/${b}`, { name: 'B2', items: [{ label: 'x' }] }));
    expect(put.templates[0]!.name).toBe('B2');
    expect((await call('DELETE', `/templates/${b}`)).status).toBe(204);
    expect((await call('GET', '/state')).body).toMatchObject({ templates: [{ name: 'A' }] });
    expect((await call('PUT', '/templates/nope', { name: 'x' })).status).toBe(404);
  });

  it('403 at view, 422 on bad body', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/templates', { level: 'view', body: { name: 'x' } })).status).toBe(403);
    expect((await router.call('POST', '/templates', { level: 'edit', body: { name: '' } })).status).toBe(422);
    expect((await router.call('GET', '/state', { level: 'view' })).status).toBe(200);
  });
});

describe('runs', () => {
  it('snapshots items at start, ticks with who and when, finishes with duration', async () => {
    const { host, call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'Trip', items })).templates[0]!;
    const started = snapOf(await call('POST', `/templates/${t.id}/start`));
    const run = started.runs[0]!;
    expect(run.startedBy).toBe('Alex');
    // later template edits do not change the running run
    await call('PUT', `/templates/${t.id}`, { name: 'Trip', items: [{ label: 'Only' }] });
    const mid = snapOf(await call('GET', '/state'));
    expect(mid.runs[0]!.items).toHaveLength(3);

    host.advance(60_000);
    const sock = run.items[1]!;
    const ticked = snapOf(await call('POST', `/runs/${run.id}/tick`, { itemId: sock.id, done: true }, 'u2'));
    expect(ticked.runs[0]!.items[1]).toMatchObject({ doneBy: 'Sam', doneAt: '2026-12-12T08:01:00.000Z' });
    expect((await call('POST', `/runs/${run.id}/tick`, { itemId: run.items[0]!.id, done: true })).status).toBe(404); // section
    const unticked = snapOf(await call('POST', `/runs/${run.id}/tick`, { itemId: sock.id, done: false }));
    expect(unticked.runs[0]!.items[1]).toMatchObject({ doneBy: null, doneAt: null });

    host.advance(120_000);
    const done = snapOf(await call('POST', `/runs/${run.id}/finish`));
    expect(done.runs).toEqual([]);
    expect(done.history[0]).toMatchObject({ name: 'Trip', durationSec: 180, done: 0, total: 2 });
    expect((await call('POST', `/runs/${run.id}/finish`)).status).toBe(404);
  });

  it('allows concurrent runs and abandon drops without history', async () => {
    const { call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'T', items })).templates[0]!;
    await call('POST', `/templates/${t.id}/start`);
    const s = snapOf(await call('POST', `/templates/${t.id}/start`));
    expect(s.runs).toHaveLength(2);
    expect((await call('DELETE', `/runs/${s.runs[0]!.id}`)).status).toBe(204);
    const after = snapOf(await call('GET', '/state'));
    expect(after.runs).toHaveLength(1);
    expect(after.history).toEqual([]);
  });

  it('keeps only the last 20 finished runs', async () => {
    const { host, call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'T', items })).templates[0]!;
    for (let i = 0; i < 23; i++) {
      host.advance(1000);
      const s = snapOf(await call('POST', `/templates/${t.id}/start`));
      host.advance(1000);
      await call('POST', `/runs/${s.runs[0]!.id}/finish`);
    }
    const s = snapOf(await call('GET', '/state'));
    expect(s.history).toHaveLength(20);
    expect(s.history[0]!.finishedAt > s.history[19]!.finishedAt).toBe(true);
  });

  it('pushes shared snapshots only', async () => {
    const { host, call } = await setup();
    await call('POST', '/templates', { name: 'T' });
    expect(host.pushed.every((p) => p.instanceId === null)).toBe(true);
  });

  it('two concurrent ticks both survive', async () => {
    const { call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'T', items })).templates[0]!;
    const run = snapOf(await call('POST', `/templates/${t.id}/start`)).runs[0]!;
    await Promise.all([
      call('POST', `/runs/${run.id}/tick`, { itemId: run.items[1]!.id, done: true }, 'u1'),
      call('POST', `/runs/${run.id}/tick`, { itemId: run.items[2]!.id, done: true }, 'u2'),
    ]);
    const after = snapOf(await call('GET', '/state')).runs[0]!;
    expect(after.items.filter((i) => i.doneAt)).toHaveLength(2);
  });

  it('reset unticks everything', async () => {
    const { call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'T', items })).templates[0]!;
    const run = snapOf(await call('POST', `/templates/${t.id}/start`)).runs[0]!;
    await call('POST', `/runs/${run.id}/tick`, { itemId: run.items[1]!.id, done: true });
    const s = snapOf(await call('POST', `/runs/${run.id}/reset`));
    expect(s.runs[0]!.items.every((i) => i.doneAt === null)).toBe(true);
    expect((await call('POST', '/runs/nope/reset')).status).toBe(404);
  });

  it('caps active runs and templates with 422', async () => {
    const { call } = await setup();
    const t = snapOf(await call('POST', '/templates', { name: 'T', items })).templates[0]!;
    for (let i = 0; i < 20; i++) await call('POST', `/templates/${t.id}/start`);
    expect((await call('POST', `/templates/${t.id}/start`)).status).toBe(422);
    for (let i = 1; i < 100; i++) await call('POST', '/templates', { name: `T${i}` });
    expect((await call('POST', '/templates', { name: 'one more' })).status).toBe(422);
  });
});
