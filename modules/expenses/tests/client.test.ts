import { afterEach, describe, expect, test, vi } from 'vitest';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import type { ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import type { Snapshot } from '../manifest.js';
import { centsText, formatMoney, parseCents } from '../client/money.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const fixture = loadFixture<Snapshot>(moduleDir, 'tile');
const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
});
function show(component: unknown, props: object): HTMLElement {
  const target = document.body.appendChild(document.createElement('div'));
  const inst = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(inst));
  flushSync();
  return target;
}
const settle = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
  flushSync();
};
const common = { updatedAt: null, stale: false, settings: {}, instanceId: 'i1', size: { w: 3, h: 2 }, mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true, openDetail: () => undefined, close: () => undefined, params: {} };

describe('money', () => {
  test('parses decimals to cents', () => {
    expect(parseCents('12')).toBe(1200);
    expect(parseCents('12,5')).toBe(1250);
    expect(parseCents('0.07')).toBe(7);
    expect(parseCents('1.234')).toBeNull();
    expect(parseCents('abc')).toBeNull();
    expect(parseCents('0')).toBeNull();
    expect(centsText(1205)).toBe('12.05');
    expect(formatMoney(1250, 'EUR', 'en')).toBe('€12.50');
  });
});

describe('Tile', () => {
  const api = (me: string | null) => ({ get: vi.fn(() => (me ? Promise.resolve({ userId: me }) : Promise.reject(new Error('x')))) }) as unknown as ModuleApi;
  test('shows what the viewer is owed', async () => {
    const root = show(client.Tile, { ...common, data: fixture, level: 'view', api: api('u1') });
    await settle();
    expect(root.textContent).toContain('You are owed');
    expect(root.querySelector('strong')?.textContent).toBe('€25.00');
    expect(root.textContent).toContain('Groceries');
  });
  test('shows what the viewer owes and all square', async () => {
    const owes = show(client.Tile, { ...common, data: fixture, level: 'view', api: api('u2') });
    await settle();
    expect(owes.textContent).toContain('You owe');
    const square = show(client.Tile, { ...common, data: fixture, level: 'view', api: api('nobody') });
    await settle();
    expect(square.textContent).toContain('All square');
  });
  test('without /me it shows the count', async () => {
    const root = show(client.Tile, { ...common, data: fixture, level: 'view', api: api(null) });
    await settle();
    expect(root.textContent).toContain('Expenses so far');
  });
});

describe('Detail', () => {
  const overview = {
    currency: 'EUR', me: 'u1',
    users: [{ id: 'u1', name: 'Dana' }, { id: 'u2', name: 'Eli' }],
    balances: [{ userId: 'u1', name: 'Dana', cents: 500 }, { userId: 'u2', name: 'Eli', cents: -500 }],
    transfers: [{ from: 'u2', to: 'u1', amount: 500 }],
    totals: { current: { month: '2026-12', total: 1000, byCategory: [{ category: 'food', cents: 1000 }] }, previous: { month: '2026-11', total: 0, byCategory: [] } },
    categories: ['food'], settlements: [],
  };
  const list = { items: [{ id: 'e1', description: 'Groceries', amount: 1000, payer: 'u1', participants: ['u1', 'u2'], shares: null, date: '2026-12-10', category: 'food', canEdit: true }] };
  const mk = () => ({
    get: vi.fn((path: string) => Promise.resolve(path === '/overview' ? overview : list)),
    post: vi.fn(() => Promise.resolve({})),
    put: vi.fn(() => Promise.resolve(undefined)),
    delete: vi.fn(() => Promise.resolve(undefined)),
  });

  test('lists balances and records a suggested settlement', async () => {
    const api = mk();
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api as unknown as ModuleApi });
    await settle();
    expect(root.textContent).toContain('Groceries');
    const record = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Record')!;
    record.click();
    await settle();
    expect(api.post).toHaveBeenCalledWith('/settlements', { from: 'u2', to: 'u1', amount: 500 });
  });

  test('adds an expense in integer cents', async () => {
    const api = mk();
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api as unknown as ModuleApi });
    await settle();
    const inputs = root.querySelectorAll<HTMLInputElement>('form input');
    const set = (el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
    set(inputs[0]!, 'Pizza');
    set(inputs[1]!, '12,50');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.post).toHaveBeenCalledWith('/expenses', expect.objectContaining({ description: 'Pizza', amount: 1250, payer: 'u1', participants: ['u1', 'u2'], split: 'equal' }));
  });

  test('viewers get no edit controls', async () => {
    const api = mk();
    const root = show(client.Detail, { ...common, data: fixture, level: 'view', api: api as unknown as ModuleApi });
    await settle();
    expect(root.querySelector('[data-edit]')).toBeNull();
    expect(root.textContent).toContain('Groceries');
  });

  test('Record is disabled while in flight, so a double tap posts once', async () => {
    const api = mk();
    let release: () => void = () => undefined;
    api.post = vi.fn(() => new Promise((res) => (release = () => res({}))));
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api as unknown as ModuleApi });
    await settle();
    const record = [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Record')!;
    record.click();
    record.click();
    await settle();
    expect(record.disabled).toBe(true);
    expect(api.post).toHaveBeenCalledTimes(1);
    release();
    await settle();
    expect(record.disabled).toBe(false);
  });

  test('editing an expense with a former member keeps them, in stored order', async () => {
    const api = mk();
    const former = { ...list.items[0]!, participants: ['ghost', 'u1', 'u2'], payer: 'ghost', shares: null };
    api.get = vi.fn((path: string) => Promise.resolve(path === '/overview' ? overview : { items: [former] }));
    const root = show(client.Detail, { ...common, data: fixture, level: 'edit', api: api as unknown as ModuleApi });
    await settle();
    [...root.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Edit')!.click();
    await settle();
    expect(root.querySelector('fieldset')?.textContent).toContain('Former member');
    root.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
    expect(api.put).toHaveBeenCalledWith('/expenses/e1', expect.objectContaining({ payer: 'ghost', participants: ['ghost', 'u1', 'u2'], amount: 1000 }));
  });
});
