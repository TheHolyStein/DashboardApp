import { createMockHostWithSetup, loadFixture, type MockHost } from '@dash/module-kit/testing';
import { config as configSchema, type Config } from '../manifest.js';
import server from '../server/index.js';

export const dir = import.meta.dirname + '/..';
export const NOW = new Date('2026-11-21T12:00:00.000Z');
export const PASSWORD = 'hunter2-NAS-pw';
export const HOST = '192.168.1.20';

export const nasConfig = (over: Partial<Config> = {}): Config =>
  configSchema.parse({ lanHosts: [HOST], account: 'dash-ro', ...over });

export interface Calls {
  login: number;
  data: number;
}

/** DSM answers for the fixtures. `storage` can be swapped to simulate a failing disk; `errors119` makes the next N data calls answer 119. */
export function respondDsm(host: MockHost, opts: { storage?: unknown; errors119?: number } = {}): Calls {
  const calls: Calls = { login: 0, data: 0 };
  let errors = opts.errors119 ?? 0;
  host.respond('query.cgi', { data: loadFixture(dir, 'dsm-info-api') });
  host.respond('auth.cgi', { data: loadFixture(dir, 'dsm-auth') });
  const orig = host.http.fetch.bind(host.http);
  host.http.fetch = (<T>(url: string, o?: Parameters<typeof orig>[1]) => {
    if (url.includes('auth.cgi')) calls.login++;
    else if (url.includes('entry.cgi')) {
      calls.data++;
      host.requests.push(o === undefined ? { url } : { url, opts: o });
      if (errors > 0) {
        errors--;
        return Promise.resolve({ status: 200, headers: {}, data: { success: false, error: { code: 119 } } as T, fromCache: false });
      }
      const body = typeof o?.body === 'string' ? o.body : '';
      const api = new URLSearchParams(body).get('api');
      const data =
        api === 'SYNO.Storage.CGI.Storage'
          ? (opts.storage ?? loadFixture(dir, 'dsm-storage'))
          : api === 'SYNO.Core.System'
            ? loadFixture(dir, 'dsm-info')
            : loadFixture(dir, 'dsm-utilization');
      return Promise.resolve({ status: 200, headers: {}, data: data as T, fromCache: false });
    }
    return orig<T>(url, o);
  });
  return calls;
}

export async function setup(opts: { config?: Partial<Config>; password?: string | null | undefined; now?: Date; respond?: boolean; storage?: unknown } = {}) {
  const logs: string[] = [];
  const host = await createMockHostWithSetup(server, {
    now: opts.now ?? NOW,
    prepare: (h) => {
      h.setConfig(nasConfig(opts.config));
      for (const level of ['debug', 'info', 'warn', 'error'] as const) {
        h.log[level] = (msg: string, f?: object) => void logs.push(`${msg} ${JSON.stringify(f ?? {})}`);
      }
    },
  });
  if (opts.password !== null) await host.secrets.set('password', opts.password ?? PASSWORD);
  const calls = opts.respond === false ? ({ login: 0, data: 0 }) : respondDsm(host, opts.storage === undefined ? {} : { storage: opts.storage });
  const job = (name: 'health' | 'usage' | 'compact', signal = new AbortController().signal): Promise<void> => {
    const fn = server.jobs?.[name];
    if (!fn) throw new Error(`no job ${name}`);
    return fn({ host, instance: null, signal });
  };
  return { host, job, logs, calls };
}
