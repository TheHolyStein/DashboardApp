import '../fixtures/dialog.js';
import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stream } from '../../src/lib/stream.svelte.js';
import Launcher from '../../src/shell/Launcher.svelte';
import { createLauncherStore } from '../../src/shell/launcher/state.svelte.js';

type Dto = Record<string, unknown>;
const app = (over: Dto = {}): Dto => ({
  id: 'skills',
  name: 'Skills App',
  icon: 'launch',
  state: 'stopped',
  minimalMode: true,
  startedAt: null,
  timeoutSec: 90,
  error: null,
  unitMayRun: false,
  ...over,
});

function makeStore(initial: Dto[]) {
  const list = { apps: initial };
  const get = vi.fn(() => Promise.resolve({ apps: list.apps, appsPort: 8443 }));
  const post = vi.fn(() => Promise.resolve(undefined));
  const store = createLauncherStore({ get, post, history, location, window });
  return { store, list, get, post };
}

/** Pretend the server announced a change on `core:launcher`. */
let rev = 0;
const announce = (): void => {
  rev += 1;
  stream.snapshots['core:launcher'] = { instanceId: 'core:launcher', data: { rev }, updatedAt: null, stale: false };
};

beforeEach(() => history.replaceState(null, '', '/'));
afterEach(() => {
  history.replaceState(null, '', '/');
  delete stream.snapshots['core:launcher'];
});

describe('launcher menu', () => {
  it('start shows starting then Open', async () => {
    const t = makeStore([app()]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect(t.post).toHaveBeenCalledWith('/launcher/skills/start');

    t.list.apps = [app({ state: 'starting', startedAt: new Date(Date.now() - 4000).toISOString() })];
    announce();
    const status = await screen.findByRole('status');
    expect(status.textContent).toMatch(/Starting… \d+ s of 90 s/);
    expect(screen.getByText('The dashboard is in minimal mode while this app runs.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();

    t.list.apps = [app({ state: 'running' })];
    announce();
    await user.click(await screen.findByRole('button', { name: 'Open' }));
    expect(location.search).toBe('?app=skills');
    const frame = await waitFor(() => {
      const f = document.querySelector('iframe');
      expect(f).not.toBeNull();
      return f!;
    });
    // launcher apps live on their own origin (same host, other port), never on the dashboard origin (review F-1)
    const appUrl = `${location.protocol}//${location.hostname}:8443/apps/skills/`;
    expect(frame.getAttribute('src')).toBe(appUrl);
    expect(screen.getByRole('link', { name: 'Open without frame' }).getAttribute('href')).toBe(appUrl);

    // "Dashboard" closes the layer and leaves the page below alone
    const back = vi.spyOn(history, 'back');
    await user.click(screen.getByRole('button', { name: /Dashboard/ }));
    await waitFor(() => expect(document.querySelector('iframe')).toBeNull());
    expect(location.search).toBe('');
    expect(back).not.toHaveBeenCalled(); // replaceState, so a navigated iframe cannot swallow the close
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apps' })));
    back.mockRestore();
  });

  it('the list is fetched once on mount and again only when core:launcher changes', async () => {
    const t = makeStore([app()]);
    render(Launcher, { props: { store: t.store } });
    await screen.findByRole('button', { name: 'Apps' });
    expect(t.get).toHaveBeenCalledTimes(1);
    announce();
    await waitFor(() => expect(t.get).toHaveBeenCalledTimes(2));
  });

  it('browser Back (popstate) closes the layer', async () => {
    const t = makeStore([app({ state: 'running' })]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    await user.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(document.querySelector('iframe')).not.toBeNull());
    history.replaceState(null, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    await waitFor(() => expect(document.querySelector('iframe')).toBeNull());
  });

  it('failed shows error and retry', async () => {
    const t = makeStore([app({ state: 'failed', error: 'timeout' })]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Skills App did not become ready in time and was stopped.');
    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(t.post).toHaveBeenCalledWith('/launcher/skills/start');
  });

  it('a failed app whose unit may still run offers Stop next to Retry', async () => {
    const t = makeStore([app({ state: 'failed', error: 'stop-failed', unitMayRun: true })]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  });

  it('a failed app whose unit is gone has no Stop', async () => {
    const t = makeStore([app({ state: 'failed', error: 'timeout' })]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('a rejected start request is reported', async () => {
    const t = makeStore([app()]);
    t.post.mockRejectedValueOnce(new Error('403'));
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    await user.click(screen.getByRole('button', { name: 'Start' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Could not send the start request.');
  });

  it('member without permission does not see the app', async () => {
    const t = makeStore([]);
    render(Launcher, { props: { store: t.store } });
    await waitFor(() => expect(t.get).toHaveBeenCalled());
    await waitFor(() => expect(t.store.loaded).toBe(true));
    expect(screen.queryByRole('button', { name: 'Apps' })).toBeNull();
    expect(screen.queryByText('Skills App')).toBeNull();
  });

  it('stop asks for confirmation first', async () => {
    const t = makeStore([app({ state: 'running' })]);
    const user = userEvent.setup();
    render(Launcher, { props: { store: t.store } });
    await user.click(await screen.findByRole('button', { name: 'Apps' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(t.post).not.toHaveBeenCalled();
    expect(screen.getByText('Stop Skills App?')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(t.post).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Apps' })); // clicking the dialog closed the menu
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await user.click(screen.getAllByRole('button', { name: 'Stop' }).at(-1)!);
    expect(t.post).toHaveBeenCalledWith('/launcher/skills/stop');
  });

  it('a URL naming an app that is not running is cleaned up', async () => {
    history.replaceState(null, '', '/?app=skills');
    const t = makeStore([app({ state: 'stopped' })]);
    render(Launcher, { props: { store: t.store } });
    await waitFor(() => expect(location.search).toBe(''));
    expect(document.querySelector('iframe')).toBeNull();
  });
});
