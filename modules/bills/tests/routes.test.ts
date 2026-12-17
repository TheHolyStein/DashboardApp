import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter } from '@dash/module-kit/testing';
import type { Snapshot } from '../manifest.js';
import server from '../server/index.js';

const NOW = new Date('2026-12-12T09:00:00Z');
const bill = { name: 'Rent', amountCents: 85000, cadence: 'monthly', nextDue: '2026-12-15', category: 'Housing' };

async function setup() {
  const host = await createMockHostWithSetup(server, { now: NOW });
  host.setUsers([
    { id: 'u1', name: 'Alex', handle: 'alex', role: 'admin', timeZone: 'UTC' },
    { id: 'u2', name: 'Sam', handle: 'sam', role: 'member', timeZone: 'Pacific/Auckland' },
  ]);
  return { host, router: createMockRouter(server, host) };
}
const user = (id: string) => ({ id, name: id, role: 'member' as const });
const snap = async (router: ReturnType<typeof createMockRouter>) => (await router.call('GET', '/bills', { level: 'view' })).body as Snapshot;

describe('bills routes', () => {
  it('creates a bill with the default currency, pushes a snapshot and publishes query.changed', async () => {
    const { host, router } = await setup();
    const res = await router.call('POST', '/bills', { level: 'edit', body: bill, user: user('u1') });
    expect(res.status).toBe(200);
    const s = await snap(router);
    expect(s.bills[0]).toMatchObject({ name: 'Rent', currency: 'EUR', days: 3, active: true, autopay: false });
    expect(s.totals).toEqual([{ currency: 'EUR', monthlyCents: 85000, categories: [{ category: 'Housing', cents: 85000 }] }]);
    expect(host.pushed).toHaveLength(1);
    expect(host.published).toContainEqual({ name: 'query.changed', payload: { name: 'dated.items', source: 'bills' } });
  });

  it('uses the admin default currency', async () => {
    const { host, router } = await setup();
    host.setConfig({ defaultCurrency: 'chf', remindDays: 3 });
    await router.call('POST', '/bills', { level: 'edit', body: bill, user: user('u1') });
    expect((await snap(router)).bills[0]?.currency).toBe('CHF');
    expect((await snap(router)).defaultCurrency).toBe('CHF');
  });

  it('rejects bad bodies with 422 and viewers with 403', async () => {
    const { router } = await setup();
    const bad = [
      { ...bill, name: '' }, { ...bill, amountCents: 12.5 }, { ...bill, amountCents: -1 }, { ...bill, cadence: 'daily' },
      { ...bill, nextDue: '2026-02-30' }, { ...bill, currency: 'EURO' }, { ...bill, currency: 'ZZZ' },
    ];
    for (const body of bad) expect((await router.call('POST', '/bills', { level: 'edit', body, user: user('u1') })).status).toBe(422);
    expect((await router.call('POST', '/bills', { level: 'view', body: bill })).status).toBe(403);
    expect((await router.call('PATCH', '/bills/x', { level: 'view', body: { name: 'a' } })).status).toBe(403);
    expect((await router.call('DELETE', '/bills/x', { level: 'view' })).status).toBe(403);
    expect((await router.call('POST', '/bills/x/pay', { level: 'view', body: { dueDate: '2026-12-15' } })).status).toBe(403);
    expect((await router.call('PATCH', '/bills/nope', { level: 'edit', body: { name: 'a' } })).status).toBe(404);
    expect((await router.call('POST', '/bills/nope/pay', { level: 'edit', body: { dueDate: '2026-12-15' } })).status).toBe(404);
  });

  it('patches fields and re-anchors when the due date changes', async () => {
    const { router } = await setup();
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2027-01-31' }, user: user('u1') })).body as { id: string }).id;
    expect((await router.call('PATCH', `/bills/${id}`, { level: 'edit', body: { name: 'Flat', autopay: true, active: false } })).status).toBe(204);
    expect((await snap(router)).bills[0]).toMatchObject({ name: 'Flat', autopay: true, active: false, nextDue: '2027-01-31' });
    expect((await snap(router)).totals).toEqual([]);
  });

  it('mark paid records who and advances the due date, keeping the month-end anchor', async () => {
    const { host, router } = await setup();
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2027-01-31' }, user: user('u1') })).body as { id: string }).id;
    const r1 = await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2027-01-31' }, user: user('u2') });
    expect(r1.body).toEqual({ nextDue: '2027-02-28' });
    host.advance(60_000);
    const r2 = await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2027-02-28', amountCents: 90000 }, user: user('u1') });
    expect(r2.body).toEqual({ nextDue: '2027-03-31' });
    const s = await snap(router);
    expect(s.payments).toHaveLength(2);
    expect(s.payments[0]).toMatchObject({ amountCents: 90000, dueDate: '2027-02-28', paidBy: 'Alex', billName: 'Rent' });
    expect(s.payments[1]).toMatchObject({ amountCents: 85000, dueDate: '2027-01-31', paidBy: 'Sam' });
  });

  it('delete answers 204 and removes the history with the bill', async () => {
    const { host, router } = await setup();
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: bill, user: user('u1') })).body as { id: string }).id;
    await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2026-12-15' }, user: user('u1') });
    expect((await router.call('DELETE', `/bills/${id}`, { level: 'edit' })).status).toBe(204);
    expect((await router.call('DELETE', `/bills/${id}`, { level: 'edit' })).status).toBe(204);
    const s = await snap(router);
    expect(s.bills).toEqual([]);
    expect(s.payments).toEqual([]);
    expect(host.store.db.all('SELECT * FROM m_bills_payments')).toEqual([]);
  });
});

describe('review fixes', () => {
  it('editing without changing the due date keeps the month-end anchor', async () => {
    const { host, router } = await setup();
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2027-01-31' }, user: user('u1') })).body as { id: string }).id;
    await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2027-01-31' }, user: user('u1') });
    await router.call('PATCH', `/bills/${id}`, { level: 'edit', body: { name: 'Flat', nextDue: '2027-02-28' } });
    expect((await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2027-02-28' }, user: user('u1') })).body).toEqual({ nextDue: '2027-03-31' });
    await router.call('PATCH', `/bills/${id}`, { level: 'edit', body: { nextDue: '2027-04-10' } });
    expect(host.store.db.get<{ anchor_day: number }>('SELECT anchor_day FROM m_bills_bills WHERE id = ?', [id])?.anchor_day).toBe(10);
  });

  it('pay answers 409 when the due date the client saw is stale, and does not pay twice', async () => {
    const { router } = await setup();
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: bill, user: user('u1') })).body as { id: string }).id;
    const pay = () => router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2026-12-15' }, user: user('u1') });
    expect((await pay()).status).toBe(200);
    expect((await pay()).status).toBe(409);
    expect((await snap(router)).payments).toHaveLength(1);
    expect((await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: {}, user: user('u1') })).status).toBe(422);
  });

  it('accepts a zero-decimal currency', async () => {
    const { router } = await setup();
    expect((await router.call('POST', '/bills', { level: 'edit', body: { ...bill, currency: 'jpy', amountCents: 5000 }, user: user('u1') })).status).toBe(200);
    expect((await snap(router)).bills[0]).toMatchObject({ currency: 'JPY', amountCents: 5000 });
  });
});

describe('dated.items', () => {
  it('lists every occurrence inside the range at the asker\'s local midnight', async () => {
    const { host, router } = await setup();
    await router.call('POST', '/bills', { level: 'edit', body: { name: 'Gym', amountCents: 2000, cadence: 'weekly', nextDue: '2026-12-14' }, user: user('u1') });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, name: 'Paused', active: false }, user: user('u1') });
    const answer = server.answer?.['dated.items'];
    const items = await answer!({ userId: 'u2', now: NOW }, { from: '2026-12-13T00:00:00.000Z', to: '2026-12-29T00:00:00.000Z' }, host);
    expect(items.map((i) => i.id.slice(-10))).toEqual(['2026-12-14', '2026-12-21', '2026-12-28']);
    expect(items[0]).toMatchObject({ kind: 'bill', title: 'Gym', allDay: true, done: null, start: '2026-12-13T11:00:00.000Z' });
    expect(await answer!({ userId: 'u1', now: NOW }, { from: '2027-01-01T00:00:00.000Z', to: '2027-01-02T00:00:00.000Z' }, host)).toEqual([]);
  });
});

describe('remind job', () => {
  const run = (host: Awaited<ReturnType<typeof setup>>['host']) => server.jobs!['remind']!({ host, instance: null, signal: new AbortController().signal });

  it('notifies N days before and on the due day, once per bill and due date, never for autopay', async () => {
    const { host, router } = await setup();
    host.setConfig({ defaultCurrency: 'EUR', remindDays: 3 });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2026-12-15' }, user: user('u1') });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, name: 'Auto', nextDue: '2026-12-15', autopay: true }, user: user('u1') });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, name: 'Far', nextDue: '2026-12-20' }, user: user('u1') });
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(1);
    expect(host.notified[0]).toMatchObject({ titleKey: 'm.bills.notify.soon', vars: { name: 'Rent', days: 3 } });
    host.setNow(new Date('2026-12-15T09:00:00Z'));
    await run(host);
    await run(host);
    expect(host.notified).toHaveLength(2);
    expect(host.notified[1]).toMatchObject({ titleKey: 'm.bills.notify.today' });
  });

  it('waits until 08:00 in the household zone and refreshes the snapshot', async () => {
    const { host, router } = await setup();
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2026-12-15' }, user: user('u1') });
    host.setNow(new Date('2026-12-12T07:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(0);
    expect((host.pushed.at(-1)?.data as Snapshot).today).toBe('2026-12-12');
  });

  it('remindDays 0 only reminds on the due day', async () => {
    const { host, router } = await setup();
    host.setConfig({ defaultCurrency: 'EUR', remindDays: 0 });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2026-12-13' }, user: user('u1') });
    await run(host);
    expect(host.notified).toHaveLength(0);
    host.setNow(new Date('2026-12-13T10:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(1);
  });
});

describe('reminder window', () => {
  const run = (host: Awaited<ReturnType<typeof setup>>['host']) => server.jobs!['remind']!({ host, instance: null, signal: new AbortController().signal });

  it('reminds once inside the window, once on the day and once when overdue, even days later', async () => {
    const { host, router } = await setup();
    host.setConfig({ defaultCurrency: 'EUR', remindDays: 5 });
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2026-12-14' }, user: user('u1') }); // 2 days left: inside the window
    await run(host);
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.bills.notify.soon']);
    host.setNow(new Date('2026-12-13T09:00:00Z'));
    await run(host);
    expect(host.notified).toHaveLength(1); // still the same "soon", not repeated
    host.setNow(new Date('2026-12-14T09:00:00Z'));
    await run(host);
    host.setNow(new Date('2026-12-16T09:00:00Z'));
    await run(host);
    host.setNow(new Date('2026-12-30T09:00:00Z'));
    await run(host);
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.bills.notify.soon', 'm.bills.notify.today', 'm.bills.notify.overdue']);
  });

  it('is silent for autopay and forgets reminders after the bill is paid', async () => {
    const { host, router } = await setup();
    await router.call('POST', '/bills', { level: 'edit', body: { ...bill, name: 'Auto', nextDue: '2026-12-10', autopay: true }, user: user('u1') });
    const id = ((await router.call('POST', '/bills', { level: 'edit', body: { ...bill, nextDue: '2026-12-10' }, user: user('u1') })).body as { id: string }).id;
    await run(host);
    expect(host.notified.map((n) => n.titleKey)).toEqual(['m.bills.notify.overdue']);
    await router.call('POST', `/bills/${id}/pay`, { level: 'edit', body: { dueDate: '2026-12-10' }, user: user('u1') });
    await run(host);
    expect(Object.keys((await host.store.get<Record<string, string>>('reminded')) ?? {})).toEqual([]);
  });
});

describe('household zone (no config time zone: first admin, then first user, then UTC)', () => {
  const at = new Date('2026-12-12T23:30:00Z');
  const todayWith = async (users: Array<{ id: string; name: string; handle: string; role: 'admin' | 'member'; timeZone: string }>) => {
    const host = await createMockHostWithSetup(server, { now: at });
    host.setUsers(users);
    return ((await createMockRouter(server, host).call('GET', '/bills', { level: 'view' })).body as Snapshot).today;
  };
  const u = (id: string, role: 'admin' | 'member', timeZone: string) => ({ id, name: id, handle: id, role, timeZone });

  it('uses the first admin, else the first user', async () => {
    expect(await todayWith([u('a', 'member', 'Asia/Tokyo'), u('b', 'admin', 'Europe/Berlin')])).toBe('2026-12-13');
    expect(await todayWith([u('a', 'member', 'Pacific/Honolulu'), u('b', 'member', 'Asia/Tokyo')])).toBe('2026-12-12');
  });

  it('falls back to UTC with no users or an invalid zone', async () => {
    expect(await todayWith([])).toBe('2026-12-12');
    expect(await todayWith([u('a', 'admin', 'Not/AZone')])).toBe('2026-12-12');
    expect(await todayWith([u('a', 'admin', '')])).toBe('2026-12-12');
  });
});
