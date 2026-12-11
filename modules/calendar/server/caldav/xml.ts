import { XMLParser, XMLValidator } from 'fast-xml-parser';
import type { RawResponse } from '@dash/contract';

export const NS = {
  dav: 'DAV:',
  caldav: 'urn:ietf:params:xml:ns:caldav',
  cs: 'http://calendarserver.org/ns/',
  apple: 'http://apple.com/ns/ical/',
} as const;

/** Prefixes of the namespaces this server writes. Anything else is declared where it is used. */
const PREFIX: Record<string, string> = { [NS.dav]: 'D', [NS.caldav]: 'C', [NS.cs]: 'CS', [NS.apple]: 'A' };

export const MAX_XML_BYTES = 1_000_000;

/** An error that DAV clients get as a plain status (and, for preconditions, an XML error body). */
export class DavError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly precondition?: { ns: string; name: string },
  ) {
    super(message);
  }
}

export interface XNode {
  /** Namespace URI ('' when none). Matching is by URI: clients choose their own prefixes. */
  ns: string;
  name: string;
  attrs: Record<string, string>;
  text: string;
  children: XNode[];
}

const parser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  processEntities: false,
  htmlEntities: false,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
});

/** The five predefined entities and character references; every other `&name;` stays as written. */
export function decodeEntities(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e: string) => {
    switch (e) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
    }
  });
}

type RawItem = Record<string, unknown>;

function convert(item: RawItem, scope: Map<string, string>): XNode | null {
  const key = Object.keys(item).find((k) => k !== ':@' && k !== '#text' && !k.startsWith('?') && !k.startsWith('!'));
  if (key === undefined) return null;
  const rawAttrs = (item[':@'] ?? {}) as Record<string, string>;
  const inner = new Map(scope);
  const attrs: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawAttrs)) {
    const name = k.slice(2);
    if (name === 'xmlns') inner.set('', decodeEntities(v));
    else if (name.startsWith('xmlns:')) inner.set(name.slice(6), decodeEntities(v));
    else attrs[name.includes(':') ? name.slice(name.indexOf(':') + 1) : name] = decodeEntities(v);
  }
  const colon = key.indexOf(':');
  const prefix = colon === -1 ? '' : key.slice(0, colon);
  const name = colon === -1 ? key : key.slice(colon + 1);
  const kids = Array.isArray(item[key]) ? (item[key] as RawItem[]) : [];
  const children: XNode[] = [];
  let text = '';
  for (const k of kids) {
    if (typeof k['#text'] === 'string') text += k['#text'];
    const c = convert(k, inner);
    if (c) children.push(c);
  }
  return { ns: inner.get(prefix) ?? '', name, attrs, text: decodeEntities(text), children };
}

/** Parses a request body. DOCTYPE and entity declarations are refused outright; entities are never expanded. */
export function parseXml(body: Buffer): XNode {
  if (body.length > MAX_XML_BYTES) throw new DavError(413, 'request body too large');
  const text = body.toString('utf8');
  if (/<!\s*(DOCTYPE|ENTITY)/i.test(text)) throw new DavError(400, 'DOCTYPE and entity declarations are not allowed');
  if (XMLValidator.validate(text) !== true) throw new DavError(400, 'malformed XML');
  let items: RawItem[];
  try {
    items = parser.parse(text) as RawItem[];
  } catch {
    throw new DavError(400, 'malformed XML');
  }
  for (const item of items) {
    const node = convert(item, new Map());
    if (node) return node;
  }
  throw new DavError(400, 'empty XML document');
}

export function child(n: XNode, ns: string, name: string): XNode | undefined {
  return n.children.find((c) => c.ns === ns && c.name === name);
}

export function childrenOf(n: XNode, ns: string, name: string): XNode[] {
  return n.children.filter((c) => c.ns === ns && c.name === name);
}

/** Escapes text and attribute values; also drops characters XML 1.0 cannot carry. */
export function esc(s: string): string {
  return s
    // eslint-disable-next-line no-control-regex -- exactly the characters XML 1.0 forbids
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** `<D:name>inner</D:name>`; `inner` must already be escaped XML. Namespaces outside the four known are declared inline. */
export function el(ns: string, name: string, inner = ''): string {
  if (!/^[A-Za-z_][\w.-]*$/.test(name)) return '';
  const known = Object.hasOwn(PREFIX, ns) ? PREFIX[ns] : undefined;
  let open: string;
  let close: string;
  if (known !== undefined) {
    open = close = `${known}:${name}`;
  } else if (ns === '') {
    open = `${name} xmlns=""`;
    close = name;
  } else {
    open = `n0:${name} xmlns:n0="${esc(ns)}"`;
    close = `n0:${name}`;
  }
  return inner === '' ? `<${open}/>` : `<${open}>${inner}</${close}>`;
}

const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  403: 'Forbidden',
  404: 'Not Found',
};
const statusLine = (status: number): string => `HTTP/1.1 ${status} ${STATUS_TEXT[status] ?? ''}`.trimEnd();

export interface PropEntry {
  ns: string;
  name: string;
  /** Escaped XML content; '' for an empty element. */
  xml: string;
}

export interface DavResponse {
  /** Already percent-encoded. */
  href: string;
  /** Either a status for the whole resource (a deleted one: 404) or property groups. */
  status?: number;
  propstats?: Array<{ status: number; props: PropEntry[] }>;
}

export const XML_HEAD = '<?xml version="1.0" encoding="utf-8"?>';
const XMLNS = Object.entries(PREFIX)
  .map(([uri, p]) => `xmlns:${p}="${uri}"`)
  .join(' ');

export function multistatus(responses: DavResponse[], extra = ''): RawResponse {
  const parts = responses.map((r) => {
    const body =
      r.status !== undefined
        ? `<D:status>${statusLine(r.status)}</D:status>`
        : (r.propstats ?? [])
            .filter((ps) => ps.props.length > 0)
            .map(
              (ps) =>
                `<D:propstat><D:prop>${ps.props.map((p) => el(p.ns, p.name, p.xml)).join('')}</D:prop><D:status>${statusLine(ps.status)}</D:status></D:propstat>`,
            )
            .join('');
    return `<D:response><D:href>${esc(r.href)}</D:href>${body}</D:response>`;
  });
  return xmlResponse(207, `<D:multistatus ${XMLNS}>${parts.join('')}${extra}</D:multistatus>`);
}

export function xmlResponse(status: number, root: string, headers: Record<string, string> = {}): RawResponse {
  return { status, headers: { 'Content-Type': 'application/xml; charset=utf-8', ...headers }, body: XML_HEAD + root };
}

/** `<D:error>` body for a failed precondition (RFC 4918 section 16). */
export function errorResponse(status: number, ns: string, name: string): RawResponse {
  return xmlResponse(status, `<D:error ${XMLNS}>${el(ns, name)}</D:error>`);
}
