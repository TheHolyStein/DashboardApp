/** Launcher client state: the app list (refetched whenever `core:launcher` changes) and the open app (`?app=<id>`). */
import { api } from '../../lib/api.js';

export type AppState = 'stopped' | 'starting' | 'running' | 'stopping' | 'failed';
export type AppError = 'timeout' | 'start-failed' | 'stop-failed' | 'died';
export interface LauncherApp {
  id: string;
  name: string;
  icon: string;
  state: AppState;
  minimalMode: boolean;
  startedAt: string | null;
  timeoutSec: number;
  error: AppError | null;
  /** Failed, but the unit may still run (Stop stays available). */
  unitMayRun: boolean;
}

const STATES: readonly string[] = ['stopped', 'starting', 'running', 'stopping', 'failed'];
const ERRORS: readonly string[] = ['timeout', 'start-failed', 'stop-failed', 'died'];
const ID_RE = /^[a-z][a-z0-9-]{1,31}$/;

/** Tolerant parse: entries that do not look right are dropped. */
export function parseApps(json: unknown): LauncherApp[] {
  const list = (json as { apps?: unknown } | null)?.apps;
  if (!Array.isArray(list)) return [];
  const out: LauncherApp[] = [];
  for (const raw of list as Array<Record<string, unknown>>) {
    if (typeof raw.id !== 'string' || !ID_RE.test(raw.id) || typeof raw.name !== 'string') continue;
    if (typeof raw.state !== 'string' || !STATES.includes(raw.state)) continue;
    out.push({
      id: raw.id,
      name: raw.name,
      icon: typeof raw.icon === 'string' ? raw.icon : 'launch',
      state: raw.state as AppState,
      minimalMode: raw.minimalMode === true,
      startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : null,
      timeoutSec: typeof raw.timeoutSec === 'number' ? raw.timeoutSec : 90,
      error: typeof raw.error === 'string' && ERRORS.includes(raw.error) ? (raw.error as AppError) : null,
      unitMayRun: raw.unitMayRun === true,
    });
  }
  return out;
}

export interface LauncherStoreDeps {
  get: (path: string) => Promise<unknown>;
  post: (path: string) => Promise<unknown>;
  history: Pick<History, 'pushState' | 'replaceState'>;
  location: Pick<Location, 'pathname' | 'search' | 'hash' | 'protocol' | 'hostname'>;
  window: { addEventListener(type: 'popstate', fn: () => void): void };
}

export function createLauncherStore(deps: LauncherStoreDeps) {
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- short-lived parser, not state
  const params = (): URLSearchParams => new URLSearchParams(deps.location.search);
  const read = (): string | null => {
    const v = params().get('app');
    return v !== null && ID_RE.test(v) ? v : null;
  };
  let apps = $state<LauncherApp[]>([]);
  let appsPort = $state(8443);
  let loaded = $state(false);
  let openId = $state<string | null>(read());
  const actionError = $state<Record<string, 'start' | 'stop'>>({});
  let seq = 0;

  const urlWith = (id: string | null): string => {
    const q = params();
    if (id) q.set('app', id);
    else q.delete('app');
    const s = q.toString();
    return `${deps.location.pathname}${s ? `?${s}` : ''}${deps.location.hash}`;
  };
  const sync = (): void => {
    openId = read();
  };
  deps.window.addEventListener('popstate', sync);

  async function refresh(): Promise<void> {
    const mine = ++seq;
    try {
      const json = await deps.get('/launcher');
      const next = parseApps(json);
      const port = (json as { appsPort?: unknown } | null)?.appsPort;
      if (mine === seq) {
        apps = next;
        if (typeof port === 'number' && Number.isInteger(port) && port > 0 && port < 65536) appsPort = port;
      }
    } catch {
      if (mine === seq) apps = []; // no session, or the launcher is unavailable: show nothing
    }
    if (mine === seq) loaded = true;
  }

  async function act(id: string, verb: 'start' | 'stop'): Promise<void> {
    delete actionError[id];
    try {
      await deps.post(`/launcher/${id}/${verb}`);
    } catch {
      actionError[id] = verb;
    }
    await refresh();
  }

  return {
    get apps(): LauncherApp[] {
      return apps;
    },
    /** URL of an app on the separate apps origin (same host, own port): its scripts must not share the dashboard origin. */
    appUrl(id: string): string {
      return `${deps.location.protocol}//${deps.location.hostname}:${appsPort}/apps/${id}/`;
    },
    get loaded(): boolean {
      return loaded;
    },
    get openId(): string | null {
      return openId;
    },
    get actionError(): Record<string, 'start' | 'stop'> {
      return actionError;
    },
    refresh,
    start: (id: string) => act(id, 'start'),
    stop: (id: string) => act(id, 'stop'),
    /** Show the app in the full-screen layer (one history entry, so Back closes it). */
    open(id: string): void {
      if (!ID_RE.test(id)) return;
      if (openId) deps.history.replaceState(null, '', urlWith(id));
      else deps.history.pushState(null, '', urlWith(id));
      openId = id;
    },
    /**
     * Closes at once with replaceState, never history.back(): after the user navigated inside the app's iframe
     * Back would only step the iframe (and a double click would leave the dashboard). The browser's own Back
     * still closes the layer, through popstate.
     */
    close(): void {
      if (!openId) return;
      deps.history.replaceState(null, '', urlWith(null));
      openId = null;
    },
    sync,
  };
}

export const launcherStore = createLauncherStore({
  get: (p) => api.get(p),
  post: (p) => api.post(p),
  history: window.history,
  location: window.location,
  window,
});
