import path from 'node:path';
import { describe, expect, test } from 'vitest';
import type { ModuleServer } from '@dash/contract';
import { defineManifest, defineServer } from '../src/index.js';
import { createMockHost, serverContractCases, type ServerSuiteOptions } from '../src/testing.js';
import { goodHappyHttp, goodServer } from './sample-module/good/server.js';
import { goodManifest } from './sample-module/good/manifest.js';

const range = { from: '2026-01-01T00:00:00.000Z', to: '2026-01-08T00:00:00.000Z' };
const dated = (id: string) => ({
  id, kind: 'k', title: 't', start: range.from, end: null, allDay: false, icon: null, color: null, done: null,
  createdBy: null, creatorLabel: null, href: '/x', toggleUrl: null,
});

describe('mock host query', () => {
  test('returns provider items stamped source mock and records the call', async () => {
    const host = createMockHost(goodManifest, { providers: { 'dated.items': () => Promise.resolve([dated('a')]) } });
    const out = await host.query('dated.items', range, { as: 'u1' });
    expect(out.items).toEqual([{ ...dated('a'), source: 'mock' }]);
    expect(out.failed).toEqual([]);
    expect(host.queried).toEqual([{ name: 'dated.items', args: range, as: 'u1' }]);
  });

  test('no provider answers nothing; a throwing provider is listed in failed', async () => {
    expect(await createMockHost(goodManifest).query('shopping.needs', range, { as: 'u1' })).toEqual({ items: [], failed: [] });
    const host = createMockHost(goodManifest, { providers: { 'dated.items': () => Promise.reject(new Error('x')) } });
    expect(await host.query('dated.items', range, { as: 'u1' })).toEqual({ items: [], failed: ['mock'] });
  });
});

const manifest = defineManifest({ ...goodManifest, provides: ['dated.items'] });
const opts: ServerSuiteOptions = { moduleDir: path.join(import.meta.dirname, 'sample-module', 'good'), happyHttp: goodHappyHttp, viewWrites: ['POST /read'] };

async function failedCases(server: ModuleServer, o: ServerSuiteOptions = opts): Promise<string[]> {
  const failed: string[] = [];
  for (const c of serverContractCases(server, o)) {
    try {
      await c.run();
    } catch {
      failed.push(c.name);
    }
  }
  return failed;
}

const withAnswer = (answer: (userId: string) => unknown[]): ModuleServer =>
  defineServer({ ...goodServer, manifest, answer: { 'dated.items': (ctx) => Promise.resolve(answer(ctx.userId) as ReturnType<typeof dated>[]) } });

describe('query suite cases', () => {
  test('valid answers pass', async () => {
    expect(await failedCases(withAnswer(() => [dated('a')]))).toEqual([]);
  });

  test('items failing the result schema fail the case', async () => {
    expect(await failedCases(withAnswer(() => [{ id: 1 }]))).toEqual(['answers validate against the query result schema']);
  });

  test('a provided query without a handler fails', async () => {
    expect(await failedCases({ ...goodServer, manifest })).toContain('answers validate against the query result schema');
  });

  test('privacy case passes when the other user gets none of the owner items', async () => {
    const server = withAnswer((u) => (u === 'owner' ? [dated('private')] : []));
    const queryPrivacy = { seed: () => Promise.resolve(), owner: 'owner', other: 'other' };
    expect(await failedCases(server, { ...opts, queryPrivacy })).toEqual([]);
  });

  test('privacy case tells pantry items apart by name (no shared "undefined" id)', async () => {
    const pantry = (name: string) => ({ name, qty: null, unit: null });
    const pantryManifest = defineManifest({ ...goodManifest, provides: ['pantry.stock'] });
    const mk = (answer: (u: string) => unknown[]): ModuleServer =>
      defineServer({ ...goodServer, manifest: pantryManifest, answer: { 'pantry.stock': (ctx) => Promise.resolve(answer(ctx.userId) as ReturnType<typeof pantry>[]) } });
    const queryPrivacy = { seed: () => Promise.resolve(), owner: 'owner', other: 'other' };
    expect(await failedCases(mk((u) => [pantry(u === 'owner' ? 'milk' : 'eggs')]), { ...opts, queryPrivacy })).toEqual([]);
    expect(await failedCases(mk(() => [pantry('milk')]), { ...opts, queryPrivacy })).toEqual(["answers do not leak another user's private items"]);
  });

  test('privacy case fails when the other user receives the owner items', async () => {
    const server = withAnswer(() => [dated('private')]);
    const queryPrivacy = { seed: () => Promise.resolve(), owner: 'owner', other: 'other' };
    expect(await failedCases(server, { ...opts, queryPrivacy })).toEqual(["answers do not leak another user's private items"]);
  });
});
