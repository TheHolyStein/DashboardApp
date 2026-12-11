// The server's VAPID key pair: generated once, kept through core secrets.
import { generateVAPIDKeys } from 'web-push';
import type { HostServices } from '@dash/contract';

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

const SECRET = 'vapid';
const PLACEHOLDER_SUBJECT = 'mailto:admin@localhost';

/** The VAPID subject: the base URL when it is a valid https URL with a real host (not localhost), else a neutral placeholder. */
export function subjectFor(baseUrl: string): string {
  try {
    const u = new URL(baseUrl);
    const host = u.hostname.toLowerCase();
    if (u.protocol === 'https:' && host !== '' && host !== 'localhost') return baseUrl;
  } catch {
    /* falls through to the placeholder */
  }
  return PLACEHOLDER_SUBJECT;
}

function parse(raw: string | undefined): VapidKeys | undefined {
  if (raw === undefined) return undefined;
  try {
    const v = JSON.parse(raw) as Partial<VapidKeys>;
    return typeof v.publicKey === 'string' && typeof v.privateKey === 'string' ? { publicKey: v.publicKey, privateKey: v.privateKey } : undefined;
  } catch {
    return undefined;
  }
}

/** `keys()` is memoised, so concurrent first calls create exactly one key pair. */
export function createVapid(secrets: HostServices['secrets'], baseUrl: string): { keys(): Promise<VapidKeys>; subject: string } {
  let pending: Promise<VapidKeys> | undefined;
  const load = async (): Promise<VapidKeys> => {
    const existing = parse(await secrets.get(SECRET));
    if (existing) return existing;
    const fresh = generateVAPIDKeys();
    const keys = { publicKey: fresh.publicKey, privateKey: fresh.privateKey };
    await secrets.set(SECRET, JSON.stringify(keys));
    return keys;
  };
  return {
    subject: subjectFor(baseUrl),
    keys() {
      pending ??= load().catch((err: unknown) => {
        pending = undefined; // a failed attempt is retried by the next call
        throw err;
      });
      return pending;
    },
  };
}
