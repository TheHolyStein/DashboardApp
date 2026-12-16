import { describe, expect, it } from 'vitest';
import { createMockHostWithSetup, createMockRouter, loadFixture, type MockHost, type MockRouter } from '@dash/module-kit/testing';
import { DashError, type ModuleInstance } from '@dash/contract';
import server from '../server/index.js';
import type { Lookup, Overview, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
const INSTANCE: ModuleInstance = { id: 'i1', ownerId: 'u1', pageId: 'p1', settings: { goal: 2 } };

async function setup(now = '2026-12-12T10:00:00Z'): Promise<{ host: MockHost; router: MockRouter }> {
  const host = await createMockHostWithSetup(server, {
    now: new Date(now),
    prepare: (h) => {
      h.setUsers([
        { id: 'u1', name: 'Dana', handle: 'dana', timeZone: 'Europe/Berlin' },
        { id: 'u2', name: 'Eli', handle: 'eli', timeZone: 'UTC' },
      ]);
      h.setInstances([INSTANCE]);
    },
  });
  return { host, router: createMockRouter(server, host) };
}

const add = async (router: MockRouter, body: Record<string, unknown>, user = 'u1'): Promise<Overview> => {
  const res = await router.call('POST', '/books', { level: 'edit', user: { id: user }, body: { title: 'Dune', totalPages: 100, ...body } });
  expect(res.status).toBe(200);
  return res.body as Overview;
};
const lastSnapshot = (host: MockHost): Snapshot => host.pushed.at(-1)?.data as Snapshot;

describe('books and sessions', () => {
  it('adds a book, pushes a snapshot with goal from instance settings', async () => {
    const { host, router } = await setup();
    const o = await add(router, { status: 'reading' });
    expect(o.books[0]).toMatchObject({ title: 'Dune', status: 'reading', currentPage: 0, startedOn: '2026-12-12' });
    expect(o.goal).toBe(12); // no instance header on the call: default goal
    expect(lastSnapshot(host)).toMatchObject({ goal: 2, finishedThisYear: 0, reading: [{ title: 'Dune' }] });
    expect(host.pushed[0]).toMatchObject({ instanceId: 'i1' });
  });

  it('a session advances the page, clamps at the end and finishes the book', async () => {
    const { host, router } = await setup();
    const o = await add(router, {});
    const id = o.books[0]!.id;
    let res = await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 40 } });
    expect((res.body as Overview).books[0]).toMatchObject({ currentPage: 40, status: 'reading', startedOn: '2026-12-12' });
    expect((res.body as Overview).pagesToday).toBe(40);
    res = await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 500, date: '2026-12-11' } });
    const body = res.body as Overview;
    expect(body.books[0]).toMatchObject({ currentPage: 100, status: 'finished', finishedOn: '2026-12-11' });
    expect(body.finishedThisYear).toBe(1);
    expect(body.pagesThisYear).toBe(100);
    expect(body.days.at(-1)).toEqual({ date: '2026-12-12', pages: 40 });
    expect(body.days.at(-2)).toEqual({ date: '2026-12-11', pages: 60 });
    expect(body.days).toHaveLength(30);
    expect(lastSnapshot(host)).toMatchObject({ finishedThisYear: 1, reading: [] });
    expect((await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 1 } })).status).toBe(422);
  });

  it('counts the day in the owner zone and rejects future or too old dates', async () => {
    const { router } = await setup('2026-12-31T23:30:00Z'); // Berlin is already 2027-01-01
    const o = await add(router, { status: 'reading' });
    const id = o.books[0]!.id;
    const res = await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 5 } });
    expect((res.body as Overview).date).toBe('2027-01-01');
    expect((res.body as Overview).days.at(-1)).toEqual({ date: '2027-01-01', pages: 5 });
    expect((await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 5, date: '2027-01-02' } })).status).toBe(422);
    expect((await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 5, date: '2025-12-01' } })).status).toBe(422);
    expect((await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 5, date: '2027-02-30' } })).status).toBe(422);
  });

  it('patches status, rating and rejects an empty or invalid patch', async () => {
    const { router } = await setup();
    const id = (await add(router, {})).books[0]!.id;
    const res = await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { status: 'finished', rating: 4 } });
    expect((res.body as Overview).books[0]).toMatchObject({ status: 'finished', currentPage: 100, rating: 4, finishedOn: '2026-12-12' });
    const cleared = await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { rating: null } });
    expect((cleared.body as Overview).books[0]!.rating).toBeNull();
    expect((await router.call('PATCH', `/books/${id}`, { level: 'edit', body: {} })).status).toBe(422);
    expect((await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { rating: 6 } })).status).toBe(422);
    expect((await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { currentPage: 101 } })).status).toBe(422);
  });

  it('delete answers 204 and removes sessions; invalid bodies give 422', async () => {
    const { router } = await setup();
    const id = (await add(router, { status: 'reading' })).books[0]!.id;
    await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 10 } });
    expect((await router.call('DELETE', `/books/${id}`, { level: 'edit' })).status).toBe(204);
    const o = (await router.call('GET', '/overview', { level: 'view' })).body as Overview;
    expect(o.books).toEqual([]);
    expect(o.pagesThisYear).toBe(0);
    expect((await router.call('POST', '/books', { level: 'edit', body: { title: '', totalPages: 10 } })).status).toBe(422);
    expect((await router.call('POST', '/books', { level: 'edit', body: { title: 'x', totalPages: 0 } })).status).toBe(422);
  });

  it('a viewer gets 403 on every write route', async () => {
    const { router } = await setup();
    const id = (await add(router, {})).books[0]!.id;
    for (const [m, p, body] of [
      ['POST', '/books', { title: 'x', totalPages: 5 }],
      ['PATCH', `/books/${id}`, { rating: 3 }],
      ['DELETE', `/books/${id}`, undefined],
      ['POST', `/books/${id}/sessions`, { pages: 1 }],
      ['GET', '/lookup', undefined],
    ] as const) {
      const res = await router.call(m, p, { level: 'view', ...(body ? { body } : {}), query: { isbn: '9780441478125' } });
      expect(res.status, `${m} ${p}`).toBe(403);
    }
  });

  it('keeps each user private: 404 on another user book and separate overviews', async () => {
    const { host, router } = await setup();
    const id = (await add(router, { title: 'Mine', status: 'reading' })).books[0]!.id;
    await add(router, { title: 'Theirs' }, 'u2');
    expect((await router.call('PATCH', `/books/${id}`, { level: 'edit', user: { id: 'u2' }, body: { rating: 1 } })).status).toBe(404);
    expect((await router.call('POST', `/books/${id}/sessions`, { level: 'edit', user: { id: 'u2' }, body: { pages: 1 } })).status).toBe(404);
    expect((await router.call('DELETE', `/books/${id}`, { level: 'edit', user: { id: 'u2' } })).status).toBe(404);
    const u2 = (await router.call('GET', '/overview', { level: 'view', user: { id: 'u2' } })).body as Overview;
    expect(u2.books.map((b) => b.title)).toEqual(['Theirs']);
    // u1's instance snapshot never carries u2's book
    expect(JSON.stringify(host.pushed)).not.toContain('Theirs');
  });

  it('the midnight job re-pushes after the owner day changes', async () => {
    const { host, router } = await setup('2026-12-12T20:00:00Z');
    await add(router, { status: 'reading' });
    expect(lastSnapshot(host).date).toBe('2026-12-12');
    host.setNow(new Date('2026-12-12T23:30:00Z'));
    await server.jobs!['midnight']!({ host, instance: null, signal: new AbortController().signal });
    expect(lastSnapshot(host).date).toBe('2026-12-13');
  });
});

describe('review fixes', () => {
  it('a back-dated finishing session moves started_on back so later patches still work', async () => {
    const { router } = await setup();
    const id = (await add(router, { status: 'reading' })).books[0]!.id; // startedOn 2026-12-12
    const res = await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 100, date: '2026-12-05' } });
    expect((res.body as Overview).books[0]).toMatchObject({ status: 'finished', startedOn: '2026-12-05', finishedOn: '2026-12-05' });
    expect((await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { rating: 5 } })).status).toBe(200);
  });

  it('undo takes back the last session, reopens a finished book; edit page and dates', async () => {
    const { router } = await setup();
    const id = (await add(router, { status: 'reading' })).books[0]!.id;
    expect((await router.call('POST', `/books/${id}/sessions/undo`, { level: 'edit' })).status).toBe(422);
    await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 30 } });
    await router.call('POST', `/books/${id}/sessions`, { level: 'edit', body: { pages: 70 } });
    let o = (await router.call('POST', `/books/${id}/sessions/undo`, { level: 'edit' })).body as Overview;
    expect(o.books[0]).toMatchObject({ currentPage: 30, status: 'reading', finishedOn: null });
    expect(o.pagesThisYear).toBe(30);
    expect((await router.call('POST', `/books/${id}/sessions/undo`, { level: 'view' })).status).toBe(403);
    expect((await router.call('POST', `/books/${id}/sessions/undo`, { level: 'edit', user: { id: 'u2' } })).status).toBe(404);
    // mis-tap on Finished, then back to reading with a corrected page
    await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { status: 'finished' } });
    o = (await router.call('PATCH', `/books/${id}`, { level: 'edit', body: { status: 'reading', currentPage: 30, startedOn: '2026-12-01' } })).body as Overview;
    expect(o.books[0]).toMatchObject({ currentPage: 30, finishedOn: null, startedOn: '2026-12-01' });
  });

  it('the snapshot carries only books being read, no ratings or other statuses', async () => {
    const { host, router } = await setup();
    await add(router, { title: 'Wishlist', status: 'want' });
    await add(router, { title: 'Dropped', status: 'abandoned' });
    await add(router, { title: 'Now', status: 'reading' });
    const snap = JSON.stringify(lastSnapshot(host));
    expect(snap).toContain('Now');
    expect(snap).not.toMatch(/Wishlist|Dropped|rating/);
  });
});

describe('isbn lookup', () => {
  const ok = (host: MockHost): void => {
    host.respond('openlibrary.org/isbn/', { data: loadFixture(moduleDir, 'isbn') });
    host.respond('openlibrary.org/authors/', { data: loadFixture(moduleDir, 'author') });
  };
  const call = (router: MockRouter, isbn: string) => router.call('GET', '/lookup', { level: 'edit', query: { isbn } });

  it('returns title, author and pages as plain suggestions', async () => {
    const { host, router } = await setup();
    ok(host);
    const res = await call(router, '978-0-441-47812-5');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ isbn: '9780441478125', title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', pages: 304 } satisfies Lookup);
    expect(host.requests.map((r) => r.url)).toEqual([
      'https://openlibrary.org/isbn/9780441478125.json',
      'https://openlibrary.org/authors/OL25277A.json',
    ]);
  });

  it('rejects a bad checksum with 422 before any request', async () => {
    const { host, router } = await setup();
    ok(host);
    expect((await call(router, '9780441478126')).status).toBe(422);
    expect(host.requests).toHaveLength(0);
  });

  it('maps an unknown ISBN to 404 and upstream trouble to 502', async () => {
    const { host, router } = await setup();
    host.respond('openlibrary.org/isbn/', { status: 404, data: {} });
    expect((await call(router, '9780441478125')).status).toBe(404);
    const second = await setup();
    second.host.respond('openlibrary.org/isbn/', { status: 503, data: {} });
    expect((await call(second.router, '9780441478125')).status).toBe(502);
    const third = await setup();
    third.host.respond('openlibrary.org/isbn/', new DashError('upstream', 'boom'));
    expect((await call(third.router, '9780441478125')).status).toBe(502);
  });

  it('survives a failing author lookup and caps and cleans text, ignores odd author keys', async () => {
    const { host, router } = await setup();
    host.respond('openlibrary.org/isbn/', {
      data: { title: `<script>${'x'.repeat(500)}`, number_of_pages: -5, authors: [{ key: '/authors/OL1A' }, { key: '/evil/../x' }] },
    });
    host.respond('openlibrary.org/authors/', new DashError('upstream', 'down'));
    const body = (await call(router, '9780441478125')).body as Lookup;
    expect(body.title.length).toBe(200);
    expect(body.title).not.toContain('<');
    expect(body.author).toBe('');
    expect(body.pages).toBeNull();
    expect(host.requests.map((r) => r.url)).toEqual(['https://openlibrary.org/isbn/9780441478125.json', 'https://openlibrary.org/authors/OL1A.json']);
  });
});
