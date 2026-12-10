import { createHash } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import { DashError } from '@dash/contract';
import type { FeedItem } from '../manifest.js';
import { cleanText, safeHttpUrl } from './sanitize.js';

export type { FeedItem } from '../manifest.js';

/** At most this many entries of one feed are looked at; the rest is ignored. */
export const MAX_ITEMS_PER_FEED = 200;
const TITLE_MAX = 200;
const SUMMARY_MAX = 300;

/** A parsed item plus the remote image candidate (resolved, `http(s)` only). The caller fetches it; the browser never sees it. */
export interface ParsedItem extends FeedItem {
  imageUrl: string | null;
}

// Entities are never expanded by the parser (a DOCTYPE cannot define any: no bomb, no external entity); the text helpers decode them.
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: false,
  isArray: (name) => name === 'item' || name === 'entry' || name === 'link' || name === 'enclosure' || name === 'media:thumbnail' || name === 'media:content',
});

type Node = unknown;

function isRecord(n: Node): n is Record<string, unknown> {
  return typeof n === 'object' && n !== null && !Array.isArray(n);
}

/** The text of a node that may be a string, a number, or an element with attributes (`#text`). */
function textOf(n: Node): string {
  if (typeof n === 'string') return n;
  if (typeof n === 'number') return String(n);
  if (Array.isArray(n)) return textOf(n[0]);
  if (isRecord(n)) return typeof n['#text'] === 'string' ? n['#text'] : '';
  return '';
}

const attrOf = (n: Node, name: string): string => (isRecord(n) && typeof n[`@_${name}`] === 'string' ? (n[`@_${name}`] as string) : '');

const asArray = (n: Node): Node[] => (Array.isArray(n) ? n : n === undefined || n === null ? [] : [n]);

/** One pass of XML entity decoding, only to look inside escaped HTML for an `<img>`. */
function decodeOnce(s: string): string {
  return s.replace(/&(lt|gt|quot|apos|amp|#\d{1,6}|#x[0-9a-f]{1,6});/gi, (m, e: string) => {
    const lower = e.toLowerCase();
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower === 'amp') return '&';
    const code = lower.startsWith('#x') ? parseInt(lower.slice(2), 16) : parseInt(lower.slice(1), 10);
    return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });
}

function dateOf(raw: string): string | null {
  if (!raw) return null;
  const ms = Date.parse(raw);
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  return y >= 1990 && y <= 2200 ? d.toISOString() : null;
}

function linkOf(node: Record<string, unknown>, base: string): string | null {
  for (const l of asArray(node['link'])) {
    if (typeof l === 'string') {
      const u = safeHttpUrl(l, base);
      if (u) return u;
    } else if (isRecord(l)) {
      const rel = attrOf(l, 'rel');
      if (rel !== '' && rel !== 'alternate') continue;
      const u = safeHttpUrl(attrOf(l, 'href') || textOf(l), base);
      if (u) return u;
    }
  }
  return null;
}

const IMG_EXT = /\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i;

function imageOf(node: Record<string, unknown>, html: string, base: string): string | null {
  for (const e of asArray(node['enclosure'])) {
    const type = attrOf(e, 'type');
    const url = attrOf(e, 'url');
    if (url && (type.startsWith('image/') || (type === '' && IMG_EXT.test(url)))) {
      const u = safeHttpUrl(url, base);
      if (u) return u;
    }
  }
  for (const key of ['media:thumbnail', 'media:content'] as const) {
    for (const m of asArray(node[key])) {
      const type = attrOf(m, 'type');
      const medium = attrOf(m, 'medium');
      const url = attrOf(m, 'url');
      if (!url) continue;
      if (key === 'media:content' && !(medium === 'image' || type.startsWith('image/') || IMG_EXT.test(url))) continue;
      const u = safeHttpUrl(url, base);
      if (u) return u;
    }
  }
  const m = /<img\b[^>]*?\ssrc\s*=\s*["']([^"']{1,2000})["']/i.exec(decodeOnce(html));
  return m?.[1] ? safeHttpUrl(m[1], base) : null;
}

const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

function mapItem(node: Node, feedUrl: string, feedTitle: string): ParsedItem | null {
  if (!isRecord(node)) return null;
  const link = linkOf(node, feedUrl);
  const body = textOf(node['content:encoded']) || textOf(node['content']);
  const descRaw = textOf(node['description']) || textOf(node['summary']) || body;
  const summary = cleanText(descRaw, SUMMARY_MAX);
  let title = cleanText(textOf(node['title']), TITLE_MAX);
  if (!title) title = summary ? cleanText(summary, 80) : (link ?? '');
  if (!title) return null;
  const guid = cleanText(textOf(node['guid']) || textOf(node['id']), 500);
  const date = dateOf(
    textOf(node['pubDate']) || textOf(node['published']) || textOf(node['dc:date']) || textOf(node['updated']) || textOf(node['date']),
  );
  return {
    id: sha256(guid || link || title),
    feedTitle,
    title,
    link,
    summary,
    publishedAt: date,
    imageHash: null,
    imageUrl: imageOf(node, `${body}${descRaw}`, feedUrl),
  };
}

/** RSS 2.0, Atom 1.0 and RSS 1.0 (RDF). Throws `DashError('upstream')` when the document is none of them. */
export function parseFeed(xml: string, feedUrl: string): { title: string; items: ParsedItem[] } {
  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch {
    throw new DashError('upstream', 'feed is not valid XML');
  }
  if (!isRecord(doc)) throw new DashError('upstream', 'feed is not valid XML');

  let head: Record<string, unknown> | undefined;
  let entries: Node[];
  const rss = doc['rss'];
  const atom = doc['feed'];
  const rdf = doc['rdf:RDF'];
  if (isRecord(rss) && isRecord(rss['channel'])) {
    head = rss['channel'];
    entries = asArray(head['item']);
  } else if (isRecord(atom)) {
    head = atom;
    entries = asArray(atom['entry']);
  } else if (isRecord(rdf)) {
    head = isRecord(rdf['channel']) ? rdf['channel'] : {};
    entries = asArray(rdf['item']);
  } else {
    throw new DashError('upstream', 'not an RSS or Atom feed');
  }

  let host = '';
  try {
    host = new URL(feedUrl).hostname;
  } catch {
    // feedUrl is validated by the caller
  }
  const title = cleanText(textOf(head['title']), 100) || host;
  const seen = new Set<string>();
  const items: ParsedItem[] = [];
  for (const node of entries.slice(0, MAX_ITEMS_PER_FEED)) {
    const item = mapItem(node, feedUrl, title);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return { title, items };
}

/** Feed bytes to text: BOM, then the XML declaration's encoding, then the Content-Type charset, else UTF-8. */
export function decodeFeedBytes(bytes: Uint8Array, contentType = ''): string {
  let label: string;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) label = 'utf-8';
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) label = 'utf-16le';
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be';
  else {
    const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
    const decl = /^\s*<\?xml[^>]*\bencoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head);
    const header = /charset\s*=\s*["']?([A-Za-z0-9._-]+)/i.exec(contentType);
    label = decl?.[1] ?? header?.[1] ?? 'utf-8';
  }
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}
