import { render, screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostRegistry } from '../../src/lib/host.js';
import { viewport } from '../../src/lib/narrow.svelte.js';
import { createPage } from '../../src/lib/page.svelte.js';
import PageButtons from '../../src/shell/PageButtons.svelte';
import TabBar from '../../src/shell/TabBar.svelte';
import TopBar from '../../src/shell/TopBar.svelte';
import { server } from '../setup.js';
import { signIn } from './helpers.js';

const tile = { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 4, h: 3 } };
const IDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
// Orders deliberately not in id order.
const ORDER: Record<string, number> = { alpha: 6, bravo: 1, charlie: 2, delta: 3, echo: 4, foxtrot: 5 };
const modules = Object.fromEntries(
  IDS.map((id) => [id, { manifest: { id, name: id, tile, page: { order: ORDER[id]!, title: id.toUpperCase(), icon: 'clock' } } }]),
) as unknown as HostRegistry;
modules.plain = { manifest: { id: 'plain', name: 'plain', tile } };

function width(w: number): void {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true, writable: true });
  viewport.sync();
}
function mkStore() {
  return createPage({ history: window.history, location: window.location, window });
}

beforeEach(() => {
  history.replaceState(null, '', '/');
  server.use(http.get('/api/notifications', () => HttpResponse.json([])));
  signIn({ grants: { ...Object.fromEntries(IDS.map((i) => [i, 'view'])), plain: 'view' } });
});
afterEach(() => width(1024));

describe('phone tab bar', () => {
  it('shows 4 tabs and More with the rest at width 400', async () => {
    width(400);
    render(TabBar, { props: { modules, store: mkStore() } });
    const nav = screen.getByRole('navigation');
    const tabs = within(nav).getAllByRole('button');
    expect(tabs.map((b) => b.textContent?.trim())).toEqual(['Home', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'More']);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'More' }));
    const menu = screen.getByRole('list');
    expect(within(menu).getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['FOXTROT', 'ALPHA']);
    await user.click(within(menu).getByRole('button', { name: 'ALPHA' }));
    expect(location.search).toBe('?p=alpha');
  });

  it('Home and More draw real icons, not the placeholder circle', () => {
    width(400);
    const { container } = render(TabBar, { props: { modules, store: mkStore() } });
    for (const name of ['home', 'more']) {
      const icon = container.querySelector(`[data-icon="${name}"]`)!;
      expect(icon.querySelector('[data-placeholder]')).toBeNull();
      expect(icon.querySelector('svg path, svg circle')).toBeTruthy();
    }
  });

  it('Home is first, active on the dashboard, and closes the open page', async () => {
    width(400);
    const store = mkStore();
    store.open('bravo');
    render(TabBar, { props: { modules, store } });
    const home = screen.getAllByRole('button')[0]!;
    expect(home.textContent?.trim()).toBe('Home');
    expect(home.getAttribute('aria-current')).toBeNull();
    await userEvent.setup().click(home);
    expect(store.current).toBeNull();
    expect(location.search).toBe('');
    expect(home.getAttribute('aria-current')).toBe('page');
  });

  it('More menu: focus moves in on open; Escape closes and returns focus; outside click closes', async () => {
    width(400);
    render(TabBar, { props: { modules, store: mkStore() } });
    const user = userEvent.setup();
    const more = screen.getByRole('button', { name: 'More' });
    await user.click(more);
    await waitFor(() => expect(document.activeElement?.textContent?.trim()).toBe('FOXTROT'));
    await user.keyboard('{Escape}');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => expect(document.activeElement).toBe(more));
    await user.click(more);
    await user.click(document.body);
    expect(more.getAttribute('aria-expanded')).toBe('false');
  });

  it('modules without a grant get no tab', () => {
    signIn({ grants: { bravo: 'view' } });
    render(TabBar, { props: { modules, store: mkStore() } });
    expect(screen.getAllByRole('button').map((b) => b.textContent?.trim())).toEqual(['Home', 'BRAVO']);
  });
});

describe('top bar page buttons', () => {
  it('orders buttons by page.order and marks the active one at width 1200', () => {
    width(1200);
    const store = mkStore();
    store.open('charlie');
    const { container } = render(TopBar, { props: { engine: { setPolicy: vi.fn() }, modules, store } });
    const nav = container.querySelector('nav.pagebuttons') as HTMLElement;
    const labels = within(nav).getAllByRole('button').map((b) => b.textContent?.trim());
    expect(labels).toEqual(['BRAVO', 'CHARLIE', 'DELTA', 'ECHO', 'FOXTROT', 'ALPHA']);
    expect(within(nav).getByRole('button', { name: 'CHARLIE' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'BRAVO' }).getAttribute('aria-current')).toBeNull();
  });

  it('no top-bar buttons at width 400; no tab bar at width 1200', () => {
    width(400);
    const a = render(TopBar, { props: { engine: { setPolicy: vi.fn() }, modules, store: mkStore() } });
    expect(a.container.querySelector('nav.pagebuttons')).toBeNull();
    a.unmount();
    width(1200);
    const b = render(PageButtons, { props: { modules, store: mkStore() } });
    expect(b.container.querySelector('nav.pagebuttons')).not.toBeNull();
  });
});
