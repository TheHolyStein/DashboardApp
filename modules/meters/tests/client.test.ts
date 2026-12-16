import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type Component } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import { normalizeDecimal, wallToIso } from '../client/format.js';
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

  it('viewer sees no edit controls', async () => {
    const api = { get: () => Promise.resolve(detail), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
    const el = await show(client.Detail, { ...common, data: tile, level: 'view', api, params: {}, close: () => undefined });
    expect(el.querySelectorAll('[data-edit]')).toHaveLength(0);
  });
});
