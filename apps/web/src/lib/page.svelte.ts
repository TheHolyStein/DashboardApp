/* eslint-disable svelte/prefer-svelte-reactivity -- URLSearchParams here is a short-lived parser/serializer, not reactive state. */
import { DashError, type ModuleManifest } from '@dash/contract';
import { clientModules } from '../generated/modules.js';
import { moduleApi } from './api.js';
import { grantLevel } from './host.js';
import { session } from './session.svelte.js';

const PARAM_PREFIX = 'pp.';

export interface PageDeps {
  history: Pick<History, 'pushState' | 'replaceState' | 'back'>;
  location: Pick<Location, 'pathname' | 'search' | 'hash'>;
  window: { addEventListener(type: 'popstate', fn: () => void): void; removeEventListener(type: 'popstate', fn: () => void): void };
  /** Whether the user may open this module's full page (has `manifest.page` and a grant). Default: any id. */
  isAvailable?: (moduleId: string) => boolean;
}

export interface PageState {
  moduleId: string;
  params: Record<string, string>;
}

/** Reads `?p=<moduleId>&pp.<k>=<v>` from a query string. */
export function parsePage(search: string): PageState | null {
  const q = new URLSearchParams(search);
  const moduleId = q.get('p');
  if (!moduleId) return null;
  const params = Object.create(null) as Record<string, string>; // no prototype: `pp.__proto__` cannot reach Object members
  for (const [k, v] of q) if (k.startsWith(PARAM_PREFIX) && k.length > PARAM_PREFIX.length) params[k.slice(PARAM_PREFIX.length)] = v;
  return { moduleId, params };
}

/** The open full module page, mirrored in the URL (`?p=<moduleId>` plus `pp.*` params). Closed means the dashboard shows. */
export function createPage(deps: PageDeps) {
  const isAvailable = deps.isAvailable ?? (() => true);
  let raw = $state<PageState | null>(parsePage(deps.location.search));
  const current = $derived(raw && isAvailable(raw.moduleId) ? raw : null);
  let pushed = false; // the open page has a history entry created in this session

  function urlWith(next: PageState | null): string {
    const q = new URLSearchParams(deps.location.search);
    q.delete('p');
    for (const k of [...q.keys()]) if (k.startsWith(PARAM_PREFIX)) q.delete(k);
    if (next) {
      q.set('p', next.moduleId);
      for (const [k, v] of Object.entries(next.params)) q.set(PARAM_PREFIX + k, v);
    }
    const s = q.toString();
    return `${deps.location.pathname}${s ? `?${s}` : ''}${deps.location.hash}`;
  }

  function onPopState(): void {
    raw = parsePage(deps.location.search);
    if (!raw) pushed = false;
  }
  deps.window.addEventListener('popstate', onPopState);

  function write(next: PageState): void {
    if (raw) deps.history.replaceState(null, '', urlWith(next));
    else {
      deps.history.pushState(null, '', urlWith(next));
      pushed = true;
    }
    raw = next;
  }

  return {
    get current(): PageState | null {
      return current;
    },
    /** Open (or switch to) a module's page. From the dashboard this pushes a history entry; Back returns to it. */
    open(moduleId: string, params: Record<string, string> = {}): void {
      write({ moduleId, params });
    },
    /** Change the open page's params (a view, a date) without adding history. */
    navigate(params: Record<string, string>): void {
      if (!raw) return;
      write({ moduleId: raw.moduleId, params });
    },
    /** Back to the dashboard: Back when this session pushed the entry, otherwise replace the URL. */
    close(): void {
      if (!raw) return;
      if (pushed) deps.history.back(); // popstate updates the state
      else this.drop();
    },
    /** Leave the page without history (also for ids the user cannot open, and before the shell switches dashboard page). */
    drop(): void {
      if (!raw) return;
      deps.history.replaceState(null, '', urlWith(null));
      raw = null;
      pushed = false;
    },
    /** A `?p=` the user cannot open (unknown module, no grant) is removed from the URL. */
    dropIfUnavailable(): void {
      if (raw && !isAvailable(raw.moduleId)) this.drop();
    },
    sync: onPopState,
    destroy(): void {
      deps.window.removeEventListener('popstate', onPopState);
    },
  };
}

export type PageStore = ReturnType<typeof createPage>;

export const page: PageStore = createPage({
  history: window.history,
  location: window.location,
  window,
  isAvailable: (id) => Object.hasOwn(clientModules, id) && clientModules[id]?.manifest.page !== undefined && grantLevel(session.me?.grants, id) !== null,
});

export interface PageModule {
  id: string;
  title: string;
  icon: string;
  order: number;
}

/** Modules with a full page the user holds a grant on, ordered by `manifest.page.order`. */
export function pageModules(modules: Record<string, { manifest: Pick<ModuleManifest, 'id'> & { page?: ModuleManifest['page'] } }>): PageModule[] {
  const out: PageModule[] = [];
  for (const [id, entry] of Object.entries(modules)) {
    const p = entry.manifest.page;
    if (p && grantLevel(session.me?.grants, id)) out.push({ id, title: p.title, icon: p.icon, order: p.order });
  }
  return out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

/**
 * `PageProps.call`: another module's route by full path. Only `/api/m/<id>/...` is allowed, with no dot segments,
 * encoded dots, backslashes, query, fragment or `//` anywhere; the module API helper validates the rest, sends the
 * CSRF header on writes and resolves to the parsed body. Put parameters in the body.
 */
export async function callModule(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<unknown> {
  const m = /^\/api\/m\/([^/]+)(\/.*)$/.exec(path);
  if (!m || path.includes('..') || /%2e/i.test(path) || /[\\?#]/.test(path) || path.includes('//'))
    throw new DashError('invalid', `Invalid module API path: ${path}`);
  const rest = m[2]!;
  const api = moduleApi(m[1]!);
  if (method === 'GET') return api.get(rest);
  if (method === 'DELETE') return api.delete(rest);
  return method === 'POST' ? api.post(rest, body) : api.patch(rest, body);
}
