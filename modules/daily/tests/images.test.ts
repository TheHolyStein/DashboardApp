import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { applyMigrations, createMockHost, createMockRouter } from '@dash/module-kit/testing';
import manifest from '../manifest.js';
import { blobKey, ingestImage, isRasterImage, MAX_PIXELS } from '../server/images.js';
import server, { BLOB_GRACE_MS } from '../server/index.js';
import { instance, makeArtFixture, makeImage, setup } from './helpers.js';

const URL_ = 'https://upload.wikimedia.org/x.img';
const ctl = () => new AbortController().signal;
const enc = (s: string) => Buffer.from(s);

/** A mock host with the module's tables and a spy on every blob write. */
function trackedHost() {
  const h = createMockHost(manifest);
  applyMigrations(h, server.migrations ?? []);
  const puts: string[] = [];
  const { blob } = h.store;
  const put = blob.put.bind(blob);
  blob.put = (key, data, type) => {
    puts.push(key);
    return put(key, data, type);
  };
  return { h, puts };
}

describe('image sanitising', () => {
  it('an image over the pixel limit is refused cleanly and nothing is written', async () => {
    const { h, puts } = trackedHost();
    h.respond(/.*/, { data: await makeImage('png', 1200, 1000) });
    await expect(ingestImage(h, ctl(), URL_, 1_000_000)).rejects.toMatchObject({ code: 'upstream' });
    expect(puts).toEqual([]);
    expect(h.store.db.all('SELECT hash FROM m_daily_blobs')).toEqual([]);
    expect(MAX_PIXELS).toBe(40_000_000);
    // the same image passes under the real limit
    await expect(ingestImage(h, ctl(), URL_)).resolves.toBeDefined();
  });

  it('SVG and HTML disguised as image are refused', async () => {
    const hostile: Array<[string, Buffer]> = [
      ['svg', enc('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>')],
      ['svg with xml prolog', enc('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>')],
      ['html', enc('<!doctype html><html><script>alert(1)</script></html>')],
      ['html named jpeg', enc('<html><body><img src=x onerror=alert(1)></body></html>')],
      ['empty-ish', enc('GIF')],
      ['jpeg magic but garbage', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)])],
    ];
    for (const [label, data] of hostile) {
      const { h, puts } = trackedHost();
      h.respond(/.*/, { data, headers: { 'content-type': 'image/jpeg' } });
      await expect(ingestImage(h, ctl(), URL_), label).rejects.toMatchObject({ code: 'upstream' });
      expect(puts, label).toEqual([]);
    }
  });

  it('only JPEG, PNG, WebP and GIF pass the magic-byte check', async () => {
    for (const f of ['jpeg', 'png', 'webp', 'gif'] as const) expect(isRasterImage(await makeImage(f, 20, 20)), f).toBe(true);
    expect(isRasterImage(enc('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(false);
    expect(isRasterImage(enc('RIFF....WAVEfmt '))).toBe(false);
  });

  it('a non-200 answer is refused', async () => {
    const { h } = trackedHost();
    h.respond(/.*/, { status: 404, data: await makeImage('png', 10, 10) });
    await expect(ingestImage(h, ctl(), URL_)).rejects.toMatchObject({ code: 'upstream' });
  });

  it('image re-encoded to webp ≤ 1600 px', async () => {
    for (const f of ['jpeg', 'png', 'gif', 'webp'] as const) {
      const { h } = trackedHost();
      const src = await makeImage(f, 3200, 1600);
      h.respond(/.*/, { data: src });
      const { imageHash, thumbHash } = await ingestImage(h, ctl(), URL_);
      const full = await h.store.blob.get(blobKey(imageHash));
      const thumb = await h.store.blob.get(blobKey(thumbHash));
      expect(full?.contentType).toBe('image/webp');
      const fm = await sharp(full?.data).metadata();
      expect(fm.format, f).toBe('webp');
      expect(fm.width, f).toBe(1600);
      expect(fm.height, f).toBe(800);
      const tm = await sharp(thumb?.data).metadata();
      expect(tm.format).toBe('webp');
      expect(tm.width).toBe(480);
      expect(imageHash).toMatch(/^[0-9a-f]{64}$/);
      expect(Buffer.from(full?.data ?? []).equals(src)).toBe(false);
    }
  });

  it('a small image is not enlarged and metadata is dropped', async () => {
    const { h } = trackedHost();
    const withExif = await sharp(await makeImage('jpeg', 300, 200)).withMetadata({ exif: { IFD0: { Copyright: 'secret-marker' } } }).jpeg().toBuffer();
    h.respond(/.*/, { data: withExif });
    const { imageHash } = await ingestImage(h, ctl(), URL_);
    const out = await h.store.blob.get(blobKey(imageHash));
    expect((await sharp(out?.data).metadata()).width).toBe(300);
    expect(Buffer.from(out?.data ?? []).includes('secret-marker')).toBe(false);
  });
});

describe('serving and cleanup', () => {
  it('GET /img/:hash serves the stored webp with cache headers, rejects bad hashes and never a URL', async () => {
    const { host: h, job } = await setup();
    h.respond('zenquotes.io', { status: 500, data: {} });
    await job(instance('i1'));
    const router = createMockRouter(server, h);
    const { imageHash } = await (async () => {
      const { h: hh } = trackedHost();
      hh.respond(/.*/, { data: await makeImage('png', 40, 40) });
      const r = await ingestImage(hh, ctl(), URL_);
      const b = await hh.store.blob.get(blobKey(r.imageHash));
      if (b) await h.store.blob.put(blobKey(r.imageHash), b.data, b.contentType);
      return r;
    })();
    const ok = await router.call('GET', `/img/${imageHash}`, { level: 'view' });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ contentType: 'image/webp', cacheControl: 'private, max-age=604800' });
    expect((await router.call('GET', `/img/${'0'.repeat(64)}`, { level: 'view' })).status).toBe(404);
    expect((await router.call('GET', '/img/..%2Fsecret', { level: 'view' })).status).toBe(404);
    expect((await router.call('GET', '/img/abc', { level: 'view' })).status).toBe(404);
  });

  it('snapshots carry hashes only, never a remote URL besides the plain source link', async () => {
    const { host: h, job } = await setup();
    h.respond('api.artic.edu', { data: makeArtFixture() });
    h.respond('www.artic.edu/iiif', { data: await makeImage('jpeg', 100, 100) });
    await job(instance('i1', { kind: 'art' }));
    const snap = h.pushed[0]?.data as Record<string, string>;
    expect(snap['imageHash']).toMatch(/^[0-9a-f]{64}$/);
    const { sourceUrl, ...rest } = snap;
    expect(sourceUrl).toBe('https://www.artic.edu/artworks/27992');
    expect(JSON.stringify(rest)).not.toMatch(/https?:/);
  });

  it('blobs unreferenced for 60 days are deleted, referenced ones are kept', async () => {
    const { host: h, job } = await setup();
    await h.store.blob.put(blobKey('a'.repeat(64)), new Uint8Array([1]), 'image/webp');
    h.store.db.run('INSERT INTO m_daily_blobs (hash, unref_since) VALUES (?, NULL)', ['a'.repeat(64)]);
    h.respond('zenquotes.io', { status: 500, data: {} });
    const inst = instance('i1');
    await job(inst); // marks it unreferenced now
    expect(await h.store.blob.get(blobKey('a'.repeat(64)))).toBeDefined();
    h.advance(BLOB_GRACE_MS - 86_400_000);
    await job(inst);
    expect(await h.store.blob.get(blobKey('a'.repeat(64)))).toBeDefined();
    h.advance(2 * 86_400_000);
    await job(inst);
    expect(await h.store.blob.get(blobKey('a'.repeat(64)))).toBeUndefined();
    expect(h.store.db.all('SELECT hash FROM m_daily_blobs')).toEqual([]);
  });
});
