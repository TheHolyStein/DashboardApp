import { DashError, type HostServices } from '@dash/contract';
import type { DiskStatus, NasAdapter, NasReading, VolumeStatus } from './adapter.js';
import type { Config } from '../manifest.js';

/** The newest version of each API this adapter knows how to read; the NAS may support more, or fewer. */
const KNOWN_VERSION = {
  'SYNO.API.Auth': 6,
  'SYNO.Storage.CGI.Storage': 1,
  'SYNO.Core.System': 3,
} as const;
type ApiName = keyof typeof KNOWN_VERSION;

/** 106 / 107: session timed out or was interrupted; 119: invalid session. All mean "log in again". */
const SESSION_ERRORS = new Set([106, 107, 119]);

interface ApiInfo {
  path: string;
  minVersion: number;
  maxVersion: number;
}

interface Envelope {
  success?: boolean;
  data?: unknown;
  error?: { code?: number };
}

class DsmError extends Error {
  constructor(readonly code: number) {
    super(`DSM error ${code}`);
  }
}

const obj = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};

/** DSM reports uptime as "hours:minutes:seconds" (hours may exceed 24). */
export function parseUptime(s: unknown): number {
  const parts = str(s).split(':').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) return 0;
  return (parts[0] as number) * 3600 + (parts[1] as number) * 60 + (parts[2] as number);
}

function volumeStatus(s: string): VolumeStatus {
  if (s === 'normal') return 'normal';
  if (s === 'degrade' || s === 'degraded') return 'degraded';
  if (s === 'crashed') return 'crashed';
  return 'unknown';
}

function ownDiskStatus(status: string): DiskStatus {
  switch (status) {
    case 'normal':
    case 'warning':
    case 'failing':
      return status;
    case 'crashed':
    case 'failed':
      return 'failed';
    default:
      return 'unknown';
  }
}

function diskStatus(status: string, smart: string): DiskStatus {
  const own = ownDiskStatus(status);
  if (own === 'failed' || own === 'failing') return own;
  // A healthy-looking disk whose SMART verdict is bad is bad.
  if (smart === 'failing' || smart === 'warning') return smart;
  return own;
}

export function mapReading(storage: unknown, info: unknown): NasReading {
  const s = obj(storage);
  const i = obj(info);
  const pools = new Map(arr(s['storagePools']).map((p) => [str(obj(p)['id']), obj(p)] as const));
  return {
    model: str(i['model'], 'NAS'),
    dsmVersion: str(i['firmware_ver']),
    uptimeSec: parseUptime(i['up_time']),
    tempC: num(i['sys_temp']),
    volumes: arr(s['volumes']).map((raw) => {
      const v = obj(raw);
      const size = obj(v['size']);
      const pool = pools.get(str(v['pool_path']));
      const id = str(v['id']);
      return {
        id,
        name: `Volume ${num(v['num_id']) ?? id}`,
        status: volumeStatus(str(v['status'])),
        usedBytes: num(size['used']) ?? 0,
        totalBytes: num(size['total']) ?? 0,
        raid: str(pool?.['raidType'] ?? pool?.['device_type'], 'unknown'),
      };
    }),
    disks: arr(s['disks']).map((raw) => {
      const d = obj(raw);
      const smart = str(d['smart_status'], 'unknown');
      return {
        id: str(d['id']),
        name: str(d['name'], str(d['id'])),
        model: str(d['model']).trim(),
        status: diskStatus(str(d['status']), smart),
        smart,
        tempC: num(d['temp']),
        badSectors: num(d['unc']),
      };
    }),
  };
}

/** Reads a Synology DSM over its Web API. The session id lives in this closure only. */
export function createDsmAdapter(): NasAdapter {
  let sid: string | undefined;
  let apis: Record<string, ApiInfo> | undefined;

  const form = (params: Record<string, string>): string => new URLSearchParams(params).toString();

  async function post(host: HostServices, cfg: Config, path: string, params: Record<string, string>): Promise<Envelope> {
    const target = cfg.address;
    if (!target) throw new DashError('invalid', 'NAS address is not configured');
    const url = `${cfg.https ? 'https' : 'http'}://${target}:${cfg.port}/webapi/${path}`;
    // POST with a form body, so the password and the session id never appear in a URL (and so never in a log).
    const res = await host.http.fetch<Envelope>(url, {
      method: 'POST',
      as: 'json',
      rule: 'lanDevice',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: form(params),
      timeoutMs: 15_000,
    });
    if (res.status >= 400) throw new DashError('upstream', `DSM answered HTTP ${res.status}`);
    return obj(res.data);
  }

  async function discover(host: HostServices, cfg: Config): Promise<Record<string, ApiInfo>> {
    if (apis) return apis;
    const res = await post(host, cfg, 'query.cgi', { api: 'SYNO.API.Info', version: '1', method: 'query', query: 'all' });
    if (res.success !== true) throw new DashError('upstream', 'DSM API discovery failed');
    const data = obj(res.data);
    const out: Record<string, ApiInfo> = {};
    for (const [name, v] of Object.entries(data)) {
      const o = obj(v);
      out[name] = { path: str(o['path']), minVersion: num(o['minVersion']) ?? 1, maxVersion: num(o['maxVersion']) ?? 1 };
    }
    apis = out;
    return out;
  }

  async function versionOf(host: HostServices, cfg: Config, api: ApiName): Promise<{ path: string; version: number }> {
    const info = (await discover(host, cfg))[api];
    if (!info || info.path === '') throw new DashError('upstream', `DSM does not offer ${api}`);
    const version = Math.min(info.maxVersion, KNOWN_VERSION[api]);
    if (version < info.minVersion) throw new DashError('upstream', `DSM ${api} needs a newer adapter`);
    return { path: info.path, version };
  }

  async function login(host: HostServices, cfg: Config): Promise<string> {
    const password = await host.secrets.get('password');
    if (!password) throw new DashError('invalid', 'NAS password is not set');
    const { path, version } = await versionOf(host, cfg, 'SYNO.API.Auth');
    const res = await post(host, cfg, path, {
      api: 'SYNO.API.Auth',
      version: String(version),
      method: 'login',
      account: cfg.account,
      passwd: password,
      session: 'Dashboard',
      format: 'sid',
    });
    const token = str(obj(res.data)['sid']);
    if (res.success !== true || token === '') {
      throw new DashError('upstream', `DSM login failed (code ${res.error?.code ?? 'unknown'})`);
    }
    sid = token;
    return token;
  }

  async function call(host: HostServices, cfg: Config, api: ApiName, method: string, extra: Record<string, string> = {}): Promise<unknown> {
    const { path, version } = await versionOf(host, cfg, api);
    const attempt = async (): Promise<unknown> => {
      const res = await post(host, cfg, path, { api, version: String(version), method, ...extra, _sid: sid ?? (await login(host, cfg)) });
      if (res.success !== true) throw new DsmError(res.error?.code ?? 0);
      return res.data;
    };
    const upstream = (e: unknown): unknown => (e instanceof DsmError ? new DashError('upstream', `DSM ${api} failed (code ${e.code})`) : e);
    try {
      return await attempt();
    } catch (e) {
      if (!(e instanceof DsmError) || !SESSION_ERRORS.has(e.code)) throw upstream(e);
    }
    // Session expired: log in once more and retry once. A second failure is an upstream error, not a loop.
    sid = undefined;
    try {
      return await attempt();
    } catch (e) {
      throw upstream(e);
    }
  }

  return {
    async read(host, cfg) {
      if (cfg.allowSelfSigned) {
        // host.http has no way to pin or skip verification for one device, and silently turning TLS checks off is not an option.
        throw new DashError('invalid', 'Self-signed certificates are not supported yet (needs certificate pinning in the host)');
      }
      const storage = await call(host, cfg, 'SYNO.Storage.CGI.Storage', 'load_info');
      const info = await call(host, cfg, 'SYNO.Core.System', 'info');
      return mapReading(storage, info);
    },
  };
}
