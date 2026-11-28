import { formatRelative } from '@dash/ui';
import type { Translate } from '@dash/contract';
import type { Stamp } from '../manifest.js';

/** Thumbnails and images come only from this module's own route; a hash is never anything but 64 hex characters. */
export function imageSrc(hash: string | null | undefined, thumb: boolean): string | null {
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  return `/api/m/rss/img/${hash}${thumb ? '?thumb=1' : ''}`;
}

export const relativeTime = (iso: string | null, now: Date, t: Translate): string => (iso ? formatRelative(iso, now, t) : '');

/** Only absolute http(s) links become anchors (the server already guarantees it; this is the second lock). */
export const safeLink = (link: string | null): string | null => (link && /^https?:\/\//i.test(link) ? link : null);

/** A payload of another boot always wins (a restart can lower the revision); of the same boot, only one that is not older. */
export const accepts = (held: Stamp | null | undefined, incoming: Stamp): boolean =>
  !held || held.epoch !== incoming.epoch || incoming.rev >= held.rev;
