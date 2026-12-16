import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import server from '../server/index.js';
import type { Overview, State } from '../manifest.js';

const NOW = new Date('2026-01-07T12:00:00.000Z'); // a Wednesday
const HOUR = 3_600_000;

async function setup(zone = 'UTC') {
  const host = await createMockHostWithSetup(server, {
    now: NOW,
    prepare: (h) => {
      h.setInstances([
        { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} },
        { id: 'i2', ownerId: 'u2', pageId: 'p2', settings: {} },
      ]);
      h.setUsers([
        { id: 'u1', name: 'One', handle: 'one', timeZone: zone },
        { id: 'u2', name: 'Two', handle: 'two' },
      ]);
    },
  });
  const router = createMockRouter(server, host);
  const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, level: 'view' | 'edit', body?: unknown, user = 'u1') =>
    router.call(method, path, { level, body, user: { id: user } });
  const project = async (name = 'Alpha', user = 'u1'): Promise<string> =>
    ((await call('POST', '/projects', 'edit', { name, color: 'ok' }, user)).body as { id: string }).id;
  const entry = (projectId: string, start: string, end: string, note = '') => call('POST', '/entries', 'edit', { projectId, start, end, note });
  const overview = async (user = 'u1') => (await call('GET', '/overview', 'view', undefined, user)).body as Overview;
  return { host, router, call, project, entry, overview };
}

describe('projects', () => {
  it('creates, validates, patches, archives and deletes (204)', async () => {
    const { call, project, overview } = await setup();
    const id = await project();
    expect((await call('POST', '/projects', 'edit', { name: '', color: 'ok' })).status).toBe(422);
    expect((await call('POST', '/projects', 'edit', { name: 'x', color: 'pink' })).status).toBe(422);
    expect((await call('POST', '/projects', 'view', { name: 'x', color: 'ok' })).status).toBe(403);
    expect((await call('PATCH', `/projects/${id}`, 'edit', { name: 'Beta', archived: true })).status).toBe(204);
    expect((await overview()).projects).toEqual([{ id, name: 'Beta', color: 'ok', archived: true }]);
    expect((await call('DELETE', `/projects/${id}`, 'edit')).status).toBe(204);
    expect((await overview()).projects).toEqual([]);
  });
});

describe('timer', () => {
  it('starting another project stops the running one; one running per user', async () => {
    const { host, call, project } = await setup();
    const a = await project('A');
    const b = await project('B');
    const first = (await call('POST', '/timer/start', 'edit', { projectId: a })).body as State;
    expect(first.running?.projectId).toBe(a);
    host.advance(HOUR);
    const second = (await call('POST', '/timer/start', 'edit', { projectId: b })).body as State;
    expect(second.running?.projectId).toBe(b);
    expect(second.todayDoneMs).toBe(HOUR);
    expect(second.rev).toBeGreaterThan(first.rev);
    const open = host.store.db.all<{ n: number }>('SELECT COUNT(*) AS n FROM m_timetrack_entries WHERE end_at IS NULL');
    expect(open[0]?.n).toBe(1);
    const stopped = (await call('POST', '/timer/stop', 'edit')).body as State;
    expect(stopped.running).toBeNull();
  });

  it('start on the same project is a no-op; archived or foreign projects are rejected', async () => {
    const { host, call, project } = await setup();
    const a = await project('A');
    const other = await project('Theirs', 'u2');
    await call('POST', '/timer/start', 'edit', { projectId: a });
    host.advance(HOUR);
    const again = (await call('POST', '/timer/start', 'edit', { projectId: a })).body as State;
    expect(again.todayDoneMs).toBe(0);
    expect((await call('POST', '/timer/start', 'edit', { projectId: other })).status).toBe(404);
    await call('PATCH', `/projects/${a}`, 'edit', { archived: true }); // stops the timer too
    expect((await call('POST', '/timer/start', 'edit', { projectId: a })).status).toBe(422);
    expect(((await call('POST', '/timer/stop', 'edit')).body as State).running).toBeNull();
  });

  it('view level cannot start', async () => {
    const { call, project } = await setup();
    const a = await project();
    expect((await call('POST', '/timer/start', 'view', { projectId: a })).status).toBe(403);
    expect((await call('POST', '/timer/stop', 'view')).status).toBe(403);
  });

  it('pushes only to the owner instances, and a snapshot holds nothing private', async () => {
    const { host, call, project, entry } = await setup();
    const a = await project('SecretName');
    await call('POST', '/timer/start', 'edit', { projectId: a });
    await entry(a, '2026-01-07T08:00', '2026-01-07T09:00', 'private note');
    expect(host.pushed.length).toBeGreaterThan(0);
    expect(host.pushed.every((p) => p.instanceId === 'i1')).toBe(true);
    const text = JSON.stringify(host.pushed);
    expect(text).not.toContain('SecretName');
    expect(text).not.toContain('private note');
    expect(text).not.toContain(a);
    expect(host.pushed.every((p) => Object.keys(p.data as object).sort().join() === 'epoch,rev,running')).toBe(true);
    expect((host.pushed.at(-1)?.data as { running: boolean }).running).toBe(true);
  });

  it('GET /state is the caller own private state', async () => {
    const { call, project } = await setup();
    await project('Mine');
    expect(((await call('GET', '/state', 'view')).body as State).projects.map((p) => p.name)).toEqual(['Mine']);
    expect(((await call('GET', '/state', 'view', undefined, 'u2')).body as State).projects).toEqual([]);
  });

  it('a forgotten timer is cut at 24 h on stop and on switch', async () => {
    const { host, call, project, overview } = await setup();
    const a = await project('A');
    const b = await project('B');
    await call('POST', '/timer/start', 'edit', { projectId: a });
    host.advance(30 * HOUR);
    const stopped = (await call('POST', '/timer/stop', 'edit')).body as State;
    expect(stopped.capped).toBe(true);
    expect((await overview()).entries[0]).toMatchObject({ end: new Date(NOW.getTime() + 24 * HOUR).toISOString() });
    await call('POST', '/timer/start', 'edit', { projectId: a });
    host.advance(25 * HOUR);
    const switched = (await call('POST', '/timer/start', 'edit', { projectId: b })).body as State;
    expect(switched.capped).toBe(true);
    host.advance(HOUR);
    expect(((await call('POST', '/timer/stop', 'edit')).body as State).capped).toBeUndefined();
  });
});

describe('entries and totals', () => {
  it('manual entry in the user zone, totals today and week, edit and delete', async () => {
    const { call, project, entry, overview } = await setup('Europe/Berlin'); // UTC+1 in January
    const a = await project();
    const res = await entry(a, '2026-01-07T08:00', '2026-01-07T10:30', 'Work');
    expect(res.status).toBe(200);
    await entry(a, '2026-01-05T09:00', '2026-01-05T10:00'); // Monday of the same ISO week
    await entry(a, '2026-01-04T09:00', '2026-01-04T10:00'); // Sunday: last week
    const o = await overview();
    expect(o.today[a]).toBe(2.5 * HOUR);
    expect(o.week[a]).toBe(3.5 * HOUR);
    expect(o.days).toHaveLength(14);
    expect(o.entries[0]).toMatchObject({ start: '2026-01-07T07:00:00.000Z', startLocal: '2026-01-07T08:00', note: 'Work' });
    const id = o.entries[0]?.id ?? '';
    expect((await call('PATCH', `/entries/${id}`, 'edit', { end: '2026-01-07T09:00' })).status).toBe(204);
    expect((await overview()).today[a]).toBe(HOUR);
    expect((await call('DELETE', `/entries/${id}`, 'edit')).status).toBe(204);
    expect((await overview()).today[a]).toBeUndefined();
  });

  it('splits an entry spanning midnight by local day', async () => {
    const { project, entry, overview } = await setup('Europe/Berlin');
    const a = await project();
    await entry(a, '2026-01-06T22:00', '2026-01-07T02:00');
    const o = await overview();
    expect(o.today[a]).toBe(2 * HOUR);
    expect(o.days.find((d) => d.date === '2026-01-06')?.ms[a]).toBe(2 * HOUR);
  });

  it('rejects bad spans with 422', async () => {
    const { project, entry, call } = await setup();
    const a = await project();
    expect((await entry(a, '2026-01-07T10:00', '2026-01-07T09:00')).status).toBe(422);
    expect((await entry(a, '2026-01-07T13:00', '2026-01-07T14:00')).status).toBe(422); // future
    expect((await entry(a, '2026-01-05T08:00', '2026-01-06T10:00')).status).toBe(422); // > 24 h
    expect((await call('POST', '/entries', 'edit', { projectId: a, start: 'x', end: 'y' })).status).toBe(422);
    expect((await call('POST', '/entries', 'view', { projectId: a, start: '2026-01-07T08:00', end: '2026-01-07T09:00' })).status).toBe(403);
  });

  it('counts the running entry in the totals', async () => {
    const { host, call, project, overview } = await setup();
    const a = await project();
    await call('POST', '/timer/start', 'edit', { projectId: a });
    host.advance(90 * 60_000);
    expect((await overview()).today[a]).toBe(1.5 * HOUR);
  });

  it('a running entry cannot get an end', async () => {
    const { call, project, overview } = await setup();
    const a = await project();
    await call('POST', '/timer/start', 'edit', { projectId: a });
    const id = (await overview()).entries[0]?.id ?? '';
    expect((await call('PATCH', `/entries/${id}`, 'edit', { end: '2026-01-07T12:00' })).status).toBe(422);
  });
});

describe('overlap and running edits', () => {
  it('rejects manual entries overlapping another entry with 409, allows touching ones', async () => {
    const { call, project, entry, overview } = await setup();
    const a = await project();
    await entry(a, '2026-01-07T08:00', '2026-01-07T10:00');
    expect((await entry(a, '2026-01-07T09:00', '2026-01-07T11:00')).status).toBe(409);
    expect((await entry(a, '2026-01-07T07:00', '2026-01-07T08:30')).status).toBe(409);
    expect((await entry(a, '2026-01-07T10:00', '2026-01-07T11:00')).status).toBe(200);
    const id = (await overview()).entries.find((e) => e.startLocal === '2026-01-07T10:00')?.id ?? '';
    expect((await call('PATCH', `/entries/${id}`, 'edit', { start: '2026-01-07T09:00' })).status).toBe(409);
    expect((await call('PATCH', `/entries/${id}`, 'edit', { note: 'x' })).status).toBe(204);
  });

  it('a running entry can be edited (start, project, note) without an end', async () => {
    const { host, call, project, overview } = await setup();
    const a = await project('A');
    const b = await project('B');
    host.advance(2 * HOUR);
    await call('POST', '/timer/start', 'edit', { projectId: a });
    const id = (await overview()).entries[0]?.id ?? '';
    expect((await call('PATCH', `/entries/${id}`, 'edit', { start: '2026-01-07T13:00', projectId: b, note: 'n' })).status).toBe(204);
    expect((await overview()).entries[0]).toMatchObject({ projectId: b, note: 'n', end: null, startLocal: '2026-01-07T13:00' });
  });

  it('a note-only patch keeps the exact start and end', async () => {
    const { host, call, project, overview } = await setup();
    const a = await project();
    host.advance(1234);
    await call('POST', '/timer/start', 'edit', { projectId: a });
    host.advance(61_789);
    await call('POST', '/timer/stop', 'edit');
    const before = (await overview()).entries[0];
    await call('PATCH', `/entries/${before?.id}`, 'edit', { note: 'only' });
    expect((await overview()).entries[0]).toMatchObject({ start: before?.start, end: before?.end, note: 'only' });
  });
});

describe('privacy', () => {
  it('users never see or touch each other data', async () => {
    const { call, project, entry, overview } = await setup();
    const a = await project('Mine');
    await entry(a, '2026-01-07T08:00', '2026-01-07T09:00');
    const e = (await overview()).entries[0]?.id ?? '';
    expect((await overview('u2')).projects).toEqual([]);
    expect((await overview('u2')).entries).toEqual([]);
    expect((await call('DELETE', `/entries/${e}`, 'edit', undefined, 'u2')).status).toBe(404);
    expect((await call('PATCH', `/projects/${a}`, 'edit', { name: 'x' }, 'u2')).status).toBe(404);
    expect((await call('DELETE', `/projects/${a}`, 'edit', undefined, 'u2')).status).toBe(404);
    const csv = (await call('GET', '/export', 'view', undefined, 'u2')).body as { data: Uint8Array };
    expect(new TextDecoder().decode(csv.data)).not.toContain('Mine');
  });

  it('snapshots of one owner carry only that owner projects', async () => {
    const { host, project } = await setup();
    await project('Secret');
    expect(host.pushed.some((p) => p.instanceId === 'i2')).toBe(false);
  });
});

describe('CSV export', () => {
  it('returns text/csv with escaped fields and formula guard', async () => {
    const { call, project, entry } = await setup();
    const a = await project('=SUM(A1)');
    await entry(a, '2026-01-07T08:00', '2026-01-07T09:00', 'say "hi", ok\n+x');
    const res = await call('GET', '/export', 'view');
    expect(res.status).toBe(200);
    const body = res.body as { data: Uint8Array; contentType: string };
    expect(body.contentType).toContain('text/csv');
    const text = new TextDecoder().decode(body.data);
    expect(text).toContain("'=SUM(A1),2026-01-07,2026-01-07T08:00:00.000Z,2026-01-07T09:00:00.000Z,60,\"say \"\"hi\"\", ok\n+x\"");
  });
});

describe('rollover job', () => {
  it('pushes a new snapshot when the local day changes', async () => {
    const { host } = await setup();
    const run = () => server.jobs!['rollover']!({ host, instance: null, signal: new AbortController().signal });
    await run();
    const n = host.pushed.length;
    await run();
    expect(host.pushed).toHaveLength(n); // unchanged: deduped
    host.advance(13 * HOUR);
    await run();
    expect(host.pushed.length).toBe(n + 2);
  });
});
