// Module secrets that the admin UI writes. A module declares names in `manifest.secrets`; config fields with the
// `secret` widget are declared implicitly (name = dotted config path). Neither ever lives in `module_state.config`.
import { z } from 'zod';
import type BetterSqlite3 from 'better-sqlite3';
import type { ModuleManifest } from '@dash/contract';
import type { LoggerLike, LoadedModule } from './modules/deps.js';

export interface SecretDecl {
  name: string;
  label: string;
}

type Rec = Record<string, unknown>;
interface AnyDef {
  type?: string;
  innerType?: z.ZodType;
  shape?: Record<string, z.ZodType>;
}
const defOf = (s: z.ZodType): AnyDef => (s as unknown as { _zod: { def: AnyDef } })._zod.def;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `secret`-widget string fields of a config schema (nested objects included; lists are not traversed). */
export function secretFieldDecls(config: z.ZodType, prefix = ''): SecretDecl[] {
  const out: SecretDecl[] = [];
  const shape = defOf(config).shape;
  if (!shape) return out;
  for (const [key, field] of Object.entries(shape)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    let cur: z.ZodType | undefined = field;
    let widget: string | undefined;
    let label: string | undefined;
    while (cur) {
      const meta = z.globalRegistry.get(cur) as { widget?: unknown; label?: unknown } | undefined;
      if (meta?.widget === 'secret' && widget === undefined) widget = 'secret';
      if (typeof meta?.label === 'string' && label === undefined) label = meta.label;
      const d = defOf(cur);
      if (d.type === 'object') {
        out.push(...secretFieldDecls(cur, path));
        break;
      }
      cur = d.type === 'optional' || d.type === 'nullable' || d.type === 'default' || d.type === 'prefault' ? d.innerType : undefined;
    }
    if (widget) out.push({ name: path, label: label ?? path });
  }
  return out;
}

/** Everything the admin may write for this module: manifest names plus `secret`-widget config paths. */
export function declaredSecrets(manifest: Pick<ModuleManifest, 'secrets' | 'config'>): SecretDecl[] {
  const seen = new Map<string, SecretDecl>();
  for (const d of [...(manifest.secrets ?? []), ...secretFieldDecls(manifest.config)]) if (!seen.has(d.name)) seen.set(d.name, d);
  return [...seen.values()];
}

/** Returns a copy of `config` without the given dotted paths (empty groups left in place). */
export function stripSecretPaths(config: unknown, schema: z.ZodType): unknown {
  if (!isRec(config)) return config;
  const copy = structuredClone(config);
  for (const { name } of secretFieldDecls(schema)) {
    const parts = name.split('.');
    let cur: unknown = copy;
    for (const p of parts.slice(0, -1)) cur = isRec(cur) ? cur[p] : undefined;
    if (isRec(cur)) delete cur[parts[parts.length - 1]!];
  }
  return copy;
}

const getAt = (obj: unknown, path: string): unknown => {
  let cur = obj;
  for (const p of path.split('.')) cur = isRec(cur) ? cur[p] : undefined;
  return cur;
};

/**
 * Startup migration: plaintext values that older versions stored in `module_state.config` for `secret`-widget
 * fields move into `host.secrets` (unless a secret of that name already exists) and are removed from the row.
 * Failed modules (schema unknown) are skipped. Failures are logged without values and leave the row untouched.
 */
export async function migrateConfigSecrets(
  db: BetterSqlite3.Database,
  modules: readonly LoadedModule[],
  logger: LoggerLike,
): Promise<void> {
  for (const mod of modules) {
    if (mod.failed !== undefined) continue;
    const decls = secretFieldDecls(mod.server.manifest.config);
    if (decls.length === 0) continue;
    const raw = db.prepare('SELECT config FROM module_state WHERE module_id = ?').pluck().get(mod.id) as string | undefined;
    if (!raw) continue;
    try {
      const stored: unknown = JSON.parse(raw);
      const moves = decls.filter((d) => getAt(stored, d.name) !== undefined);
      if (moves.length === 0) continue;
      for (const d of moves) {
        const v = getAt(stored, d.name);
        if (typeof v === 'string' && v !== '' && (await mod.host.secrets.get(d.name)) === undefined) {
          await mod.host.secrets.set(d.name, v);
        }
      }
      db.prepare('UPDATE module_state SET config = ? WHERE module_id = ?').run(
        JSON.stringify(stripSecretPaths(stored, mod.server.manifest.config)),
        mod.id,
      );
      logger.info({ module: mod.id, moved: moves.map((m) => m.name) }, 'moved config secrets to host.secrets');
    } catch (err) {
      logger.error({ module: mod.id, err: err instanceof Error ? err.message : String(err) }, 'config secret migration failed');
    }
  }
}
