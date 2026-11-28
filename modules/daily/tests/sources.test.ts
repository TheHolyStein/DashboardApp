import { describe, expect, it } from 'vitest';
import { applyMigrations, createMockHost, createMockRouter, loadFixture } from '@dash/module-kit/testing';
import manifest from '../manifest.js';
import quotes from '../server/quotes.json' with { type: 'json' };
import { artSource } from '../server/sources/art.js';
import { photoSource } from '../server/sources/photo.js';
import { bundledQuote, quoteSource } from '../server/sources/quote.js';
import { plainText } from '../server/text.js';
import { dir, instance, respondImages, setup } from './helpers.js';
import server from '../server/index.js';

const host = () => {
  const h = createMockHost(manifest);
  applyMigrations(h, server.migrations ?? []);
  return h;
};

describe('quote source', () => {
  it('quote source maps fixture', async () => {
    const h = host();
    h.respond('zenquotes.io/api/today', { data: loadFixture(dir, 'quote') });
    expect(await quoteSource.pick(h, '2026-11-28')).toEqual({
      kind: 'quote',
      text: 'Fall seven times, stand up eight.',
      author: 'Japanese proverb',
      date: '2026-11-28',
    });
  });

  it('quote upstream failure falls back to bundled quote deterministically', async () => {
    const h = host();
    h.respond(/.*/, { status: 500, data: {} });
    const a = await quoteSource.pick(h, '2026-11-28');
    const b = await quoteSource.pick(h, '2026-11-28');
    const next = await quoteSource.pick(h, '2026-11-29');
    expect(a).toEqual(b);
    expect(a).toEqual(bundledQuote('2026-11-28'));
    expect(next.text).not.toBe(a.text);
    expect(quotes.some((q) => q.text === a.text && q.author === a.author)).toBe(true);
  });

  it('a rate-limit notice from ZenQuotes counts as a failure', async () => {
    const h = host();
    h.respond(/.*/, { data: [{ q: 'Too many requests. Obtain an auth key for unlimited access.', a: 'zenquotes.io' }] });
    expect((await quoteSource.pick(h, '2026-11-28')).text).toBe(bundledQuote('2026-11-28').text);
  });

  it('ships 300 distinct bundled quotes, each with an author and a source', () => {
    expect(quotes).toHaveLength(300);
    expect(new Set(quotes.map((q) => q.text)).size).toBe(300);
    for (const q of quotes) {
      expect(q.author.length).toBeGreaterThan(0);
      expect(q.source.length).toBeGreaterThan(0);
    }
  });
});

describe('photo and art sources', () => {
  it('photo/art sources map fixtures to title, credit, image URL', async () => {
    const h = host();
    h.respond('api.wikimedia.org', { data: loadFixture(dir, 'photo') });
    await respondImages(h);
    const photo = await photoSource.pick(h, '2026-11-28');
    expect(h.requests[0]?.url).toBe('https://api.wikimedia.org/feed/v1/wikipedia/en/featured/2026/11/28');
    expect(h.requests[1]?.url).toBe('https://upload.wikimedia.org/wikipedia/commons/a/ab/Lighthouse_at_dusk.jpg');
    expect(photo).toMatchObject({
      kind: 'photo',
      title: 'A lighthouse on a rocky coast at dusk',
      credit: 'Jane Example / Own work',
      sourceUrl: 'https://commons.wikimedia.org/wiki/File:Lighthouse_at_dusk.jpg',
      date: '2026-11-28',
    });
    expect(photo.imageHash).toMatch(/^[0-9a-f]{64}$/);

    const a = host();
    a.respond('api.artic.edu', { data: loadFixture(dir, 'art') });
    await respondImages(a);
    const art = await artSource.pick(a, '2026-11-28');
    expect(a.requests.at(-1)?.url).toBe('https://www.artic.edu/iiif/2/2d484387-2509-5e8e-2c43-22f9981972eb/full/1686,/0/default.jpg');
    expect(art).toMatchObject({
      kind: 'art',
      title: 'A Sunday on La Grande Jatte',
      credit: 'Georges Seurat French, 1859-1891, 1884-86, Helen Birch Bartlett Memorial Collection',
      sourceUrl: 'https://www.artic.edu/artworks/27992',
    });
  });

  it('art picks the same index for the same date and a different one for the next', async () => {
    const from = async (date: string): Promise<number> => {
      const h = host();
      h.respond('api.artic.edu', { data: loadFixture(dir, 'art') });
      await respondImages(h);
      await artSource.pick(h, date);
      return (JSON.parse(String(h.requests[1]?.opts?.body)) as { from: number }).from;
    };
    expect(await from('2026-11-28')).toBe(await from('2026-11-28'));
    expect(await from('2026-11-28')).not.toBe(await from('2026-11-29'));
  });

  it('the photo source refuses an image URL that is not on upload.wikimedia.org', async () => {
    const h = host();
    const feed = loadFixture<{ image: { image: { source: string }; thumbnail: { source: string } } }>(dir, 'photo');
    feed.image.image.source = 'https://evil.example/x.jpg';
    feed.image.thumbnail.source = 'http://upload.wikimedia.org/x.jpg';
    h.respond('api.wikimedia.org', { data: feed });
    await expect(photoSource.pick(h, '2026-11-28')).rejects.toMatchObject({ code: 'upstream' });
    expect(h.requests).toHaveLength(1);
  });

  it('credit with HTML is stripped', async () => {
    const h = host();
    const feed = loadFixture<{ image: { artist: { text?: string; html: string }; credit: { text?: string; html: string } } }>(dir, 'photo');
    feed.image.artist = { html: '<a href="javascript:alert(1)" onclick="x()">Mallory</a><script>alert(1)</script><img src=x onerror=alert(1)>' };
    feed.image.credit = { text: '&lt;b&gt;Own&lt;/b&gt; &amp; work &lt;script&gt;alert(2)&lt;/script&gt;', html: '' };
    h.respond('api.wikimedia.org', { data: feed });
    await respondImages(h);
    const photo = await photoSource.pick(h, '2026-11-28');
    expect(photo.credit).toBe('Mallory / Own & work');
    expect(photo.credit).not.toMatch(/[<>]|alert|script|onerror/);
  });

  it('plainText strips tags, decodes entities once and drops control characters', () => {
    expect(plainText('<p>Hi&nbsp;<b>there</b>\u0000‮ &lt;i&gt;</p>')).toBe('Hi there');
    expect(plainText('a<script>x()</script>b')).toBe('a b');
    expect(plainText('x'.repeat(500), 10)).toHaveLength(10);
    expect(plainText(42)).toBe('');
  });
});

describe('pick job', () => {
  it('second run on same date makes no request', async () => {
    const { host: h, job } = await setup();
    const inst = instance('i1', { kind: 'photo' });
    h.respond('api.wikimedia.org', { data: loadFixture(dir, 'photo') });
    await respondImages(h);
    await job(inst);
    const requests = h.requests.length;
    expect(requests).toBeGreaterThan(0);
    expect(h.pushed).toHaveLength(1);
    await job(inst);
    await job(instance('i2', { kind: 'photo' }));
    expect(h.requests).toHaveLength(requests);
    expect(h.pushed.map((p) => p.instanceId)).toEqual(['i1', 'i2']);
  });

  it('the item date is the owner’s local date, not UTC', async () => {
    const late = new Date('2026-11-28T23:30:00.000Z'); // already the 29th in Berlin
    const { host: h, job } = await setup({ now: late });
    h.setUsers([{ id: 'u1', name: 'Dana', handle: 'dani', role: 'member', timeZone: 'Europe/Berlin' }]);
    h.respond(/.*/, { status: 500, data: {} });
    await job(instance('i1'));
    expect((h.pushed.at(-1)?.data as { date: string }).date).toBe('2026-11-29');
  });

  it('an unknown owner falls back to the first admin’s zone, then to UTC', async () => {
    const late = new Date('2026-11-28T23:30:00.000Z');
    const { host: h, job } = await setup({ now: late });
    h.respond(/.*/, { status: 500, data: {} });
    h.setUsers([{ id: 'u9', name: 'Admin', handle: 'adm', role: 'admin', timeZone: 'Europe/Berlin' }]);
    await job(instance('i1'));
    expect((h.pushed.at(-1)?.data as { date: string }).date).toBe('2026-11-29');
    h.setUsers([]);
    await job(instance('i2', { kind: 'quote' }));
    expect((h.pushed.at(-1)?.data as { date: string }).date).toBe('2026-11-28');
  });

  it('a new date picks a new item and history keeps 30 per kind', async () => {
    const { host: h, job } = await setup();
    const inst = instance('i1');
    h.respond(/.*/, { status: 500, data: {} }); // bundled fallback every day
    for (let i = 0; i < 33; i++) {
      await job(inst);
      h.advance(86_400_000);
    }
    const router = createMockRouter(server, h);
    const res = await router.call('GET', '/history', { level: 'view', query: { kind: 'quote' } });
    const items = res.body as Array<{ date: string }>;
    expect(items).toHaveLength(30);
    expect(items[0]?.date).toBe('2026-12-30');
    expect((await router.call('GET', '/history', { level: 'view', query: { kind: 'art' } })).body).toEqual([]);
    expect((await router.call('GET', '/history', { level: 'view', query: { kind: 'x' } })).status).toBe(422);
  });

  it('an image failure stores nothing', async () => {
    const { host: h, job } = await setup();
    const inst = instance('i1', { kind: 'art' });
    h.respond('api.artic.edu', { data: loadFixture(dir, 'art') });
    h.respond('www.artic.edu/iiif', { status: 503, data: 'nope' });
    await expect(job(inst)).rejects.toMatchObject({ code: 'upstream' });
    expect(h.pushed).toHaveLength(0);
    expect(h.store.db.all('SELECT id FROM m_daily_items')).toEqual([]);
  });
});
