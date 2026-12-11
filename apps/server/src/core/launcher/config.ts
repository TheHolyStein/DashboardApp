// launcher.yaml: one schema for the installer (render.ts, sees every field) and the server (the service sees only
// the fields it needs; the start/stop commands never reach it).
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

export const DASH_SERVER_PORT = 8787;
/** Port of the separate launcher-apps origin (Caddy, same host name); the web UI builds app URLs from it (review F-1). */
export function appsPortFrom(env: Record<string, string | undefined>): number {
  const raw = env.DASH_APPS_PORT;
  const n = raw !== undefined && /^\d{1,5}$/.test(raw) ? Number(raw) : 0;
  return n >= 1024 && n <= 65535 && n !== DASH_SERVER_PORT ? n : 8443;
}
export const APP_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
export const APP_USER_RE = /^[a-z][a-z0-9-]{0,30}$/;
const RESERVED_USERS = new Set(['root', 'dashboard', 'caddy']);

// Never writable by an app: system trees and the dashboard's own directories.
const FORBIDDEN_TREES = [
  '/bin', '/boot', '/dev', '/etc', '/lib', '/lib32', '/lib64', '/proc', '/root', '/run', '/sbin', '/sys', '/usr',
  '/opt/dashboard', '/var/lib/dashboard', '/var/log', '/var/cache', '/var/spool', '/var/run', '/var/backups',
  '/var/lib/systemd', '/var/lib/dpkg', '/var/lib/caddy', '/var/lib/tailscale',
];
// Too broad to hand out as such (a subdirectory is fine).
const FORBIDDEN_EXACT = ['/', '/opt', '/var', '/var/lib', '/home', '/srv', '/mnt', '/media', '/tmp', '/var/tmp'];

// eslint-disable-next-line no-control-regex -- the point is to reject control characters
const CONTROL = /[\u0000-\u001f\u007f]/;
const noControl = (s: string): boolean => !CONTROL.test(s);

const text = (max: number): z.ZodString =>
  z.string().min(1).max(max).refine(noControl, 'must not contain control characters or newlines');

export function workdirProblem(w: string): string | null {
  if (!/^\/[A-Za-z0-9._/-]+$/.test(w)) return 'must be an absolute path of letters, digits, . _ - and /';
  if (w.split('/').includes('..') || posix.normalize(w) !== w) return 'must be normalised (no "..", "//" or trailing "/")';
  if (FORBIDDEN_EXACT.includes(w)) return 'is too broad; use a subdirectory';
  if (FORBIDDEN_TREES.some((t) => w === t || w.startsWith(`${t}/`))) return 'is a system or dashboard directory';
  return null;
}

/** The field schemas, shared by the strict installer schema and the server's picked one. */
const fields = {
  id: z.string().regex(APP_ID_RE, 'must match ^[a-z][a-z0-9-]{1,31}$'),
  name: text(60),
  icon: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, 'must be a lower-case icon name').default('launch'),
  workdir: z.string().superRefine((w, ctx) => {
    const p = workdirProblem(w);
    if (p) ctx.addIssue({ code: 'custom', message: p });
  }),
  start: text(1000),
  stop: z.string().max(1000).refine(noControl, 'must not contain control characters or newlines').default(''),
  port: z
    .number()
    .int()
    .min(1024)
    .max(65535)
    .refine((p) => p !== DASH_SERVER_PORT, `must not be ${DASH_SERVER_PORT} (the dashboard)`),
  health: z
    .string()
    .regex(/^\/(?!\/)[\x21-\x7e]*$/, 'must be a path starting with a single "/", without spaces')
    .default('/'),
  startTimeoutSec: z.number().int().min(5).max(900).default(90),
  user: z
    .string()
    .regex(APP_USER_RE, 'must match ^[a-z][a-z0-9-]{0,30}$')
    .refine((u) => !RESERVED_USERS.has(u), 'must not be root, dashboard or caddy'),
  memoryMax: z.string().regex(/^[1-9][0-9]*[KMGT]?$/, 'must look like 512M or 1G').default('1G'),
  cpuQuota: z.string().regex(/^[1-9][0-9]*%$/, 'must look like 150%').default('150%'),
  minimalMode: z.boolean().default(false),
  stripPrefix: z.boolean().default(true),
  allowedUsers: z.array(text(64)).max(100).default([]),
};

const installerApp = z.object(fields).strict();
export type LauncherApp = z.infer<typeof installerApp>;

/** What the running server may know about an app: no workdir, user or commands (unknown keys are dropped). */
const serviceApp = z.object({
  id: fields.id,
  name: fields.name,
  icon: fields.icon,
  port: fields.port,
  health: fields.health,
  startTimeoutSec: fields.startTimeoutSec,
  minimalMode: fields.minimalMode,
  allowedUsers: fields.allowedUsers,
});
export type ServiceApp = z.infer<typeof serviceApp>;
export interface LauncherConfig {
  apps: ServiceApp[];
}

function uniqueness(apps: Array<{ id: string; port: number }>, ctx: z.RefinementCtx): void {
  const ids = new Set<string>();
  const ports = new Set<number>();
  apps.forEach((a, i) => {
    if (ids.has(a.id)) ctx.addIssue({ code: 'custom', path: [i, 'id'], message: `duplicate id "${a.id}"` });
    if (ports.has(a.port)) ctx.addIssue({ code: 'custom', path: [i, 'port'], message: `duplicate port ${a.port}` });
    ids.add(a.id);
    ports.add(a.port);
  });
}

const installerFile = z.object({ apps: z.array(installerApp).superRefine(uniqueness).default([]) });
const serviceFile = z.object({ apps: z.array(serviceApp).superRefine(uniqueness).default([]) });

export type ParseResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function parseWith<T>(schema: z.ZodType<T>, source: string): ParseResult<T> {
  let raw: unknown;
  try {
    raw = parseYaml(source) ?? {};
  } catch (err) {
    return { ok: false, errors: [`not valid YAML: ${err instanceof Error ? (err.message.split('\n')[0] ?? '') : String(err)}`] };
  }
  const r = schema.safeParse(raw);
  if (r.success) return { ok: true, value: r.data };
  return {
    ok: false,
    errors: r.error.issues.map((i) => `${i.path.length ? i.path.join('.') : '(file)'}: ${i.message}`),
  };
}

/** Full validation for the installer. An empty file means no apps. */
export function parseLauncherFile(source: string): ParseResult<{ apps: LauncherApp[] }> {
  return parseWith(installerFile, source);
}

/** The server's view: only the listed fields survive. */
export function parseServiceConfig(source: string): ParseResult<LauncherConfig> {
  return parseWith(serviceFile, source);
}

/** Missing file = no apps. A broken file is reported to the caller (the installer validated it already). */
export function loadLauncherConfig(path: string): ParseResult<LauncherConfig> {
  let source: string;
  try {
    source = readFileSync(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { ok: true, value: { apps: [] } };
    return { ok: false, errors: [`cannot read ${path}: ${(err as Error).message}`] };
  }
  return parseServiceConfig(source);
}

export function unitName(id: string): string {
  return `dashboard-app-${id}.service`;
}
