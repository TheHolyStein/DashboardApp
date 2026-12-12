import { describe, expect, it } from 'vitest';
import type { HostServices, ModuleServer, PermissionLevel } from '@dash/contract';
import { createQueryBroker } from '../../src/core/modules/query.ts';
import { manifestFor } from './module-env.ts';

const NOW = new Date('2026-12-11T10:00:00.000Z');
const range = { from: '2026-12-01T00:00:00.000Z', to: '2026-12-31T00:00:00.000Z' };
const item = (id: string): Record<string, unknown> => ({
  id, kind: 'event', title: id, start: range.from, end: null, allDay: true, icon: null, color: null, done: null,
  createdBy: null, creatorLabel: null, href: '/x', toggleUrl: null,
});

type Answer = (ctx: { userId: string; now: Date }, args: unknown) => Promise<unknown>;
const mod = (id: string, answer?: Answer, extra: Record<string, unknown> = {}): ModuleServer =>
  ({
    manifest: manifestFor(id, { ...(answer ? { provides: ['dated.items'] } : {}), ...extra }),
    ...(answer ? { answer: { 'dated.items': answer } } : {}),
  }) as unknown as ModuleServer;
const host = {} as HostServices;

function setup(opts: { levels?: Record<string, PermissionLevel>; timeoutMs?: number; mods: ModuleServer[] }) {
  const broker = createQueryBroker({
    grants: { levelFor: (u, m) => opts.levels?.[`${u}:${m}`] ?? 'view' },
    now: () => NOW,
    ...(opts.timeoutMs === undefined ? {} : { timeoutMs: opts.timeoutMs }),
    log: { warn: () => {} },
  });
  for (const m of opts.mods) broker.register(m, host);
  return broker;
}
const cal = (): ModuleServer => mod('cal', undefined, { queries: ['dated.items'] });
const ok = (id: string): Answer => () => Promise.resolve([item(id)]);

describe('query broker', () => {
  it('merges items from all providers and tags source', async () => {
    const b = setup({ mods: [cal(), mod('a', ok('1')), mod('b', ok('2'))] });
    const r = await b.ask('cal', 'dated.items', range, 'u1');
    expect(r.items.map((i) => i.source).sort()).toEqual(['a', 'b']);
    expect(r.failed).toEqual([]);
  });

  it('passes the user and injected now to providers', async () => {
    let seen: unknown;
    const b = setup({ mods: [cal(), mod('a', (c) => ((seen = c), Promise.resolve([])))] });
    await b.ask('cal', 'dated.items', range, 'u1');
    expect(seen).toEqual({ userId: 'u1', now: NOW });
  });

  it('drops providers the user has no grant for', async () => {
    const b = setup({ levels: { 'u2:b': 'none' }, mods: [cal(), mod('a', ok('1')), mod('b', ok('2'))] });
    const r = await b.ask('cal', 'dated.items', range, 'u2');
    expect(r.items.map((i) => i.source)).toEqual(['a']);
    expect(r.failed).toEqual([]);
  });

  it('a throwing provider lands in failed', async () => {
    const b = setup({ mods: [cal(), mod('a', () => Promise.reject(new Error('boom'))), mod('b', ok('2'))] });
    const r = await b.ask('cal', 'dated.items', range, 'u1');
    expect(r.failed).toEqual(['a']);
    expect(r.items.map((i) => i.source)).toEqual(['b']);
  });

  it('a hanging provider times out', async () => {
    const b = setup({ timeoutMs: 50, mods: [cal(), mod('b', ok('2')), mod('c', () => new Promise(() => {}))] });
    const t0 = Date.now();
    const r = await b.ask('cal', 'dated.items', range, 'u1');
    expect(Date.now() - t0).toBeLessThan(200);
    expect(r.failed).toContain('c');
    expect(r.items.map((i) => i.source)).toEqual(['b']);
  });

  it('invalid result items are dropped and the provider is failed', async () => {
    const b = setup({ mods: [cal(), mod('a', () => Promise.resolve([{ id: 1 }])), mod('b', ok('2'))] });
    const r = await b.ask('cal', 'dated.items', range, 'u1');
    expect(r.failed).toEqual(['a']);
    expect(r.items.map((i) => i.source)).toEqual(['b']);
  });

  it('undeclared caller is refused', async () => {
    const b = setup({ mods: [mod('nosy', undefined), mod('a', ok('1'))] });
    await expect(b.ask('nosy', 'dated.items', range, 'u1')).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('args are validated', async () => {
    const b = setup({ mods: [cal(), mod('a', ok('1'))] });
    await expect(b.ask('cal', 'dated.items', { from: 5 } as never, 'u1')).rejects.toMatchObject({ code: 'invalid' });
  });
});
