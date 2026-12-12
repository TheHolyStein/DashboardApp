import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { loadFixture } from '@dash/module-kit/testing';
import { DashError, type DetailProps, type ModuleApi } from '@dash/contract';
import { identityT } from '@dash/ui';
import client from '../client/index.js';
import NoteCard from '../client/NoteCard.svelte';
import { segments } from '../client/model.js';
import type { NoteList, Settings, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';
runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot = loadFixture<Snapshot>(moduleDir, 'tile');
const settings: Settings = { boardId: 'shared', max: 3 };
afterEach(() => cleanup());

const api = (over: Partial<Record<'get' | 'post' | 'patch' | 'delete', unknown>> = {}): ModuleApi =>
  ({
    get: vi.fn(() => Promise.reject(new Error('unexpected get'))),
    post: vi.fn(() => Promise.reject(new Error('unexpected post'))),
    patch: vi.fn(() => Promise.reject(new Error('unexpected patch'))),
    delete: vi.fn(() => Promise.reject(new Error('unexpected delete'))),
    put: vi.fn(),
    ...over,
  }) as unknown as ModuleApi;

const detailProps = (over: Partial<DetailProps<Snapshot, Settings>> & { api?: ModuleApi } = {}): DetailProps<Snapshot, Settings> => ({
  data: snapshot,
  updatedAt: '2026-11-20T09:00:00.000Z',
  stale: false,
  settings,
  instanceId: 'i1',
  level: 'edit',
  mode: 'day',
  api: api(),
  t: identityT,
  locale: 'en',
  timeZone: 'UTC',
  isOwner: true,
  params: {},
  close: () => undefined,
  ...over,
});

const settle = async (): Promise<void> => {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tick();
  }
};

const note = (over: Partial<NoteList['notes'][number]> = {}): NoteList['notes'][number] => ({
  id: 'n9',
  text: 'plain',
  color: 'default',
  pinned: false,
  authorId: 'u1',
  authorName: 'Dana',
  version: 1,
  createdAt: '2026-11-20T09:00:00.000Z',
  updatedAt: '2026-11-20T09:00:00.000Z',
  ...over,
});

describe('note text', () => {
  it('note with <script> renders as text', () => {
    const { container } = render(NoteCard, { props: { text: '<script>alert(1)</script> hi', author: 'Dana' } });
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('p.text')?.textContent).toBe('<script>alert(1)</script> hi');
  });

  it('only http(s) addresses become links; trailing punctuation stays text', () => {
    expect(segments('see https://example.org/a. ok')).toEqual([
      { text: 'see ', link: false },
      { text: 'https://example.org/a', link: true },
      { text: '. ok', link: false },
    ]);
    expect(segments('javascript:alert(1) and ftp://x.y')).toEqual([{ text: 'javascript:alert(1) and ftp://x.y', link: false }]);
    const { container } = render(NoteCard, { props: { text: 'x javascript:alert(1) https://example.org' } });
    const links = [...container.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['https://example.org']);
    expect(links[0]?.getAttribute('rel')).toContain('noopener');
  });
});

describe('Detail', () => {
  it('a shared page shows the snapshot read-only and calls no route', () => {
    const get = vi.fn(() => Promise.reject(new Error('must not be called')));
    const { container } = render(client.Detail, { props: detailProps({ api: api({ get }), isOwner: false, level: 'edit' }) });
    expect(container.querySelectorAll('article.note')).toHaveLength(3);
    expect(container.querySelector('[data-edit]')).toBeNull();
    expect(get).not.toHaveBeenCalled();
  });

  it('the owner gets the board from the route, script text stays text, and edit controls are shown', async () => {
    const list: NoteList = {
      epoch: snapshot.epoch,
      rev: snapshot.rev + 1,
      board: 'shared',
      notes: [note({ id: 'a', text: '<img src=x onerror=alert(1)>' })],
    };
    const { container } = render(client.Detail, { props: detailProps({ api: api({ get: vi.fn(() => Promise.resolve(list)) }) }) });
    await settle();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('p.text')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(container.querySelectorAll('[data-edit]').length).toBeGreaterThan(0);
  });

  it('a conflict on pin refreshes the list and shows the hint', async () => {
    const before: NoteList = { epoch: snapshot.epoch, rev: snapshot.rev, board: 'shared', notes: [note({ id: 'a', version: 1 })] };
    const after: NoteList = { epoch: snapshot.epoch, rev: snapshot.rev + 1, board: 'shared', notes: [note({ id: 'a', version: 2, pinned: true })] };
    const get = vi.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
    const patch = vi.fn(() => Promise.reject(new DashError('conflict', 'changed', { note: after.notes[0] })));
    const { container, getByText } = render(client.Detail, { props: detailProps({ api: api({ get, patch }) }) });
    await settle();
    getByText('Pin').click();
    await settle();
    expect(patch).toHaveBeenCalledWith('/notes/a', { version: 1, pinned: true });
    expect(container.querySelector('[role=status]')?.textContent).toContain('Someone else changed');
    expect(container.querySelector('[role=alert]')).toBeNull();
  });
});

describe('Detail delete', () => {
  it('delete needs a confirm and sends the version as a query option, not in the path', async () => {
    const list: NoteList = { epoch: snapshot.epoch, rev: snapshot.rev, board: 'shared', notes: [note({ id: 'a', version: 4 })] };
    const del = vi.fn(() => Promise.resolve({ ...list, notes: [] }));
    const { getByText } = render(client.Detail, { props: detailProps({ api: api({ get: vi.fn(() => Promise.resolve(list)), delete: del }) }) });
    await settle();
    getByText('Delete').click();
    await settle();
    expect(del).not.toHaveBeenCalled();
    getByText('Delete note?').click();
    await settle();
    expect(del).toHaveBeenCalledWith('/notes/a', { version: 4 });
  });
});

describe('Tile', () => {
  it('a private board tile shows the private line and no notes', () => {
    const { container } = render(client.Tile, {
      props: {
        data: { ...snapshot, board: 'private', hidden: true, total: 0, notes: [] },
        updatedAt: null,
        stale: false,
        settings,
        instanceId: 'i1',
        level: 'edit',
        size: { w: 3, h: 3 },
        mode: 'day',
        api: api(),
        t: identityT,
        locale: 'en',
        timeZone: 'UTC',
        isOwner: true,
        openDetail: () => undefined,
      },
    });
    expect(container.querySelector('article')).toBeNull();
    expect(container.textContent).toContain('Private board');
  });
});
