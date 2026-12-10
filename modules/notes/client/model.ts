/** A new server epoch (a restart) always wins, even with a lower rev; within one epoch only `rev >=` is applied. */
export function newer<T extends { epoch: string; rev: number }>(held: T | null, incoming: T): T {
  if (!held || incoming.epoch !== held.epoch || incoming.rev >= held.rev) return incoming;
  return held;
}

export interface Segment {
  text: string;
  /** True for a http(s) address: rendered as a link. Everything else is plain text. */
  link: boolean;
}

const ADDRESS = /https?:\/\/[^\s<>"'`]+/g;
const TRAILING = /[.,;:!?)\]]+$/;

/**
 * Splits note text into plain runs and http(s) addresses. The result is rendered as DOM text and anchors, never as HTML:
 * only the http(s) scheme ever becomes a link.
 */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of text.matchAll(ADDRESS)) {
    const start = m.index ?? 0;
    const address = m[0].replace(TRAILING, '');
    if (!isWebAddress(address)) continue;
    if (start > last) out.push({ text: text.slice(last, start), link: false });
    out.push({ text: address, link: true });
    last = start + address.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), link: false });
  return out;
}

function isWebAddress(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '';
  } catch {
    return false;
  }
}
