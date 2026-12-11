// Push subscriptions: the endpoint allowlist and the table behind `push_subscriptions`.
import { createECDH } from 'node:crypto';
import type BetterSqlite3 from 'better-sqlite3';
import { DashError, type UserId } from '@dash/contract';
import { uuidv7 } from '../ids.js';

export const MAX_DEVICES = 20;
export const MAX_FAILURES = 5;
export const ENDPOINT_MAX = 500;
export const UA_MAX = 200;

/** Hosts that match exactly. */
const EXACT_HOSTS = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com']);
/** `x.push.apple.com` and `x.notify.windows.com` (at least one label in front; the bare domain is not a push host). */
const SUFFIXES = ['.push.apple.com', '.notify.windows.com'];

/**
 * The parsed endpoint when it is an https URL on the default port, without credentials, on one of the known push
 * services; otherwise null. Suffixes are matched on label boundaries: `evilpush.apple.com.example.org` is rejected.
 */
export function isAllowedPushEndpoint(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return null;
  const host = u.hostname.toLowerCase();
  if (EXACT_HOSTS.has(host)) return u;
  for (const suffix of SUFFIXES) {
    if (host.length > suffix.length && host.endsWith(suffix) && !host.startsWith('.')) return u;
  }
  return null;
}

/** p256dh: an uncompressed P-256 point that is really on the curve (65 bytes); auth: 16 bytes. Both unpadded base64url. */
export function validSubscriptionKeys(p256dh: string, auth: string): boolean {
  try {
    const pub = Buffer.from(p256dh, 'base64url');
    if (pub.length !== 65 || pub[0] !== 4 || Buffer.from(auth, 'base64url').length !== 16) return false;
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    ecdh.computeSecret(pub); // throws for a point that is not on the curve
    return true;
  } catch {
    return false;
  }
}

export interface SubscriptionRow {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  ua: string | null;
  created_at: string;
  last_ok_at: string | null;
  failures: number;
}

export interface DeviceDto {
  id: string;
  ua: string | null;
  createdAt: string;
  lastOkAt: string | null;
}

export interface Subscriptions {
  /** Inserts, updates (same endpoint) or moves (endpoint of another user) a subscription; returns its id. */
  upsert(userId: UserId, sub: { endpoint: string; p256dh: string; auth: string; ua: string | null }): string;
  forUser(userId: UserId): SubscriptionRow[];
  devices(userId: UserId): DeviceDto[];
  removeEndpoint(userId: UserId, endpoint: string): void;
  /** True when a device of that user was removed. */
  removeDevice(userId: UserId, id: string): boolean;
  remove(id: string): void;
  markOk(id: string): void;
  /** Counts one failure and returns the new total. */
  markFailure(id: string): number;
}

export function createSubscriptions(db: BetterSqlite3.Database, now: () => Date): Subscriptions {
  const byEndpoint = db.prepare('SELECT id, user_id FROM push_subscriptions WHERE endpoint = ?');
  const count = db.prepare('SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?').pluck();
  const insert = db.prepare(
    `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, ua, created_at, failures) VALUES (?,?,?,?,?,?,?,0)`,
  );
  const update = db.prepare('UPDATE push_subscriptions SET user_id = ?, p256dh = ?, auth = ?, ua = ?, failures = 0 WHERE id = ?');

  return {
    upsert(userId, sub) {
      return db
        .transaction(() => {
          const existing = byEndpoint.get(sub.endpoint) as { id: string; user_id: string } | undefined;
          if (existing) {
            if (existing.user_id !== userId && (count.get(userId) as number) >= MAX_DEVICES) throw tooMany();
            update.run(userId, sub.p256dh, sub.auth, sub.ua, existing.id);
            return existing.id;
          }
          if ((count.get(userId) as number) >= MAX_DEVICES) throw tooMany();
          const id = uuidv7(now());
          insert.run(id, userId, sub.endpoint, sub.p256dh, sub.auth, sub.ua, now().toISOString());
          return id;
        })
        .immediate();
    },
    forUser: (userId) =>
      db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ? ORDER BY created_at, id').all(userId) as SubscriptionRow[],
    devices: (userId) =>
      (
        db
          .prepare('SELECT id, ua, created_at, last_ok_at FROM push_subscriptions WHERE user_id = ? ORDER BY created_at, id')
          .all(userId) as Array<{ id: string; ua: string | null; created_at: string; last_ok_at: string | null }>
      ).map((r) => ({ id: r.id, ua: r.ua, createdAt: r.created_at, lastOkAt: r.last_ok_at })),
    removeEndpoint(userId, endpoint) {
      db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
    },
    removeDevice: (userId, id) => db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND id = ?').run(userId, id).changes > 0,
    remove(id) {
      db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(id);
    },
    markOk(id) {
      db.prepare('UPDATE push_subscriptions SET last_ok_at = ?, failures = 0 WHERE id = ?').run(now().toISOString(), id);
    },
    markFailure(id) {
      db.prepare('UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?').run(id);
      return (db.prepare('SELECT failures FROM push_subscriptions WHERE id = ?').pluck().get(id) as number | undefined) ?? 0;
    },
  };
}

function tooMany(): DashError {
  return new DashError('conflict', `At most ${MAX_DEVICES} devices per user`);
}
