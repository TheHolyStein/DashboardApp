import { Parser } from 'htmlparser2';

const MAX_DEPTH = 200; // deeper elements are ignored for microdata
const MAX_TEXT = 20_000;

type Obj = Record<string, unknown>;
export interface Scan {
  ldBlocks: string[];
  title: string;
  og: Record<string, string>;
  /** First top-level `itemscope` of type Recipe, as a schema.org-shaped object. */
  microdataRecipe: Obj | null;
}

interface Open {
  prop: string | null;
  scope: Obj | null;
  text: string;
  value: string | null;
}

function put(scope: Obj, prop: string, value: unknown): void {
  const prev: unknown = scope[prop];
  scope[prop] = prev === undefined ? value : Array.isArray(prev) ? [...(prev as unknown[]), value] : [prev, value];
}

/** One pass over the page: JSON-LD script bodies, `<title>`, `og:*` meta tags and `itemprop` microdata. */
export function scanHtml(html: string): Scan {
  const scan: Scan = { ldBlocks: [], title: '', og: {}, microdataRecipe: null };
  const stack: Open[] = [];
  const scopes: Obj[] = [];
  const propFrames: Open[] = []; // open itemprop elements only: text is collected for these, not for every open element
  let ld: string | null = null;
  let inTitle = false;

  const parser = new Parser(
    {
      onopentag(name, a) {
        if (name === 'script' && (a['type'] ?? '').toLowerCase().split(';')[0]?.trim() === 'application/ld+json') ld = '';
        if (name === 'title' && !scan.title) inTitle = true;
        if (name === 'meta') {
          const key = a['property'] ?? a['name'];
          if (key && a['content'] !== undefined && /^og:/i.test(key) && scan.og[key.toLowerCase()] === undefined) scan.og[key.toLowerCase()] = a['content'];
        }
        const deep = stack.length >= MAX_DEPTH;
        const prop = deep ? null : (a['itemprop']?.trim().split(/\s+/)[0] ?? null);
        let scope: Obj | null = null;
        if (!deep && a['itemscope'] !== undefined) {
          const type = (a['itemtype'] ?? '').trim().split(/\s+/)[0]?.replace(/\/+$/, '') ?? '';
          scope = type ? { '@type': type.slice(type.lastIndexOf('/') + 1) } : {};
          const parent = scopes.at(-1);
          if (parent && prop) put(parent, prop, scope);
          else if (!parent && scope['@type'] === 'Recipe' && !scan.microdataRecipe) scan.microdataRecipe = scope;
          scopes.push(scope);
        }
        let value: string | null = null;
        if (prop && !scope) {
          if (name === 'meta') value = a['content'] ?? null;
          else if (name === 'time') value = a['datetime'] ?? a['content'] ?? null;
          else if (name === 'img' || name === 'source') value = a['src'] ?? null;
          else if (name === 'a' || name === 'link') value = a['href'] ?? a['content'] ?? null;
          else value = a['content'] ?? null;
        }
        const frame: Open = { prop, scope, text: '', value };
        stack.push(frame);
        if (prop && !scope) propFrames.push(frame);
      },
      ontext(data) {
        if (ld !== null) ld += data;
        if (inTitle) scan.title += data;
        for (const open of propFrames) if (open.text.length < MAX_TEXT) open.text += data;
      },
      onclosetag(name) {
        if (name === 'script' && ld !== null) {
          if (ld.trim()) scan.ldBlocks.push(ld);
          ld = null;
        }
        if (name === 'title') inTitle = false;
        const open = stack.pop();
        if (!open) return;
        if (open.scope) scopes.pop();
        if (propFrames.at(-1) === open) propFrames.pop();
        const parent = scopes.at(-1);
        if (open.prop && !open.scope && parent) put(parent, open.prop, open.value ?? open.text);
      },
    },
    { decodeEntities: true, recognizeSelfClosing: true },
  );
  parser.write(html);
  parser.end();
  return scan;
}
