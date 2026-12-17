import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/svelte';
import { runClientContractSuite } from '@dash/module-kit/client';
import { identityT } from '@dash/ui';
import type { ModuleApi } from '@dash/contract';
import client from '../client/index.js';
import Detail from '../client/Detail.svelte';
import type { Overview, Snapshot } from '../manifest.js';

const moduleDir = import.meta.dirname + '/..';

runClientContractSuite(client, { moduleDir, tileFixture: 'tile' });

const snapshot: Snapshot = { date: '2026-12-12', year: 2026, goal: 12, finishedThisYear: 7, pagesToday: 0, reading: [] };
const overview: Overview = {
  ...snapshot,
  pagesThisYear: 1000,
  books: [{ id: 'b1', title: 'Dune', author: 'Herbert', totalPages: 100, currentPage: 10, status: 'reading', rating: null, startedOn: '2026-12-01', finishedOn: null }],
  days: [],
};

function apiMock(): { api: ModuleApi; post: ReturnType<typeof vi.fn> } {
  const post = vi.fn().mockResolvedValue({ ...overview, books: [{ ...overview.books[0]!, currentPage: 30 }] });
  const api = { get: vi.fn().mockResolvedValue(overview), post, put: vi.fn(), patch: vi.fn(), delete: vi.fn() } as unknown as ModuleApi;
  return { api, post };
}

const props = (api: ModuleApi, level: 'view' | 'edit', isOwner = true) => ({
  data: snapshot, updatedAt: null, stale: false, settings: {}, instanceId: 'i1', level, mode: 'day' as const, api, t: identityT,
  locale: 'en-GB', timeZone: 'UTC', isOwner, params: {}, close: () => {},
});

describe('Detail', () => {
  it('logs pages for the book being read through the sessions route', async () => {
    const { api, post } = apiMock();
    render(Detail, props(api, 'edit'));
    const input = await screen.findByLabelText('Pages read');
    await fireEvent.input(input, { target: { value: '20' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Log' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/books/b1/sessions', { pages: 20 }));
    expect((await screen.findAllByText('30/100')).length).toBeGreaterThan(0);
  });

  it('shows no edit controls to a viewer or a non-owner', async () => {
    for (const [level, owner] of [['view', true], ['edit', false]] as const) {
      const { api } = apiMock();
      const { container, unmount } = render(Detail, props(api, level, owner));
      await waitFor(() => expect(container.querySelector('h2')).toBeTruthy());
      expect(container.querySelector('[data-edit]')).toBeNull();
      unmount();
    }
  });
});
