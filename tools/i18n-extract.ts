// Collects every translatable string: `t('key', 'Fallback'[, vars])` calls in the web app, ui package, module clients,
// manifests and servers, plus the notification keys modules emit from the server (`titleKey:` / `bodyKey:`).
// Keys built at run time are listed in `tools/i18n-dynamic.ts` (they cannot be read from a call site).
//
//   node tools/i18n-extract.ts          prints { key: fallback } as JSON, unparsed call sites on stderr
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const REPO_ROOT = resolve(import.meta.dirname, '..');
const EXT = /\.(ts|svelte)$/;
const SKIP = /(^|\/)(node_modules|dist|generated|test|tests|fixtures|templates|lint-fixtures)(\/|$)|\.test\.ts$|\.d\.ts$/;

function walk(dir: string, out: string[]): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    const p = join(dir, n);
    if (SKIP.test(relative(REPO_ROOT, p))) continue;
    if (statSync(p).isDirectory()) walk(p, out);
    else if (EXT.test(n)) out.push(p);
  }
}

/** The source files that can hold user-visible strings. */
export function sourceFiles(): string[] {
  const out: string[] = [];
  walk(join(REPO_ROOT, 'apps/web/src'), out);
  walk(join(REPO_ROOT, 'packages/ui/src'), out);
  for (const m of readdirSync(join(REPO_ROOT, 'modules'))) {
    walk(join(REPO_ROOT, 'modules', m, 'client'), out);
    walk(join(REPO_ROOT, 'modules', m, 'server'), out);
    out.push(...[join(REPO_ROOT, 'modules', m, 'manifest.ts')].filter((f) => { try { return statSync(f).isFile(); } catch { return false; } }));
  }
  for (const th of readdirSync(join(REPO_ROOT, 'themes'))) {
    const files: string[] = [];
    walk(join(REPO_ROOT, 'themes', th), files);
    out.push(...files.filter((f) => !/\/strings\.ts$/.test(f)));
  }
  return out.sort();
}

/** Reads a quoted string at `i` (', " or a `${}`-free template); returns [value, next index] or null. */
function readString(src: string, i: number): [string, number] | null {
  const q = src[i];
  if (q !== "'" && q !== '"' && q !== '`') return null;
  let out = '';
  for (let j = i + 1; j < src.length; j++) {
    const c = src[j]!;
    if (c === '\\') {
      const n = src[j + 1] ?? '';
      out += n === 'n' ? '\n' : n === 't' ? '\t' : n;
      j++;
    } else if (c === q) return [out, j + 1];
    else if (q === '`' && c === '$' && src[j + 1] === '{') return null;
    else if (c === '\n' && q !== '`') return null;
    else out += c;
  }
  return null;
}

const ws = (src: string, i: number): number => {
  while (i < src.length && /\s/.test(src[i]!)) i++;
  return i;
};

/** A string literal or `'a' + 'b'` concatenation; null when anything else is there. */
function readStringExpr(src: string, start: number): [string, number] | null {
  let i = ws(src, start);
  let value = '';
  for (;;) {
    const s = readString(src, i);
    if (!s) return null;
    value += s[0];
    i = ws(src, s[1]);
    if (src[i] === '+') {
      i = ws(src, i + 1);
      continue;
    }
    break;
  }
  // the expression must end at an argument boundary
  return src[i] === ',' || src[i] === ')' ? [value, i] : null;
}

export interface Found {
  key: string;
  fallback: string;
  file: string;
}
export interface Unparsed {
  file: string;
  line: number;
  text: string;
  /** The key argument as written, e.g. `` `m.weather.condition.${c}` ``; the dynamic-key table is checked against it. */
  expr: string;
}

const CALL = /(?<![\w$])(?:[\w$]+\.)?t\(/g;
// Key/fallback pairs kept in tables and passed to t() later: `['k', 'm.cal.view.day', 'Day']`, `{ key: 'm.x.y', label: 'Z' }`.
const PAIR = /(['"])((?:m|module)\.[\w.-]+)\1\s*,\s*(['"])((?:\\.|(?!\3)[^\\\n])*)\3/g;
const KEY_LABEL = /\bkey:\s*(['"])((?:m|module)\.[\w.-]+)\1\s*,\s*(?:label|text|title):\s*(['"])((?:\\.|(?!\3)[^\\\n])*)\3/g;
const NOTIFY_KEY = /\b(?:titleKey|bodyKey)\s*:\s*(['"])([^'"]+)\1/g;

export function scan(file: string, src: string, found: Found[], unparsed: Unparsed[]): void {
  const rel = relative(REPO_ROOT, file);
  const lineOf = (idx: number): number => src.slice(0, idx).split('\n').length;
  for (const m of src.matchAll(CALL)) {
    const at = m.index + m[0].length;
    const k = readString(src, ws(src, at));
    const line = src.slice(m.index, m.index + 90).split('\n')[0]!;
    const expr = src.slice(ws(src, at), Math.min(src.length, ws(src, at) + 200)).match(/^(?:[^,()]|\([^()]*\))*/)?.[0].trim() ?? '';
    if (!k) {
      unparsed.push({ file: rel, line: lineOf(m.index), text: line, expr });
      continue;
    }
    const after = ws(src, k[1]);
    if (src[after] !== ',') {
      // `t('key')` with no fallback is not a valid call; ignore things like `t('x')` from unrelated helpers
      unparsed.push({ file: rel, line: lineOf(m.index), text: line, expr });
      continue;
    }
    const fb = readStringExpr(src, after + 1);
    if (!fb) {
      unparsed.push({ file: rel, line: lineOf(m.index), text: line, expr });
      continue;
    }
    found.push({ key: k[0], fallback: fb[0], file: rel });
  }
  for (const re of [PAIR, KEY_LABEL]) {
    for (const m of src.matchAll(re)) {
      // the preceding text tells a `t('k', 'Fallback')` call (already found) from a table row
      if (/\bt\(\s*$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue;
      found.push({ key: m[2]!, fallback: m[4]!.replace(/\\(.)/g, '$1'), file: rel });
    }
  }
  for (const m of src.matchAll(NOTIFY_KEY)) {
    found.push({ key: m[2]!, fallback: '', file: rel + ':notify' });
  }
}

export function extract(): { strings: Map<string, string>; notifyKeys: Set<string>; unparsed: Unparsed[]; conflicts: string[] } {
  const found: Found[] = [];
  const unparsed: Unparsed[] = [];
  for (const f of sourceFiles()) scan(f, readFileSync(f, 'utf8'), found, unparsed);
  // the core server's notifications (launcher, links) carry keys too; only those are read from there
  const core: string[] = [];
  walk(join(REPO_ROOT, 'apps/server/src/core'), core);
  for (const f of core) scan(f, readFileSync(f, 'utf8'), found, []);
  found.splice(0, found.length, ...found.filter((x) => !x.file.startsWith('apps/server/') || x.file.endsWith(':notify')));
  const strings = new Map<string, string>();
  const notifyKeys = new Set<string>();
  const conflicts: string[] = [];
  for (const f of found) {
    if (f.file.endsWith(':notify')) {
      notifyKeys.add(f.key);
      continue;
    }
    const prev = strings.get(f.key);
    if (prev !== undefined && prev !== f.fallback) conflicts.push(`${f.key}: "${prev}" vs "${f.fallback}" (${f.file})`);
    else strings.set(f.key, f.fallback);
  }
  return { strings, notifyKeys, unparsed, conflicts };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { strings, notifyKeys, unparsed, conflicts } = extract();
  console.log(JSON.stringify(Object.fromEntries([...strings].sort(([a], [b]) => a.localeCompare(b))), null, 2));
  console.error(`${strings.size} keys, ${notifyKeys.size} notification keys, ${unparsed.length} call sites with run-time keys/fallbacks, ${conflicts.length} conflicts`);
  for (const u of unparsed) console.error(`unparsed ${u.file}:${u.line}  ${u.text.trim()}`);
  for (const c of conflicts) console.error(`conflict ${c}`);
}
