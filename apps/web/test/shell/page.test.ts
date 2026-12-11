import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModuleClient } from '@dash/contract';
import type { HostRegistry } from '../../src/lib/host.js';
import { callModule, createPage, parsePage } from '../../src/lib/page.svelte.js';
import { stream } from '../../src/lib/stream.svelte.js';
import { users } from '../../src/lib/users.svelte.js';
import PageHost from '../../src/shell/PageHost.svelte';
import PageBody from '../fixtures/PageBody.svelte';
import { client } from '../fixtures/registry.js';
import { server } from '../setup.js';
import { signIn } from './helpers.js';

function deps(search: string, isAvailable?: (id: string) => boolean) {
  const loc = { pathname: '/', search, hash: '' };
  const listeners = new Set<() => void>();
  const history = {
    pushState: vi.fn((_s: unknown, _t: string, url: string) => set(url)),
    replaceState: vi.fn((_s: unknown, _t: string, url: string) => set(url)),
    back: vi.fn(),
  };
  function set(url: string): void {
    const q = url.indexOf('?');
    loc.search = q < 0 ? '' : url.slice(q);
  }
  const win = {
    addEventListener: (_: 'popstate', fn: () => void) => listeners.add(fn),
    removeEventListener: (_: 'popstate', fn: () => void) => listeners.delete(fn),
  };
  return { loc, history, firePop: () => listeners.forEach((f) => f()), d: { history, location: loc, window: win, ...(isAvailable ? { isAvailable } : {}) } };
}

describe('createPage', () => {
  it('open pushes ?p= and pp.* params; popstate restores current', () => {
    const x = deps('');
    const p = createPage(x.d);
    expect(p.current).toBeNull();
    p.open('calendar', { view: 'week' });
    expect(x.history.pushState).toHaveBeenCalledWith(null, '', '/?p=calendar&pp.view=week');
    expect(p.current).toEqual({ moduleId: 'calendar', params: { view: 'week' } });
    x.loc.search = '';
    x.firePop();
    expect(p.current).toBeNull();
    x.loc.search = '?p=recipes&pp.id=3';
    x.firePop();
    expect(p.current?.moduleId).toBe('recipes');
    expect(p.current?.params.id).toBe('3');
  });

  it('navigate replaces, close goes back when it pushed', () => {
    const x = deps('');
    const p = createPage(x.d);
    p.open('calendar');
    p.navigate({ view: 'month' });
    expect(x.history.replaceState).toHaveBeenCalledWith(null, '', '/?p=calendar&pp.view=month');
    p.close();
    expect(x.history.back).toHaveBeenCalled();
  });

  it('an unavailable module id is no current page', () => {
    const x = deps('?p=ghost', (id) => id === 'calendar');
    const p = createPage(x.d);
    expect(p.current).toBeNull();
    p.dropIfUnavailable();
    expect(x.loc.search).toBe('');
    expect(x.history.replaceState).toHaveBeenCalled();
  });

  it('parsePage ignores prototype keys', () => {
    expect(parsePage('?p=a&pp.__proto__=x')?.params.__proto__).toBe('x');
    expect(Object.getPrototypeOf(parsePage('?p=a')!.params)).toBeNull();
  });
});

describe('callModule', () => {
  beforeEach(() => signIn());
  it('rejects paths outside /api/m/', async () => {
    await expect(callModule('POST', '/api/x')).rejects.toMatchObject({ code: 'invalid' });
    await expect(callModule('POST', '/api/m/todo/../../admin')).rejects.toMatchObject({ code: 'invalid' });
  });
  it.each(['/api/m/todo/../x', '/api/m/todo/%2e%2e/x', '/api/m/todo/%2E%2E/x', '/api/m/todo?x=/y', '/api/m/todo/a?x=1', '/api/m/todo/a#b', '/api/m/todo/a\\b', '/api/m/todo//x'])(
    'rejects %s',
    async (path) => {
      await expect(callModule('GET', path)).rejects.toMatchObject({ code: 'invalid' });
    },
  );
  it('sends the CSRF header on writes', async () => {
    let csrf: string | null = null;
    server.use(
      http.post('/api/m/todo/items/1/toggle', ({ request }) => {
        csrf = request.headers.get('x-csrf');
        return HttpResponse.json({ ok: true });
      }),
    );
    await expect(callModule('POST', '/api/m/todo/items/1/toggle')).resolves.toEqual({ ok: true });
    expect(csrf).toBe('csrf-token');
  });
});

describe('PageHost', () => {
  const entry = (c: ModuleClient) => ({
    manifest: { ...c.manifest, page: { order: 1, title: 'Calendar', icon: 'calendar' } },
    load: () => Promise.resolve({ default: c }),
  });
  const modules: HostRegistry = { calendar: entry(client('calendar', PageBody as never, { page: PageBody as never })) };

  beforeEach(() => {
    signIn({ grants: { calendar: 'edit' } });
    users.clear();
    server.use(http.get('/api/users', () => HttpResponse.json([{ id: 'u1', name: 'Alice' }, { id: 'u2', name: 'Bob' }])));
  });
  afterEach(() => {
    delete stream.snapshots['m:calendar'];
  });

  it('renders the module page with params, users, me and the module snapshot', async () => {
    const x = deps('');
    const store = createPage(x.d);
    store.open('calendar', { view: 'week' });
    stream.snapshots['m:calendar'] = { instanceId: 'm:calendar', data: { n: 1 }, updatedAt: '2026-01-01T00:00:00Z', stale: false };
    render(PageHost, { props: { modules, store } });
    expect(await screen.findByTestId('page-body')).toBeTruthy();
    expect(screen.getByTestId('view').textContent).toBe('week');
    expect(screen.getByTestId('me').textContent).toBe('u1');
    expect(screen.getByTestId('data').textContent).toBe('{"n":1}');
    await waitFor(() => expect(screen.getByTestId('users').textContent).toBe('Alice,Bob'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'go' }));
    await waitFor(() => expect(screen.getByTestId('view').textContent).toBe('month'));
  });

  it('a module without a page component shows the failure state', async () => {
    const x = deps('');
    const store = createPage(x.d);
    store.open('calendar');
    const bare: HostRegistry = { calendar: entry(client('calendar', PageBody as never)) };
    render(PageHost, { props: { modules: bare, store } });
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
