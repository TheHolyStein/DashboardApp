import { z } from 'zod';
import { events, type EventName } from './events.js';
import { queries, type QueryName } from './queries.js';
import { findSecretFields } from './secrets.js';
import { GRID_COLUMNS, ID_RE, type ModuleId, type TileSize } from './ids.js';

export interface JobSpec {
  name: string;                         // unique within module
  intervalSec: number;                  // >= 5
  mode: 'always' | 'whenViewed';
  per: 'instance' | 'module';
  timeoutSec?: number;                  // default 30
}
export type OutboundRule =
  | { kind: 'host'; host: string }      // exact hostname, https only
  | { kind: 'publicUrl' }               // user-supplied URL, must resolve public
  | { kind: 'lanDevice' };              // admin-configured private address
export interface RootMount { prefix: string; auth: 'session' | 'appPassword' }
export interface ModuleManifest<
  S extends z.ZodType = z.ZodType,      // per-instance settings
  C extends z.ZodType = z.ZodType       // module-wide admin config
> {
  id: ModuleId;
  name: string;                         // English fallback; shown via t(`module.${id}.name`, name)
  description: string;
  version: string;                      // semver
  icon: string;                         // icon key, see theme.ts ICON_KEYS or module-provided svg key
  scope: 'user' | 'shared';
  multiInstance: boolean;
  tile: { default: TileSize; min: TileSize; max: TileSize; staleAfterSec?: number };
  settings: S;
  config: C;
  levels: ReadonlyArray<'view' | 'edit'>;   // which grants make sense
  jobs: ReadonlyArray<JobSpec>;
  publishes: ReadonlyArray<EventName>;
  subscribes: ReadonlyArray<EventName>;
  outbound: ReadonlyArray<OutboundRule>;
  rootMounts?: ReadonlyArray<RootMount>;    // core allowlists these per module id
  // Names the module reads with host.secrets.get(name). The admin settings screen renders a write-only
  // password input per entry (PUT /api/admin/modules/:id/secrets/:name); values are never readable back.
  // Config fields with the `secret` widget are declared implicitly (name = dotted config path).
  secrets?: ReadonlyArray<{ name: string; label: string }>;
  /** Cross-module queries this module answers (`ModuleServer.answer`). */
  provides?: ReadonlyArray<QueryName>;
  /** Cross-module queries this module asks via `host.query`. */
  queries?: ReadonlyArray<QueryName>;
  /** Full page reached from the top bar at `?p=<id>`; title key is `module.<id>.page`. */
  page?: { order: number; title: string; icon: string };
  /** Grant for members without a stored permission row. */
  defaultLevel?: 'view' | 'edit';
}
export const SECRET_NAME_RE = /^[A-Za-z][A-Za-z0-9._-]{0,63}$/;

export const SEMVER_RE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;

function sizeWithin(size: TileSize, lo: TileSize, hi: TileSize): boolean {
  return size.w >= lo.w && size.h >= lo.h && size.w <= hi.w && size.h <= hi.h;
}

// Returns human-readable problems; [] means valid.
export function validateManifest(m: ModuleManifest): string[] {
  const problems: string[] = [];

  if (!ID_RE.test(m.id)) problems.push(`id "${m.id}" does not match ${ID_RE}`);
  if (!SEMVER_RE.test(m.version)) problems.push(`version "${m.version}" is not semver`);

  const { tile } = m;
  if (!sizeWithin(tile.default, tile.min, tile.max)) {
    problems.push('tile must satisfy min <= default <= max');
  }
  if (tile.max.w > GRID_COLUMNS) {
    problems.push(`tile max width ${tile.max.w} exceeds ${GRID_COLUMNS} grid columns`);
  }

  for (const [label, size] of [['default', tile.default], ['min', tile.min], ['max', tile.max]] as const) {
    if (!(size.w >= 1 && size.h >= 1)) problems.push(`tile ${label} size must be at least 1x1`);
  }

  const seenJobs = new Set<string>();
  for (const job of m.jobs) {
    if (seenJobs.has(job.name)) problems.push(`duplicate job name "${job.name}"`);
    seenJobs.add(job.name);
    if (job.intervalSec < 5) problems.push(`job "${job.name}" intervalSec must be >= 5`);
    if (job.timeoutSec !== undefined && !(job.timeoutSec > 0)) problems.push(`job "${job.name}" timeoutSec must be > 0`);
  }

  for (const rule of m.outbound) {
    if (rule.kind === 'host' && /[:/]/.test(rule.host)) {
      problems.push(`host rule "${rule.host}" must be a bare hostname (no scheme or path)`);
    }
  }

  const seenSecrets = new Set<string>();
  for (const sec of m.secrets ?? []) {
    if (!SECRET_NAME_RE.test(sec.name)) problems.push(`secret name "${sec.name}" does not match ${SECRET_NAME_RE}`);
    if (seenSecrets.has(sec.name)) problems.push(`duplicate secret name "${sec.name}"`);
    seenSecrets.add(sec.name);
  }

  for (const name of [...m.publishes, ...m.subscribes]) {
    if (!Object.hasOwn(events, name)) problems.push(`unknown event "${name}"`);
  }

  for (const name of [...(m.provides ?? []), ...(m.queries ?? [])]) {
    if (!Object.hasOwn(queries, name)) problems.push(`unknown query "${name}"`);
  }
  if (m.page && !Number.isInteger(m.page.order)) problems.push('page.order must be an integer');
  if (m.defaultLevel && !m.levels.includes(m.defaultLevel)) problems.push(`defaultLevel "${m.defaultLevel}" not in levels`);

  if (!(m.settings instanceof z.ZodObject)) problems.push('settings must be a z.object');
  if (!(m.config instanceof z.ZodObject)) problems.push('config must be a z.object');

  // Secrets: instance settings are stored in plaintext and shown to every viewer of a shared page, so the `secret`
  // widget is not allowed there. In module config a secret is written to host.secrets under its dotted path.
  if (m.settings instanceof z.ZodObject) {
    for (const f of findSecretFields(m.settings)) problems.push(`settings field "${f.path}" uses the secret widget; instance settings are not secret storage (declare it in manifest.secrets)`);
  }
  if (m.config instanceof z.ZodObject) {
    for (const f of findSecretFields(m.config)) {
      if (!f.plain) problems.push(`config field "${f.path}" uses the secret widget below a union, list, record, tuple, pipe, intersection or lazy schema; a config secret must be a plain object field`);
      else if (!SECRET_NAME_RE.test(f.path)) problems.push(`config secret field "${f.path}" does not match ${SECRET_NAME_RE}`);
    }
  }

  return problems;
}
