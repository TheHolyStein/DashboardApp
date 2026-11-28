import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { BinaryResponse, DashError, type HttpOptions, type HttpResult, type ModuleInstance } from '@dash/contract';
import { runServerContractSuite, createMockHostWithSetup, createMockRouter, type MockHost } from '@dash/module-kit/testing';
import type { ItemsData, Settings, Snapshot } from '../manifest.js';
import server from '../server/index.js';

const fixture = (name: string): string => readFileSync(`${import.meta.dirname}/../fixtures/${name}`, 'utf8');
const RSS = fixture('rss2.xml');
const ATOM = fixture('atom.xml');

runServerContractSuite(server, {
  moduleDir: import.meta.dirname + '/..',
  happyHttp: (host) => host.respond(/.*/, { data: RSS }),
  viewWrites: ['POST /read'],
});

const FEED_A = 'https://a.example.com/rss.xml';
const FEED_B = 'https://b.example.org/atom.xml';

type Reply = string | Uint8Array | Error | { status: number };

/** Replaces the mock's rule list with a table the test can change between runs. */
function serve(host: MockHost, table: Map<string, Reply>): void {
  host.http.fetch = <T,>(url: string, opts?: HttpOptions): Promise<HttpResult<T>> => {
    host.requests.push({ url, ...(opts ? { opts } : {}) });
    const reply = table.get(url);
    if (reply === undefined) return Promise.reject(new DashError('upstream', `no mock for ${url}`));
    if (reply instanceof Error) return Promise.reject(reply);
    if (typeof reply === 'object' && 'status' in reply) return Promise.resolve({ status: reply.status, headers: {}, data: new Uint8Array() as T, fromCache: false });
    const data = typeof reply === 'string' ? new TextEncoder().encode(reply) : reply;
    return Promise.resolve({ status: 200, headers: {}, data: data as T, fromCache: false });
  };
}

const settings = (over: Partial<Settings> = {}): Settings => ({
  feeds: [
    { url: FEED_A, title: '' },
    { url: FEED_B, title: 'Atom feed' },
  ],
  count: 8,
  showImages: false,
  showSummary: true,
  ...over,
});

async function setup(over: Partial<Settings> = {}, table = new Map<string, Reply>()) {
  const instance: ModuleInstance = { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: settings(over) };
  const host = await createMockHostWithSetup(server, { prepare: (h) => h.setInstances([instance]) });
  serve(host, table);
  const router = createMockRouter(server, host, { canView: () => true }); // a shared page: every caller sees it
  const run = (): Promise<void> => server.jobs!['fetch']!({ host, instance, signal: new AbortController().signal });
  const items = async (user = 'u1'): Promise<ItemsData> =>
    (await router.call('GET', '/items', { level: 'view', instance: 'i1', user: { id: user } })).body as ItemsData;
  const lastSnapshot = (): Snapshot => host.pushed.at(-1)?.data as Snapshot;
  return { host, router, instance, run, items, lastSnapshot, table };
}

describe('fetch job', () => {
  it('merges the feeds newest first and pushes a snapshot of plain text', async () => {
    const { run, lastSnapshot, items } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    const snap = lastSnapshot();
    if (snap.needsSetup) throw new Error('unexpected');
    expect(snap.items.map((i) => [i.title, i.feedTitle, i.read])).toEqual([
      ['Atom one', 'Atom feed', false],
      ['First story', 'Example & Co News', false],
      ['Atom two', 'Atom feed', false],
      ['Second story', 'Example & Co News', false],
      ['Third story', 'Example & Co News', false],
    ]);
    expect((await items()).items).toHaveLength(5);
  });

  it('one failing feed of two keeps the other\'s items', async () => {
    const t = new Map<string, Reply>([[FEED_A, RSS], [FEED_B, ATOM]]);
    const { run, lastSnapshot, items } = await setup({}, t);
    await run();
    t.set(FEED_B, new DashError('upstream', 'connection reset'));
    t.set(FEED_A, RSS.replace('First story', 'First story (edited)'));
    await run();
    const snap = lastSnapshot();
    if (snap.needsSetup) throw new Error('unexpected');
    const titles = snap.items.map((i) => i.title);
    expect(titles).toContain('Atom one');
    expect(titles).toContain('Atom two');
    expect(titles).toContain('First story (edited)');
    const data = await items();
    expect(data.feeds).toEqual([
      { url: FEED_A, title: '', error: false },
      { url: FEED_B, title: 'Atom feed', error: true },
    ]);
  });

  it('a non-200 answer and an HTML page count as a failed feed; all failed throws upstream and pushes nothing', async () => {
    const t = new Map<string, Reply>([[FEED_A, { status: 503 }], [FEED_B, '<html>nope</html>']]);
    const { run, host, items } = await setup({}, t);
    await expect(run()).rejects.toMatchObject({ code: 'upstream' });
    expect(host.pushed).toHaveLength(0);
    expect((await items()).feeds.every((f) => f.error)).toBe(true);
  });

  it('asks host.http with the publicUrl rule and bounded sizes', async () => {
    const { run, host } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    for (const r of host.requests) {
      expect(r.opts).toMatchObject({ rule: 'publicUrl', maxBytes: 3_000_000, ttlSec: 900, as: 'buffer' });
    }
  });

  it('hostile feed: stored and pushed data is inert and capped at 200 items', async () => {
    const t = new Map<string, Reply>([[FEED_A, fixture('hostile.xml')]]);
    const { run, host, items } = await setup({ feeds: [{ url: FEED_A, title: '' }], count: 30 }, t);
    await run();
    const rows = host.store.db.all<Record<string, string | null>>('SELECT * FROM m_rss_items');
    expect(rows).toHaveLength(200);
    const blob = JSON.stringify([rows, host.pushed, (await items()).items]);
    for (const bad of ['<', '>', 'javascript:', 'onerror', 'onclick', 'steal']) expect(blob).not.toContain(bad);
  });

  it('a feed removed from the settings loses its items on the next run', async () => {
    const t = new Map<string, Reply>([[FEED_A, RSS], [FEED_B, ATOM]]);
    const { run, host, instance, items } = await setup({}, t);
    await run();
    const updated: ModuleInstance = { ...instance, settings: settings({ feeds: [{ url: FEED_A, title: '' }] }) };
    await server.onInstanceChange!('updated', updated, host);
    expect((await items()).items.map((i) => i.feedTitle)).not.toContain('Atom feed');
  });

  it('no feeds configured pushes needsSetup', async () => {
    const { run, lastSnapshot } = await setup({ feeds: [] });
    await run();
    expect(lastSnapshot()).toMatchObject({ needsSetup: true, rev: 1 });
  });
});

describe('images', () => {
  const png = (): Promise<Uint8Array> => sharp({ create: { width: 2000, height: 1000, channels: 3, background: '#336699' } }).png().toBuffer();
  const feedWithImage = (url: string): string => RSS.replace('https://news.example.com/img/1.jpg', url);

  it('re-encodes to WebP at 1600 px and 480 px thumb, serves it from /img/:hash, never exposes the remote URL', async () => {
    const t = new Map<string, Reply>([[FEED_A, feedWithImage('https://img.example.com/1.png')], ['https://img.example.com/1.png', await png()]]);
    const { run, host, router, lastSnapshot, items } = await setup({ feeds: [{ url: FEED_A, title: '' }], showImages: true }, t);
    await run();
    const snap = lastSnapshot();
    if (snap.needsSetup) throw new Error('unexpected');
    const first = snap.items.find((i) => i.title === 'First story');
    expect(first?.imageHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify([host.pushed, await items()])).not.toContain('img.example.com');
    const imgRequest = host.requests.find((r) => r.url.endsWith('1.png'));
    expect(imgRequest?.opts).toMatchObject({ as: 'buffer', maxBytes: 8_000_000, rule: 'publicUrl' });

    const full = await router.call('GET', `/img/${first!.imageHash}`, { level: 'view' });
    expect(full.status).toBe(200);
    const body = full.body as BinaryResponse;
    expect(body).toBeInstanceOf(BinaryResponse);
    expect(body.contentType).toBe('image/webp');
    expect(body.cacheControl).toBe('private, max-age=604800');
    expect((await sharp(body.data).metadata()).format).toBe('webp');
    expect((await sharp(body.data).metadata()).width).toBe(1600);
    const thumb = await router.call('GET', `/img/${first!.imageHash}`, { level: 'view', query: { thumb: '1' } });
    expect((await sharp((thumb.body as BinaryResponse).data).metadata()).width).toBe(480);
  });

  it('refuses SVG and non-images, and shows nothing when showImages is off', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>1</script></svg>';
    const t = new Map<string, Reply>([[FEED_A, feedWithImage('https://img.example.com/a.svg')], ['https://img.example.com/a.svg', svg]]);
    const on = await setup({ feeds: [{ url: FEED_A, title: '' }], showImages: true }, t);
    await on.run();
    const snap = on.lastSnapshot();
    if (snap.needsSetup) throw new Error('unexpected');
    expect(snap.items.every((i) => i.imageHash === null)).toBe(true);
    expect(on.host.store.db.all('SELECT hash FROM m_rss_img')).toHaveLength(0);

    const t2 = new Map<string, Reply>([[FEED_A, feedWithImage('https://img.example.com/1.png')], ['https://img.example.com/1.png', await png()]]);
    const off = await setup({ feeds: [{ url: FEED_A, title: '' }], showImages: false }, t2);
    await off.run();
    expect(off.host.requests.some((r) => r.url.includes('img.example.com'))).toBe(false);
  });

  it('a bad hash is 404 and a hash without a blob is 404', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/img/../etc', { level: 'view' })).status).toBe(404);
    expect((await router.call('GET', `/img/${'a'.repeat(64)}`, { level: 'view' })).status).toBe(404);
    expect((await router.call('GET', '/img/NOTAHASH', { level: 'view' })).status).toBe(404);
  });

  it('the image is tracked before its blobs are written, so a failed write leaves no orphan', async () => {
    const t = new Map<string, Reply>([[FEED_A, feedWithImage('https://img.example.com/1.png')], ['https://img.example.com/1.png', await png()]]);
    const { run, host } = await setup({ feeds: [{ url: FEED_A, title: '' }], showImages: true }, t);
    const put = host.store.blob.put.bind(host.store.blob);
    let writes = 0;
    host.store.blob.put = async (key, data, type) => {
      await put(key, data, type);
      if (++writes === 1) throw new Error('aborted between the two blobs');
    };
    await run();
    const tracked = host.store.db.all<{ hash: string }>('SELECT hash FROM m_rss_img');
    expect(tracked).toHaveLength(1);
    expect(await host.store.blob.get(`img:${tracked[0]!.hash}`)).toBeDefined(); // the blob that was written is tracked
  });

  it('blobs not referenced for 60 days are deleted by the job, referenced ones are kept', async () => {
    const t = new Map<string, Reply>([[FEED_A, feedWithImage('https://img.example.com/1.png')], ['https://img.example.com/1.png', await png()]]);
    const { run, host } = await setup({ feeds: [{ url: FEED_A, title: '' }], showImages: true }, t);
    await run();
    const stale = 'b'.repeat(64);
    await host.store.blob.put(`img:${stale}`, new Uint8Array([1]), 'image/webp');
    await host.store.blob.put(`thumb:${stale}`, new Uint8Array([1]), 'image/webp');
    host.store.db.run('INSERT INTO m_rss_img (hash, used_at) VALUES (?, ?)', [stale, '2026-01-01T00:00:00.000Z']);
    host.advance(61 * 86_400_000);
    await run();
    expect(await host.store.blob.get(`img:${stale}`)).toBeUndefined();
    expect(await host.store.blob.get(`thumb:${stale}`)).toBeUndefined();
    const kept = host.store.db.all<{ hash: string }>('SELECT hash FROM m_rss_img');
    expect(kept).toHaveLength(1);
    expect(await host.store.blob.get(`img:${kept[0]!.hash}`)).toBeDefined();
  });
});

describe('routes', () => {
  it('read state is per user', async () => {
    const { run, router, items, lastSnapshot } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    const ids = (await items()).items.slice(0, 2).map((i) => i.id);
    const res = await router.call('POST', '/read', { level: 'view', instance: 'i1', user: { id: 'u2' }, body: { ids } });
    expect(res.status).toBe(200);
    expect((await items('u2')).items.filter((i) => i.read).map((i) => i.id)).toEqual(ids);
    expect((await items('u1')).items.some((i) => i.read)).toBe(false);
    // the snapshot carries the owner's (u1) state: unchanged
    const snap = lastSnapshot();
    if (snap.needsSetup) throw new Error('unexpected');
    expect(snap.items.some((i) => i.read)).toBe(false);

    await router.call('POST', '/read', { level: 'view', instance: 'i1', user: { id: 'u1' }, body: { ids: [ids[0]!] } });
    const after = lastSnapshot();
    if (after.needsSetup) throw new Error('unexpected');
    expect(after.items.filter((i) => i.read).map((i) => i.id)).toEqual([ids[0]]);
  });

  it('snapshots and responses carry {epoch, rev}; rev is per owner, rises on change only, and a new boot has a new epoch', async () => {
    const { run, router, items, host, lastSnapshot } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    const s1 = lastSnapshot();
    expect(s1.epoch).toMatch(/^[0-9a-f-]{36}$/);
    expect(s1.rev).toBe(1);
    await run(); // nothing changed: no new push, no new revision
    expect(host.pushed).toHaveLength(1);
    const id = (await items()).items[0]!.id;
    const read = await router.call('POST', '/read', { level: 'view', instance: 'i1', user: { id: 'u2' }, body: { ids: [id] } });
    expect(read.body).toMatchObject({ epoch: s1.epoch, rev: 1 }); // u2's own counter
    expect(lastSnapshot().rev).toBe(1); // the owner's snapshot is unaffected
    await router.call('POST', '/read', { level: 'view', instance: 'i1', user: { id: 'u1' }, body: { ids: [id] } });
    expect(lastSnapshot().rev).toBe(2);
    expect(((await items('u1')) as { rev: number }).rev).toBe(2);
  });

  it('a new boot gets a new epoch and continues the persisted revision', async () => {
    const a = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await a.run();
    const first = a.lastSnapshot();
    await new Promise((r) => setTimeout(r, 2));
    a.host.advance(5);
    await server.setup!(a.host); // a restart on the same store
    await a.run();
    const second = a.lastSnapshot();
    expect(second.epoch).not.toBe(first.epoch);
    expect(second.rev).toBeGreaterThanOrEqual(first.rev);
  });

  it('read ignores unknown ids, rejects malformed ones, and old marks are pruned after 60 days', async () => {
    const { run, router, host, items } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    await router.call('POST', '/read', { level: 'view', instance: 'i1', body: { ids: ['c'.repeat(64)] } });
    expect(host.store.db.all('SELECT * FROM m_rss_read')).toHaveLength(0);
    expect((await router.call('POST', '/read', { level: 'view', instance: 'i1', body: { ids: ['x'] } })).status).toBe(422);
    const [first] = (await items()).items;
    await router.call('POST', '/read', { level: 'view', instance: 'i1', body: { ids: [first!.id] } });
    host.advance(61 * 86_400_000);
    await run();
    expect(host.store.db.all('SELECT * FROM m_rss_read')).toHaveLength(0);
  });

  it('later publishes item.readLater with the link, source and user', async () => {
    const { run, router, host, items } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    const first = (await items()).items.find((i) => i.title === 'First story')!;
    const res = await router.call('POST', '/later', { level: 'edit', instance: 'i1', body: { id: first.id } });
    expect(res.status).toBe(200);
    expect(host.published).toEqual([
      { name: 'item.readLater', payload: { title: 'First story', url: 'https://news.example.com/a/1', source: 'Example & Co News', userId: 'u1' } },
    ]);
  });

  it('later fails for an unknown item and for an item without a link', async () => {
    const { run, router, items, host } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    expect((await router.call('POST', '/later', { level: 'edit', instance: 'i1', body: { id: 'd'.repeat(64) } })).status).toBe(404);
    const noLink = (await items()).items.find((i) => i.link === null)!;
    expect((await router.call('POST', '/later', { level: 'edit', instance: 'i1', body: { id: noLink.id } })).status).toBe(422);
    expect(host.published).toHaveLength(0);
  });

  it('test answers the feed title and count, or ok:false', async () => {
    const t = new Map<string, Reply>([['https://t.example.com/feed', RSS], ['https://t.example.com/bad', '<html></html>']]);
    const { router } = await setup({}, t);
    const good = await router.call('POST', '/test', { level: 'edit', body: { url: 'https://t.example.com/feed' } });
    expect(good.body).toEqual({ ok: true, title: 'Example & Co News', count: 3 });
    const bad = await router.call('POST', '/test', { level: 'edit', body: { url: 'https://t.example.com/bad' } });
    expect(bad.body).toEqual({ ok: false, title: '', count: 0 });
    expect((await router.call('POST', '/test', { level: 'edit', body: { url: 'ftp://t.example.com/x' } })).status).toBe(422);
    expect((await router.call('POST', '/test', { level: 'edit', body: { url: 'file:///etc/passwd' } })).status).toBe(422);
  });

  it('items needs a visible instance', async () => {
    const { router } = await setup();
    expect((await router.call('GET', '/items', { level: 'view', instance: 'nope' })).status).toBe(404);
  });

  it('removing an instance deletes its data', async () => {
    const { run, host, instance } = await setup({}, new Map([[FEED_A, RSS], [FEED_B, ATOM]]));
    await run();
    await server.onInstanceChange!('removed', instance, host);
    expect(host.store.db.all('SELECT * FROM m_rss_items')).toHaveLength(0);
  });
});
