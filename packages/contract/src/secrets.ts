// Schema walkers shared by manifest validation (contract) and the admin routes (server): which zod fields carry
// `.meta({ widget: 'secret' })` and which are `.meta({ hidden: true })`.
// The secret walk fails closed: it descends into every container type of zod v4 (and, for types it does not know,
// into every schema found in `_zod.def`), so a secret cannot hide under a union, record, tuple, pipe, lazy, ...
import { z } from 'zod';

export interface SecretField {
  /** Dotted path (`a.b`); list/record/tuple elements are written `a[]`, union options keep the parent path. */
  path: string;
  label: string;
  /**
   * True only on a plain object path: object -> object -> field, with optional/nullable/default wrappers allowed.
   * Only those can be stored as a host.secret named by the path. Anything else (array, union, record, tuple, pipe,
   * lazy, intersection, ...) is not plain.
   */
  plain: boolean;
}

type Def = Record<string, unknown> & { type?: string };
const defOf = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def;
const isSchema = (v: unknown): v is z.ZodType => typeof v === 'object' && v !== null && '_zod' in v;
const PLAIN_WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'nonoptional']);
const MAX_DEPTH = 64;

/** Schemas directly below `s`, with the path segment each adds and whether it keeps a plain object path. */
function children(s: z.ZodType, path: string): Array<{ schema: z.ZodType; path: string; plain: boolean }> {
  const d = defOf(s);
  const sub = (k: string): string => (path === '' ? k : `${path}.${k}`);
  const out: Array<{ schema: z.ZodType; path: string; plain: boolean }> = [];
  if (d.type === 'object' && typeof d.shape === 'object' && d.shape !== null) {
    for (const [k, v] of Object.entries(d.shape as Record<string, unknown>)) if (isSchema(v)) out.push({ schema: v, path: sub(k), plain: true });
    if (isSchema(d.catchall)) out.push({ schema: d.catchall, path: `${path}[]`, plain: false });
    return out;
  }
  if (d.type !== undefined && PLAIN_WRAPPERS.has(d.type) && isSchema(d.innerType)) {
    return [{ schema: d.innerType, path, plain: true }];
  }
  if (d.type === 'lazy' && typeof d.getter === 'function') {
    try {
      const inner: unknown = (d.getter as () => unknown)();
      if (isSchema(inner)) out.push({ schema: inner, path, plain: false });
    } catch {
      /* a getter that throws has nothing to walk */
    }
    return out;
  }
  // Everything else (array, tuple, union, discriminatedUnion, intersection, record, map, set, pipe, catch, transform
  // wrappers, unknown future types): every schema found in the definition, never plain.
  const seg = d.type === 'array' || d.type === 'tuple' || d.type === 'record' || d.type === 'map' || d.type === 'set' ? `${path}[]` : path;
  const visit = (v: unknown, depth: number): void => {
    if (depth > 3) return;
    if (isSchema(v)) out.push({ schema: v, path: seg, plain: false });
    else if (Array.isArray(v)) for (const x of v) visit(x, depth + 1);
    else if (typeof v === 'object' && v !== null) for (const x of Object.values(v)) visit(x, depth + 1);
  };
  for (const [k, v] of Object.entries(d)) if (k !== 'type' && k !== 'checks') visit(v, 0);
  return out;
}

/** All `secret`-widget fields reachable anywhere in `schema` (the root is usually a z.object). */
export function findSecretFields(schema: z.ZodType): SecretField[] {
  const out: SecretField[] = [];
  const onPath = new Set<z.ZodType>();
  const walk = (s: z.ZodType, path: string, plain: boolean, label: string | undefined, depth: number): void => {
    if (depth > MAX_DEPTH || onPath.has(s)) return; // recursion (lazy) cannot add new fields
    const meta = z.globalRegistry.get(s) as { widget?: unknown; label?: unknown } | undefined;
    const lbl = label ?? (typeof meta?.label === 'string' ? meta.label : undefined);
    if (meta?.widget === 'secret' && path !== '') out.push({ path, label: lbl ?? path, plain });
    onPath.add(s);
    for (const c of children(s, path)) {
      const isField = defOf(s).type === 'object';
      walk(c.schema, c.path, plain && c.plain, isField ? undefined : lbl, depth + 1);
    }
    onPath.delete(s);
  };
  walk(schema, '', true, undefined, 0);
  const seen = new Set<string>();
  return out.filter((f) => !seen.has(`${f.path}|${f.plain}`) && seen.add(`${f.path}|${f.plain}`));
}

/** True when the schema (or a wrapper below it) is marked `.meta({ hidden: true })`. */
export function isHiddenField(field: z.ZodType): boolean {
  for (let cur: z.ZodType | undefined = field; cur; ) {
    if ((z.globalRegistry.get(cur) as { hidden?: unknown } | undefined)?.hidden === true) return true;
    const d = defOf(cur);
    cur = d.type !== undefined && PLAIN_WRAPPERS.has(d.type) && isSchema(d.innerType) ? d.innerType : undefined;
  }
  return false;
}

/** Top-level keys marked `.meta({ hidden: true })`. */
export function hiddenKeys(schema: z.ZodType): string[] {
  const shape = defOf(schema).shape;
  if (typeof shape !== 'object' || shape === null) return [];
  return Object.entries(shape as Record<string, unknown>)
    .filter(([, f]) => isSchema(f) && isHiddenField(f))
    .map(([k]) => k);
}
