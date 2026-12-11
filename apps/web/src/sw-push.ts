/** Push and notification-click handlers of the service worker (plan 08). `scope` is the worker's global scope. */

interface ClientLike {
  url: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<unknown>;
}
interface PushEventLike {
  data: { json(): unknown } | null;
  waitUntil(p: Promise<unknown>): void;
}
interface ClickEventLike {
  notification: { close(): void; data?: unknown };
  waitUntil(p: Promise<unknown>): void;
}
interface PushScope {
  location: { origin: string };
  registration: { showNotification(title: string, options?: Record<string, unknown>): Promise<void> };
  clients: {
    matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<ClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  };
  addEventListener(type: 'push', fn: (e: PushEventLike) => void): void;
  addEventListener(type: 'notificationclick', fn: (e: ClickEventLike) => void): void;
}

const GENERIC_TITLE = 'Home dashboard';
const GENERIC_BODY = 'There is something new on your dashboard.';
const MAX_TITLE = 200;
const MAX_BODY = 2000;

/** In-app path only: starts with "/", not "//" or "/\", no control characters, and stays on this origin. */
export function safeAppPath(url: unknown, origin: string): string | null {
  if (typeof url !== 'string' || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the purpose of this check
  if (/[\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    return new URL(url, origin).origin === origin ? url : null;
  } catch {
    return null;
  }
}

interface Shown {
  title: string;
  body: string;
  url: string;
  tag: string | undefined;
}

/** What to show for a push message; a broken or missing payload still gives a generic notification (browsers revoke silent push). */
export function readPayload(event: PushEventLike, origin: string): Shown {
  const generic: Shown = { title: GENERIC_TITLE, body: GENERIC_BODY, url: '/', tag: undefined };
  let raw: unknown;
  try {
    raw = event.data ? event.data.json() : null;
  } catch {
    return generic;
  }
  if (typeof raw !== 'object' || raw === null) return generic;
  const p = raw as Record<string, unknown>;
  if (typeof p['title'] !== 'string' || p['title'] === '') return generic;
  return {
    title: p['title'].slice(0, MAX_TITLE),
    body: typeof p['body'] === 'string' ? p['body'].slice(0, MAX_BODY) : '',
    url: safeAppPath(p['url'], origin) ?? '/',
    tag: typeof p['tag'] === 'string' && p['tag'] !== '' ? p['tag'].slice(0, 100) : undefined,
  };
}

export function registerPushHandlers(scope: unknown): void {
  const sw = scope as PushScope;
  const origin = sw.location.origin;

  sw.addEventListener('push', (event) => {
    const shown = readPayload(event, origin);
    event.waitUntil(
      sw.registration.showNotification(shown.title, {
        body: shown.body,
        data: { url: shown.url },
        ...(shown.tag === undefined ? {} : { tag: shown.tag, renotify: true }),
      }),
    );
  });

  sw.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const data = event.notification.data as { url?: unknown } | undefined;
    const url = safeAppPath(data?.url, origin) ?? '/';
    event.waitUntil(
      (async () => {
        const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const mine = windows.find((c) => {
          try {
            return new URL(c.url).origin === origin;
          } catch {
            return false;
          }
        });
        if (!mine) {
          await sw.clients.openWindow(url);
          return;
        }
        await mine.focus();
        // A deep link goes to the notification's target; a plain open leaves the page as it is.
        if (url !== '/' && mine.navigate) {
          try {
            await mine.navigate(url);
          } catch {
            /* the window stays where it is */
          }
        }
      })(),
    );
  });
}
