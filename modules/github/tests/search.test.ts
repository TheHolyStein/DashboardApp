import { describe, expect, it } from 'vitest';
import { DashError } from '@dash/contract';
import { createMockHostWithSetup, createMockRouter, loadFixture, type MockHost } from '@dash/module-kit/testing';
import server from '../server/index.js';
import { buildQuery, readmeToText } from '../server/search.js';
import { settings, type Settings } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
const search = loadFixture<unknown>(moduleDir, 'search');
const readme = loadFixture<{ markdown: string }>(moduleDir, 'readme');
const S = (o: Partial<Settings> = {}): Settings => ({ ...settings.parse({}), ...o });

describe('buildQuery', () => {
  it('buildQuery for settings combinations', () => {
    expect(buildQuery(S({ languages: ['rust'], topics: ['cli'] }), '2026-11-12')).toBe('created:>2026-10-12 stars:>=50 language:rust topic:cli');
    expect(buildQuery(S(), '2026-11-12')).toBe('created:>2026-10-12 stars:>=50');
    expect(buildQuery(S({ window: 'week', minStars: 0 }), '2026-11-12')).toBe('created:>2026-11-05 stars:>=0');
    expect(buildQuery(S({ window: 'year', languages: ['C++', 'Jupyter Notebook'] }), '2026-11-12')).toBe(
      'created:>2025-11-12 stars:>=50 language:"C++" language:"Jupyter Notebook"',
    );
    expect(buildQuery(S(), '2026-03-31')).toBe('created:>2026-02-28 stars:>=50');
  });
});

const NOW = new Date('2026-11-12T10:00:00.000Z');
const INSTANCE = { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: {} };

async function setup(now = NOW): Promise<MockHost> {
  const host = await createMockHostWithSetup(server, { now });
  host.setInstances([INSTANCE]);
  host.respond('/search/repositories', { data: search });
  host.respond('/readme', { data: readme.markdown });
  return host;
}
const pick = async (host: MockHost): Promise<void> => {
  const job = server.jobs?.['pick'];
  if (!job) throw new Error('no pick job');
  await job({ host, instance: INSTANCE, signal: new AbortController().signal });
};

describe('pick job', () => {
  it('pushes the highest-starred valid repo with sanitised text and our own url', async () => {
    const host = await setup();
    await pick(host);
    expect(host.pushed).toEqual([
      {
        instanceId: 'i1',
        data: {
          fullName: 'acme/hot-cli',
          description: 'A blazing fast CLI',
          stars: 900,
          language: 'Rust',
          topics: ['cli', 'rust'],
          url: 'https://github.com/acme/hot-cli',
          date: '2026-11-12',
        },
      },
    ]);
    expect(host.requests[0]?.url).toContain('sort=stars&order=desc&per_page=30');
    expect(host.requests[0]?.opts?.headers?.['Authorization']).toBeUndefined();
  });

  it('keeps one repo per local date', async () => {
    const host = await setup();
    await pick(host);
    host.advance(3_600_000);
    await pick(host);
    expect(host.pushed).toHaveLength(1);
    expect(host.requests.filter((r) => r.url.includes('/search/')).length).toBe(1);
  });

  it('skips repos seen in the last 60 days', async () => {
    const host = await setup();
    await pick(host);
    host.setNow(new Date('2026-11-13T10:00:00.000Z'));
    await pick(host);
    expect((host.pushed[1]?.data as { fullName: string }).fullName).toBe('acme/second');
    // 61 days after the first pick, the first repo is eligible again
    host.setNow(new Date('2027-01-13T10:00:00.000Z'));
    await pick(host);
    expect((host.pushed[2]?.data as { fullName: string }).fullName).toBe('acme/hot-cli');
  });

  it('rate-limited response keeps previous snapshot', async () => {
    const host = await createMockHostWithSetup(server, { now: NOW });
    host.respond(/stars%3A%3E%3D99/, { status: 403, data: { message: 'API rate limit exceeded' } }); // matched first: day 2 uses minStars 99
    host.respond('/search/repositories', { data: search });
    host.respond('/readme', { data: readme.markdown });
    host.setInstances([INSTANCE]);
    await pick(host);
    expect(host.pushed).toHaveLength(1);
    host.setNow(new Date('2026-11-13T10:00:00.000Z'));
    const limited = { ...INSTANCE, settings: { minStars: 99 } };
    host.setInstances([limited]);
    const job = server.jobs?.['pick'];
    await expect(job?.({ host, instance: limited, signal: new AbortController().signal })).rejects.toBeInstanceOf(DashError);
    expect(host.pushed).toHaveLength(1);
    const router = createMockRouter(server, host);
    const h = await router.call('GET', '/history', { level: 'view', instance: 'i1' });
    expect((h.body as { items: unknown[] }).items).toHaveLength(1);
  });

  it('sends the token only when set, from host.secrets', async () => {
    const host = await setup();
    await host.secrets.set('token', 'ghp_secret');
    await pick(host);
    expect(host.requests[0]?.opts?.headers?.['Authorization']).toBe('Bearer ghp_secret');
    expect(JSON.stringify(host.pushed)).not.toContain('ghp_secret');
  });
});

describe('readme', () => {
  it('README markdown reduced to plain text without tags', () => {
    const text = readmeToText(readme.markdown);
    expect(text).not.toMatch(/[<>]/);
    expect(text).not.toContain('alert(1)');
    expect(text).not.toContain('](');
    expect(text).not.toContain('**');
    expect(text).toContain('Hot CLI');
    expect(text).toContain('A fast tool, see the docs.');
    expect(readmeToText('x'.repeat(5000))).toHaveLength(1500);
  });

  it('GET /readme serves the stored plain text, GET /history lists picks, POST /later publishes', async () => {
    const host = await setup();
    host.setInstances([INSTANCE]);
    await pick(host);
    const router = createMockRouter(server, host);
    const r = await router.call('GET', '/readme', { level: 'view', instance: 'i1' });
    expect((r.body as { text: string }).text).toContain('A fast tool');
    expect((r.body as { text: string }).text).not.toMatch(/[<>]/);
    const h = await router.call('GET', '/history', { level: 'view', instance: 'i1' });
    expect(h.body).toEqual({ items: [{ date: '2026-11-12', fullName: 'acme/hot-cli', url: 'https://github.com/acme/hot-cli' }] });
    expect((await router.call('POST', '/later', { level: 'view', instance: 'i1' })).status).toBe(403);
    expect((await router.call('POST', '/later', { level: 'edit', instance: 'i1' })).status).toBe(200);
    expect(host.published).toEqual([
      { name: 'item.readLater', payload: { title: 'acme/hot-cli', url: 'https://github.com/acme/hot-cli', source: 'GitHub', userId: 'u1' } },
    ]);
  });
});
