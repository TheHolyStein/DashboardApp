import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { normalizeDecimal, readingPreview, wallToIso } from '../client/format.js';
import type { Overview, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile', detailFixture: 'detail' });

const detail = loadFixture<Overview>(moduleDir, 'detail');
const tile = loadFixture<Snapshot>(moduleDir, 'tile');

const mounted: Array<() => void> = [];
afterEach(() => {
  while (mounted.length > 0) mounted.pop()?.();
  document.body.innerHTML = '';
});
async function show(component: unknown, props: object): Promise<HTMLElement> {
  const target = document.body.appendChild(document.createElement('div'));
  const inst = mount(component as Component<Record<string, unknown>>, { target, props: props as Record<string, unknown> });
  mounted.push(() => void unmount(inst));
  flushSync();
  await new Promise((r) => setTimeout(r, 0));
  flushSync();
  return target;
}
const common = { updatedAt: null, stale: false, settings: {}, instanceId: 'i1', mode: 'day', t: identityT, locale: 'en', timeZone: 'UTC', isOwner: true };

describe('format', () => {
  it('converts wall time to UTC and normalizes decimals', () => {
    expect(wallToIso('2026-12-16T10:00', 'Europe/Berlin')).toBe('2026-12-16T09:00:00.000Z');
    expect(wallToIso('x', 'UTC')).toBeNull();
    expect(normalizeDecimal(' 12,5 ')).toBe('12.5');
  });
});

describe('readingPreview', () => {
  it('parses and flags an ambiguous entry that implies an odd consumption', () => {
    expect(readingPreview('12,5', 1000).ambiguous).toBe(false);
    expect(readingPreview('abc', 1000).milli).toBeNull();
    const p = readingPreview('1,234', 1_000_000); // 1.234 is below the last value: the server rejects it, no confirmation
    expect(p).toMatchObject({ milli: 1234, altMilli: 1_234_000, suspicious: false });
    expect(readingPreview('1.234', 1_233).suspicious).toBe(true); // 1.234 vs 1234 after 1.233
    expect(readingPreview('1.234', null).suspicious).toBe(false);
  });
});

describe('components', () => {
  it('tile lists meters with age and estimate', async () => {
    const el = await show(client.Tile, { ...common, data: tile, size: { w: 3, h: 2 }, level: 'view', openDetail: () => undefined });
    expect(el.textContent).toContain('Electricity');
    expect(el.textContent).toContain('No reading yet');
  });

  it('detail posts a reading and reloads', async () => {
    const get = vi.fn(() => Promise.resolve(detail));
    const post = vi.fn(() => Promise.resolve({ id: 'x' }));
    const api = { get, post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const el = await show(client.Detail, { ...common, data: tile, level: 'edit', api, params: {}, close: () => undefined });
    const input = el.querySelector<HTMLInputElement>('form input[inputmode="decimal"]');
    expect(input).not.toBeNull();
    if (!input) return;
    input.value = '12346,5';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    el.querySelector<HTMLFormElement>('form')?.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    expect(post).toHaveBeenCalledWith('/meters/m1/readings', { value: '12346.5', replaced: false });
    expect(get.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('detail edits a meter through PATCH', async () => {
    const patch = vi.fn(() => Promise.resolve({ id: 'm1' }));
    const api = { get: vi.fn(() => Promise.resolve(detail)), post: vi.fn(), put: vi.fn(), patch, delete: vi.fn() };
    const el = await show(client.Detail, { ...common, data: tile, level: 'edit', api, params: {}, close: () => undefined });
    const open = [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Edit meter'));
    open?.click();
    flushSync();
    const form = [...el.querySelectorAll<HTMLFormElement>('form')].find((f) => f.querySelector('input[maxlength="60"]'));
    const price = form?.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]')[0];
    expect(price?.value).toBe('0.3245');
    if (!price || !form) return;
    price.value = '0,31';
    price.dispatchEvent(new Event('input', { bubbles: true }));
    form.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    expect(patch).toHaveBeenCalledWith('/meters/m1', expect.objectContaining({ price: '0.31', unit: 'kWh', name: 'Electricity' }));
  });

  it('an ambiguous entry needs confirmation before saving', async () => {
    const post = vi.fn(() => Promise.resolve({ id: 'x' }));
    const api = { get: vi.fn(() => Promise.resolve(detail)), post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const el = await show(client.Detail, { ...common, data: tile, level: 'edit', api, params: {}, close: () => undefined });
    const input = el.querySelector<HTMLInputElement>('form input[inputmode="decimal"]');
    if (!input) throw new Error('no input');
    input.value = '12345.600'; // last is 12345.6: 12345.600 -> alt 12345600 is far off
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(el.textContent).toContain('since last');
    el.querySelector<HTMLFormElement>('form')?.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    expect(post).not.toHaveBeenCalled();
    const box = el.querySelector<HTMLInputElement>('label.confirm input');
    box?.click();
    flushSync();
    el.querySelector<HTMLFormElement>('form')?.requestSubmit();
    await new Promise((r) => setTimeout(r, 0));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('viewer sees no edit controls', async () => {
    const api = { get: () => Promise.resolve(detail), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const el = await show(client.Detail, { ...common, data: tile, level: 'view', api, params: {}, close: () => undefined });
    expect(el.querySelectorAll('[data-edit]')).toHaveLength(0);
  });
});
