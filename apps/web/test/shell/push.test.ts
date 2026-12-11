import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../src/lib/api.js';
import { createPush, DEVICE_KEY, keyBytes, type PermissionState, type PushEnv, type SubscriptionLike } from '../../src/lib/push.js';
import { session } from '../../src/lib/session.svelte.js';
import { registerPushHandlers, safeAppPath } from '../../src/sw-push.js';
import Push from '../../src/shell/settings/Push.svelte';
import { server } from '../setup.js';
import { signIn } from './helpers.js';

function rig(over: { permission?: PermissionState; asked?: PermissionState; hasPush?: boolean; ios?: boolean; standalone?: boolean; subscribed?: boolean } = {}) {
  let permission: PermissionState = over.permission ?? 'default';
  const store = new Map<string, string>();
  let sub: SubscriptionLike | null = over.subscribed ? { toJSON: () => ({}), unsubscribe: vi.fn(() => Promise.resolve(true)) } : null;
  const requestPermission = vi.fn(() => Promise.resolve((permission = over.asked ?? 'granted')));
  const subscribe = vi.fn(() => {
    const made: SubscriptionLike = {
      toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: 'P', auth: 'A' } }),
      unsubscribe: vi.fn(() => Promise.resolve(true)),
    };
    sub = made;
    return Promise.resolve(made);
  });
  const env: PushEnv = {
    hasPush: () => over.hasPush ?? true,
    isIos: () => over.ios ?? false,
    isStandalone: () => over.standalone ?? false,
    permission: () => permission,
    requestPermission,
    registration: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(sub), subscribe } }),
    storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
  };
  return { controller: createPush(env, api), requestPermission, subscribe, store };
}

function sameKeyBytes(): ArrayBuffer {
  return keyBytes('BAAA').buffer.slice(0) as ArrayBuffer;
}

function handlers() {
  server.use(
    http.get('/api/push/settings', () => HttpResponse.json({ minLevel: 'warn', devices: [] })),
    http.get('/api/push/key', () => HttpResponse.json({ publicKey: 'BAAA' })),
    http.post('/api/push/subscribe', () => HttpResponse.json({ id: 'dev1' })),
  );
}

describe('push settings', () => {
  it('permission requested only after click', async () => {
    signIn();
    handlers();
    const r = rig();
    render(Push, { props: { controller: r.controller } });
    const sw = await screen.findByRole('switch', { name: 'Notifications on this device' });
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveProperty('disabled', false));
    expect(r.requestPermission).not.toHaveBeenCalled();
    await userEvent.setup().click(sw);
    expect(r.requestPermission).toHaveBeenCalledOnce();
    await waitFor(() => expect(r.subscribe).toHaveBeenCalled());
    await waitFor(() => expect((sw as HTMLInputElement).checked).toBe(true));
    expect(r.store.get(DEVICE_KEY)).toBe('dev1');
  });

  it('denied permission shows explanation', async () => {
    signIn();
    handlers();
    const r = rig({ asked: 'denied' });
    render(Push, { props: { controller: r.controller } });
    await userEvent.setup().click(await screen.findByRole('switch'));
    expect(await screen.findByTestId('push-denied')).toBeTruthy();
    expect(r.subscribe).not.toHaveBeenCalled();
  });

  it('an already blocked site explains itself without asking', async () => {
    signIn();
    handlers();
    const r = rig({ permission: 'denied' });
    render(Push, { props: { controller: r.controller } });
    expect(await screen.findByTestId('push-denied')).toBeTruthy();
    expect(r.requestPermission).not.toHaveBeenCalled();
  });

  it('explains home-screen install on iOS', async () => {
    signIn();
    handlers();
    render(Push, { props: { controller: rig({ hasPush: false, ios: true }).controller } });
    expect(await screen.findByTestId('push-ios')).toBeTruthy();
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('saves the minimum level and removes a device', async () => {
    signIn();
    let put: unknown;
    let deleted = '';
    server.use(
      http.get('/api/push/settings', () =>
        HttpResponse.json({ minLevel: 'warn', devices: [{ id: 'd1', ua: 'Phone', createdAt: '2026-11-12T10:00:00.000Z', lastOkAt: null }] }),
      ),
      http.put('/api/push/settings', async ({ request }) => {
        put = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/push/devices/:id', ({ params }) => {
        deleted = String(params['id']);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    render(Push, { props: { controller: rig().controller } });
    expect(await screen.findByText('Phone')).toBeTruthy();
    const user = userEvent.setup();
    await user.selectOptions(screen.getByRole('combobox'), 'critical');
    await waitFor(() => expect(put).toEqual({ minLevel: 'critical' }));
    await user.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(deleted).toBe('d1'));
    await waitFor(() => expect(screen.queryByText('Phone')).toBeNull());
  });
});

describe('server key change', () => {
  function withExisting(key: ArrayBuffer | null) {
    const r = rig();
    const old = { toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/old', keys: { p256dh: 'P', auth: 'A' } }), unsubscribe: vi.fn(() => Promise.resolve(true)), options: { applicationServerKey: key } };
    const reg = { pushManager: { getSubscription: () => Promise.resolve(old), subscribe: r.subscribe } };
    const controller = createPush(
      { hasPush: () => true, isIos: () => false, isStandalone: () => false, permission: () => 'granted', requestPermission: () => Promise.resolve('granted'), registration: () => Promise.resolve(reg), storage: localStorage },
      api,
    );
    return { old, controller, subscribe: r.subscribe };
  }

  it('an existing subscription made with a different server key is replaced', async () => {
    handlers();
    const k = withExisting(new Uint8Array([1, 2, 3]).buffer);
    expect(await k.controller.enable()).toBe('enabled');
    expect(k.old.unsubscribe).toHaveBeenCalledOnce();
    expect(k.subscribe).toHaveBeenCalledOnce();
    localStorage.removeItem(DEVICE_KEY);
  });

  it('a subscription made with the current key is reused', async () => {
    handlers();
    const k = withExisting(sameKeyBytes());
    expect(await k.controller.enable()).toBe('enabled');
    expect(k.old.unsubscribe).not.toHaveBeenCalled();
    expect(k.subscribe).not.toHaveBeenCalled();
    localStorage.removeItem(DEVICE_KEY);
  });
});

describe('sign out', () => {
  it('stops waiting for a slow device removal after 2 s', async () => {
    signIn();
    localStorage.setItem(DEVICE_KEY, 'dev1');
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    let loggedOut = false;
    server.use(
      http.delete('/api/push/devices/dev1', () => new Promise<Response>(() => {})),
      http.post('/api/auth/logout', () => {
        loggedOut = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    try {
      const done = session.logout();
      await vi.advanceTimersByTimeAsync(1900);
      expect(loggedOut).toBe(false);
      await vi.advanceTimersByTimeAsync(200);
      await vi.waitFor(() => expect(loggedOut).toBe(true));
      vi.useRealTimers();
      await done;
      expect(session.status).toBe('signedOut');
    } finally {
      vi.useRealTimers();
      localStorage.removeItem(DEVICE_KEY);
    }
  });

  it('removes this device first, and a failing removal never blocks signing out', async () => {
    signIn();
    localStorage.setItem(DEVICE_KEY, 'dev1');
    const order: string[] = [];
    server.use(
      http.delete('/api/push/devices/dev1', () => {
        order.push('device');
        return new HttpResponse(null, { status: 500 });
      }),
      http.post('/api/auth/logout', () => {
        order.push('logout');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await session.logout();
    expect(order).toEqual(['device', 'logout']);
    expect(session.status).toBe('signedOut');
    localStorage.removeItem(DEVICE_KEY);
  });
});

describe('service worker push handlers', () => {
  type Client = { url: string; focus: () => Promise<unknown>; navigate?: (u: string) => Promise<unknown> };
  function sw(clients: Client[] = []) {
    const listeners = new Map<string, (e: never) => void>();
    const showNotification = vi.fn<(t: string, o?: object) => Promise<void>>(() => Promise.resolve());
    const openWindow = vi.fn<(u: string) => Promise<null>>(() => Promise.resolve(null));
    registerPushHandlers({
      location: { origin: 'https://dash.example' },
      registration: { showNotification },
      clients: { matchAll: () => Promise.resolve(clients), openWindow },
      addEventListener: (t: string, fn: (e: never) => void) => void listeners.set(t, fn),
    });
    const fire = async (type: string, e: object): Promise<void> => {
      const waits: Array<Promise<unknown>> = [];
      listeners.get(type)!({ ...e, waitUntil: (p: Promise<unknown>) => waits.push(p) } as never);
      await Promise.all(waits);
    };
    return { fire, showNotification, openWindow };
  }

  it('shows the payload, and a generic notification when it is broken', async () => {
    const s = sw();
    await s.fire('push', { data: { json: () => ({ title: 'Disk', body: 'full', url: '/p/x', tag: 'n1' }) } });
    expect(s.showNotification).toHaveBeenCalledWith('Disk', expect.objectContaining({ body: 'full', tag: 'n1', data: { url: '/p/x' } }));
    await s.fire('push', {
      data: {
        json: () => {
          throw new Error('bad');
        },
      },
    });
    await s.fire('push', { data: null });
    expect(s.showNotification).toHaveBeenCalledTimes(3);
    expect(s.showNotification.mock.calls[2]![0]).toBe('Home dashboard');
  });

  it('notification click focuses existing client', async () => {
    const focus = vi.fn(() => Promise.resolve());
    const navigate = vi.fn<(u: string) => Promise<void>>(() => Promise.resolve());
    const s = sw([{ url: 'https://other.example/', focus: vi.fn(() => Promise.resolve()) }, { url: 'https://dash.example/p/a', focus, navigate }]);
    const close = vi.fn();
    await s.fire('notificationclick', { notification: { close, data: { url: '/p/x' } } });
    expect(close).toHaveBeenCalled();
    expect(focus).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('/p/x');
    expect(s.openWindow).not.toHaveBeenCalled();
  });

  it('opens the url when no window exists, and never an off-site or protocol-relative one', async () => {
    const s = sw();
    await s.fire('notificationclick', { notification: { close() {}, data: { url: '/p/x' } } });
    expect(s.openWindow).toHaveBeenLastCalledWith('/p/x');
    await s.fire('notificationclick', { notification: { close() {}, data: { url: '//evil.example/x' } } });
    expect(s.openWindow).toHaveBeenLastCalledWith('/');
    expect(safeAppPath('https://evil.example', 'https://dash.example')).toBeNull();
    expect(safeAppPath('/\\evil', 'https://dash.example')).toBeNull();
  });
});
