import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { daysUntil, dayOf, localHourAt, nextOccurrence, snapshotFor } from '../server/items.js';
import { settings } from '../manifest.js';

const TODAY = '2026-11-28';
const USERS = [
  { id: 'u1', name: 'Dana', handle: 'dani', role: 'admin' as const, timeZone: 'UTC' },
  { id: 'u2', name: 'Eli', handle: 'eli', role: 'member' as const, timeZone: 'Europe/Berlin' },
];

async function setup(now = new Date('2026-11-28T09:00:00Z')) {
  const host = await createMockHostWithSetup(server, {
    now,
    prepare: (h) => {
      h.setUsers(USERS);
      h.setInstances([{ id: 'i1', ownerId: 'u2', pageId: 'p1', settings: {} }]);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const runRefresh = (host: MockHost) => server.jobs!['refresh']!({ host, instance: null, signal: new AbortController().signal });
const edit = (userId: string) => ({ level: 'edit' as const, user: { id: userId, name: userId, role: 'member' as const } });
const view = (userId: string) => ({ level: 'view' as const, user: { id: userId, name: userId, role: 'member' as const } });

describe('dates', () => {
  it('yearly rolls over', () => {
    expect(nextOccurrence({ date: '2000-11-20', yearly: true }, TODAY)).toBe('2027-11-20');
    expect(nextOccurrence({ date: '2000-11-28', yearly: true }, TODAY)).toBe('2026-11-28'); // today counts
  });

  it('Feb 29 birthday in 2027 is Feb 28', () => {
    expect(nextOccurrence({ date: '2000-02-29', yearly: true }, TODAY)).toBe('2027-02-28');
    expect(nextOccurrence({ date: '2000-02-29', yearly: true }, '2027-03-01')).toBe('2028-02-29');
  });

  it('a non-yearly countdown keeps its date', () => {
    expect(nextOccurrence({ date: '2027-01-05', yearly: false }, TODAY)).toBe('2027-01-05');
  });

  it('daysUntil counts calendar days, negative for the past', () => {
    expect(daysUntil('2026-12-01', TODAY)).toBe(3);
    expect(daysUntil(TODAY, TODAY)).toBe(0);
    expect(daysUntil('2026-11-27', TODAY)).toBe(-1);
  });

  it('local day and hour follow the zone across a DST change', () => {
    expect(dayOf(new Date('2026-03-28T23:30:00Z'), 'Europe/Berlin')).toBe('2026-03-29'); // 00:30 CET
    expect(dayOf(new Date('2026-03-29T01:30:00Z'), 'Europe/Berlin')).toBe('2026-03-29'); // 03:30 CEST
    expect(localHourAt(new Date('2026-03-29T06:00:00Z'), 'Europe/Berlin')).toBe(8);
    expect(dayOf(new Date('2026-03-29T12:00:00Z'), 'Not/AZone')).toBe('2026-03-29'); // unknown zone falls back to UTC
  });
});

describe('snapshot', () => {
  const base = { id: 'x', ownerId: 'u2', visibility: 'shared' as const, icon: 'calendar', sourceKey: null, createdAt: '2026-01-01T00:00:00Z' };

  it('turns = year − year_of_birth', () => {
    const snap = snapshotFor(
      [{ ...base, id: 'b1', kind: 'birthday', title: 'Mia', date: '1990-03-05', yearOfBirth: 1990, yearly: true }],
      { show: 'all', max: 4 },
      TODAY,
    );
    expect(snap.items).toEqual([{ id: 'b1', title: 'Mia', icon: 'calendar', date: '2027-03-05', days: 97, kind: 'birthday', turns: 37 }]);
  });

  it('shows birthdays, countdowns or both, sorted by days and capped at max', () => {
    const items = [
      { ...base, id: 'c1', kind: 'countdown' as const, title: 'Trip', icon: 'timer', date: '2026-12-10', yearOfBirth: null, yearly: false },
      { ...base, id: 'c2', kind: 'countdown' as const, title: 'Gone', icon: 'timer', date: '2026-11-27', yearOfBirth: null, yearly: false },
      { ...base, id: 'b2', kind: 'birthday' as const, title: 'Ola', icon: 'calendar', date: '1980-11-30', yearOfBirth: 1980, yearly: true },
    ];
    const ids = (show: 'all' | 'birthdays' | 'countdowns', max = 4) =>
      snapshotFor(items, { show, max }, TODAY).items.map((i) => i.id);
    expect(ids('all')).toEqual(['b2', 'c1']); // c2 passed yesterday: not listed
    expect(ids('birthdays')).toEqual(['b2']);
    expect(ids('countdowns')).toEqual(['c1']);
    expect(ids('all', 1)).toEqual(['b2']);
  });

  it('private items never enter the snapshot, not even the owner’s own', () => {
    const items = [
      { ...base, visibility: 'private' as const, id: 'p1', kind: 'countdown' as const, title: 'Mine', icon: 'timer', date: '2026-12-01', yearOfBirth: null, yearly: false },
      { ...base, visibility: 'private' as const, id: 'p2', ownerId: 'u1', kind: 'countdown' as const, title: 'Theirs', icon: 'timer', date: '2026-12-01', yearOfBirth: null, yearly: false },
      { ...base, id: 's1', ownerId: 'u1', kind: 'countdown' as const, title: 'Shared', icon: 'timer', date: '2026-12-01', yearOfBirth: null, yearly: false },
      { ...base, id: 'h1', ownerId: null, kind: 'countdown' as const, title: 'Household', icon: 'timer', date: '2026-12-02', yearOfBirth: null, yearly: false },
    ];
    expect(snapshotFor(items, { show: 'all', max: 10 }, TODAY).items.map((i) => i.id)).toEqual(['s1', 'h1']);
  });
});

describe('items routes', () => {
  it('creates a birthday, lists it for the owner and hides it from others', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/items', {
      ...edit('u2'),
      body: { kind: 'birthday', title: 'Mia', date: '1990-03-05' },
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ kind: 'birthday', title: 'Mia', yearly: true, mine: true, days: 97, turns: 37 });
    expect(((await router.call('GET', '/items', view('u2'))).body as { items: unknown[] }).items).toHaveLength(1);
    expect(((await router.call('GET', '/items', view('u1'))).body as { items: unknown[] }).items).toHaveLength(0);
  });

  it('a Feb 29 birthday is listed on Feb 28 in a non-leap year', async () => {
    const { router } = await setup();
    const res = await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'birthday', title: 'Leap', date: '2000-02-29' } });
    expect(res.body).toMatchObject({ nextDate: '2027-02-28' });
  });

  it('rejects bad input with 422, a viewer with 403; another user cannot see or edit a private item (404) nor a shared one they do not own (403)', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: '', date: '2026-12-01' } })).status).toBe(422);
    expect((await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'x', date: '2026-02-30' } })).status).toBe(422);
    expect((await router.call('POST', '/items', { ...view('u2'), body: { kind: 'countdown', title: 'x', date: '2026-12-01' } })).status).toBe(403);
    const made = (await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Trip', date: '2026-12-01' } })).body as { id: string };
    expect((await router.call('PATCH', `/items/${made.id}`, { ...edit('u1'), body: { title: 'Hijack' } })).status).toBe(404);
    const shared = (await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Party', date: '2026-12-01', visibility: 'shared' } })).body as { id: string };
    expect((await router.call('PATCH', `/items/${shared.id}`, { ...edit('u1'), body: { title: 'Hijack' } })).status).toBe(403);
  });

  it('PATCH changes fields, DELETE answers 204 and a missing item is 404', async () => {
    const { router } = await setup();
    const made = (await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Trip', date: '2026-12-01' } })).body as { id: string };
    const patched = await router.call('PATCH', `/items/${made.id}`, { ...edit('u2'), body: { title: 'Trip 2', date: '2026-12-05' } });
    expect(patched.body).toMatchObject({ title: 'Trip 2', date: '2026-12-05', days: 7 });
    expect((await router.call('DELETE', `/items/${made.id}`, edit('u2'))).status).toBe(204);
    expect((await router.call('DELETE', `/items/${made.id}`, edit('u2'))).status).toBe(404);
  });
});

describe('fix round 1 rules', () => {
  it('a non-yearly countdown dated in the past is refused with 422', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Old', date: '2026-11-27' } })).status).toBe(422);
    const made = (await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Yearly', date: '2026-11-01', yearly: true } })).status;
    expect(made).toBe(200);
    expect((await router.call('PATCH', '/items/none', { ...edit('u2'), body: { date: '2026-11-01' } })).status).toBe(404);
  });

  it('icons must be theme icon keys', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'x', date: '2026-12-01', icon: 'not-an-icon' } })).status).toBe(422);
    const ok = await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'x', date: '2026-12-01' } });
    expect(ok.body).toMatchObject({ icon: 'timer' });
    const bday = await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'birthday', title: 'y', date: '1990-03-05' } });
    expect(bday.body).toMatchObject({ icon: 'calendar' });
  });

  it('the pushed snapshot carries no private items', async () => {
    const { host, router } = await setup();
    await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Private', date: '2026-12-01' } });
    await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'Public', date: '2026-12-02', visibility: 'shared' } });
    const last = host.pushed.filter((p) => p.instanceId === 'i1').pop()?.data as { items: Array<{ title: string }> };
    expect(last.items.map((i) => i.title)).toEqual(['Public']);
  });

  it('a sent reminder is remembered across a restart', async () => {
    const { host, router } = await setup(new Date('2027-02-28T07:00:00Z'));
    await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'birthday', title: 'Leap', date: '2000-02-29' } });
    await runRefresh(host);
    expect(host.notified).toHaveLength(1);
    const restarted = await createMockHostWithSetup(server, {
      now: new Date('2027-02-28T08:00:00Z'),
      prepare: (h) => {
        h.setUsers(USERS);
        h.setInstances([{ id: 'i1', ownerId: 'u2', pageId: 'p1', settings: {} }]);
      },
    });
    // carry the saved store and rows over to the restarted host
    await restarted.store.set('reminded', await host.store.get('reminded'));
    restarted.store.db.run('DELETE FROM m_countdowns_items');
    for (const row of host.store.db.all<Record<string, unknown>>('SELECT * FROM m_countdowns_items')) {
      restarted.store.db.run(
        'INSERT INTO m_countdowns_items (id, owner_id, visibility, kind, title, icon, date, year_of_birth, yearly, source_key, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [row['id'], row['owner_id'], row['visibility'], row['kind'], row['title'], row['icon'], row['date'], row['year_of_birth'], row['yearly'], row['source_key'], row['created_at']],
      );
    }
    await server.setup!(restarted);
    await runRefresh(restarted);
    expect(restarted.notified).toHaveLength(0);
  });
});

describe('ordering', () => {
  type Stamped = { epoch: string; rev: number };
  const last = (host: MockHost): Stamped => host.pushed.filter((p) => p.instanceId === 'i1').pop()?.data as Stamped;

  it('every change raises the rev; snapshots, the list and mutation answers carry { epoch, rev }', async () => {
    const { host, router } = await setup();
    const a = await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'A', date: '2026-12-01', visibility: 'shared' } });
    const b = await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'countdown', title: 'B', date: '2026-12-02' } });
    const stampA = a.body as Stamped;
    const stampB = b.body as Stamped;
    expect(stampB.epoch).toBe(stampA.epoch);
    expect(stampB.rev).toBeGreaterThan(stampA.rev);
    const list = (await router.call('GET', '/items', view('u2'))).body as Stamped;
    expect(list).toMatchObject({ epoch: stampA.epoch, rev: stampB.rev });
    expect(last(host)).toMatchObject({ epoch: stampA.epoch, rev: stampB.rev });
    await router.call('DELETE', `/items/${(a.body as { id: string }).id}`, edit('u2'));
    expect(last(host).rev).toBe(stampB.rev + 1);
  });

  it('a restart makes a new epoch', async () => {
    const body = { kind: 'countdown', title: 'A', date: '2026-12-01', visibility: 'shared' };
    const one = await setup();
    await one.router.call('POST', '/items', { ...edit('u2'), body });
    const first = last(one.host).epoch;
    const two = await setup(new Date('2026-11-28T10:00:00Z')); // the module state is rebuilt by setup
    await two.router.call('POST', '/items', { ...edit('u2'), body });
    expect(last(two.host).epoch).not.toBe(first);
  });

  it('a request and the removal of a passed countdown raise the rev', async () => {
    const { host } = await setup(new Date('2026-11-27T09:00:00Z'));
    await server.on!['countdown.request']!({ sourceKey: 'cal:9', title: 'Party', at: '2026-11-27' }, host);
    const before = last(host).rev;
    host.setNow(new Date('2026-11-28T09:00:00Z'));
    await runRefresh(host);
    expect(last(host).rev).toBe(before + 1);
  });
});

describe('countdown.request', () => {
  it('request with same sourceKey updates', async () => {
    const { host } = await setup();
    await server.on!['countdown.request']!({ sourceKey: 'cal:1', title: 'Launch', at: '2026-12-24T18:00:00Z' }, host);
    await server.on!['countdown.request']!({ sourceKey: 'cal:1', title: 'Launch day', at: '2026-12-25' }, host);
    const rows = host.store.db.all<{ title: string; date: string }>('SELECT title, date FROM m_countdowns_items WHERE source_key = ?', ['cal:1']);
    expect(rows).toEqual([{ title: 'Launch day', date: '2026-12-25' }]);
    expect(host.pushed.length).toBeGreaterThan(0);
  });

  it('passed countdown removed next day', async () => {
    const { host } = await setup(new Date('2026-11-27T09:00:00Z'));
    await server.on!['countdown.request']!({ sourceKey: 'cal:2', title: 'Party', at: '2026-11-27' }, host);
    await runRefresh(host);
    expect(host.store.db.all('SELECT id FROM m_countdowns_items WHERE source_key = ?', ['cal:2'])).toHaveLength(1);
    host.setNow(new Date('2026-11-28T09:00:00Z'));
    await runRefresh(host);
    expect(host.store.db.all('SELECT id FROM m_countdowns_items WHERE source_key = ?', ['cal:2'])).toHaveLength(0);
  });
});

describe('birthday reminders', () => {
  async function birthdayAt(now: string) {
    const { host, router } = await setup(new Date(now));
    await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'birthday', title: 'Leap', date: '2000-02-29' } });
    return host;
  }

  it('notifies the owner once on the day at 08:00 local, not before', async () => {
    // Berlin is UTC+1 in February: 07:59 local is 06:59Z, 08:00 local is 07:00Z.
    const host = await birthdayAt('2027-02-28T06:59:00Z');
    await runRefresh(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2027-02-28T07:00:00Z'));
    await runRefresh(host);
    await runRefresh(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ userIds: ['u2'], level: 'info' });
  });

  it('notifies seven days before as well', async () => {
    const host = await birthdayAt('2027-02-21T07:00:00Z');
    await runRefresh(host);
    expect(host.notified).toHaveLength(1);
  });

  it('a shared birthday notifies everyone (no user filter)', async () => {
    const { host, router } = await setup(new Date('2027-02-28T07:00:00Z'));
    await router.call('POST', '/items', { ...edit('u2'), body: { kind: 'birthday', title: 'Team', date: '1990-02-28', visibility: 'shared' } });
    await runRefresh(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]?.userIds).toBeUndefined();
  });
});

describe('settings', () => {
  it('defaults to 4 items of all kinds and rejects 0', () => {
    expect(settings.parse({})).toEqual({ max: 4, show: 'all' });
    expect(() => settings.parse({ max: 0 })).toThrow();
  });
});
