// Schema walkers shared by manifest validation (contract) and the admin routes (server): which zod fields carry
// `.meta({ widget: 'secret' })` and which are `.meta({ hidden: true })`.
import { z } from 'zod';

export interface SecretField {
  /** Dotted path (`a.b`); list elements are written `a[].b`. */
  path: string;
  label: string;
  /** True when the field sits inside an array (the walkers of the server cannot store those). */
  inList: boolean;
}

interface AnyDef {
  type?: string;
  innerType?: z.ZodType;
  element?: z.ZodType;
  shape?: Record<string, z.ZodType>;
}
const defOf = (s: z.ZodType): AnyDef => (s as unknown as { _zod: { def: AnyDef } })._zod.def;
const WRAPPERS = new Set(['optional', 'nullable', 'default', 'prefault', 'readonly', 'nonoptional']);

/** All `secret`-widget fields of an object schema, nested objects and arrays included. */
export function findSecretFields(schema: z.ZodType, prefix = '', inList = false): SecretField[] {
  const out: SecretField[] = [];
  const shape = defOf(schema).shape;
  if (!shape) return out;
  for (const [key, field] of Object.entries(shape)) {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    let cur: z.ZodType | undefined = field;
    let secret = false;
    let label: string | undefined;
    let list = inList;
    while (cur) {
      const meta = z.globalRegistry.get(cur) as { widget?: unknown; label?: unknown } | undefined;
      if (meta?.widget === 'secret') secret = true;
      if (typeof meta?.label === 'string' && label === undefined) label = meta.label;
      const d = defOf(cur);
      if (d.type === 'object') {
        out.push(...findSecretFields(cur, path, list));
        break;
      }
      if (d.type === 'array' && d.element) {
        list = true;
        let el: z.ZodType = d.element;
        for (let m = z.globalRegistry.get(el) as { widget?: unknown } | undefined; ; ) {
          if (m?.widget === 'secret') secret = true;
          const ed = defOf(el);
          if (ed.type === 'object') {
            out.push(...findSecretFields(el, `${path}[]`, true));
            break;
          }
          if (!ed.innerType || !WRAPPERS.has(ed.type ?? '')) break;
          el = ed.innerType;
          m = z.globalRegistry.get(el) as { widget?: unknown } | undefined;
        }
        break;
      }
      cur = d.type !== undefined && WRAPPERS.has(d.type) ? d.innerType : undefined;
    }
    if (secret) out.push({ path, label: label ?? path, inList: list });
  }
  return out;
}

/** Top-level keys marked `.meta({ hidden: true })`. */
export function hiddenKeys(schema: z.ZodType): string[] {
  const shape = defOf(schema).shape ?? {};
  return Object.entries(shape)
    .filter(([, field]) => {
      for (let cur: z.ZodType | undefined = field; cur; cur = defOf(cur).innerType) {
        if ((z.globalRegistry.get(cur) as { hidden?: unknown } | undefined)?.hidden === true) return true;
      }
      return false;
    })
    .map(([key]) => key);
}
