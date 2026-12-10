// The notification sink that sends Web Push. web-push only builds the encrypted request; the request itself goes
// through host.http (SSRF guard, timeouts) with the rule `host` pinned to the one validated push-service host,
// so even a redirect cannot leave it.
import { generateRequestDetails } from 'web-push';
import type { HostServices, ModuleManifest, UserId } from '@dash/contract';
import type { NotificationSink } from '../notifications.js';
import type { HttpFactory, LoggerLike, StoreFactory } from '../modules/deps.js';
import type { OfflineState } from '../offline.js';
import { isAllowedPushEndpoint, MAX_FAILURES, validSubscriptionKeys, type Subscriptions, type SubscriptionRow } from './subscriptions.js';
import type { VapidKeys } from './vapid.js';

export type Level = 'info' | 'warn' | 'critical';
export const LEVELS: readonly Level[] = ['info', 'warn', 'critical'];
export const DEFAULT_MIN: Level = 'warn';
export const PUSH_ID = 'core-push';
export const TTL_SECONDS = 24 * 3600;
export const PAYLOAD_MAX_BYTES = 3000;
const URL_MAX = 300;
const SEND_TIMEOUT_MS = 15_000;

const rank = (l: string): number => LEVELS.indexOf(l as Level);
export const minKey = (userId: UserId): string => `min:${userId}`;

export function isLevel(v: unknown): v is Level {
  return typeof v === 'string' && LEVELS.includes(v as Level);
}

/** The largest prefix of `s` (cut on code points, so never inside a surrogate pair) for which `fits` holds. */
function cutToFit(s: string, fits: (candidate: string) => boolean): string {
  if (fits(s)) return s;
  const points = Array.from(s);
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(points.slice(0, mid).join(''))) lo = mid;
    else hi = mid - 1;
  }
  return points.slice(0, lo).join('');
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Title, body, in-app url and tag only, below PAYLOAD_MAX_BYTES as JSON (the body, then the title, is cut when needed). */
export function buildPayload(n: { id: string; title: string; body: string | null; url: string | null }): string {
  const url = n.url !== null && n.url.length <= URL_MAX ? n.url : '/';
  const size = (p: PushPayload): number => Buffer.byteLength(JSON.stringify(p));
  const p: PushPayload = { title: n.title, body: n.body ?? '', url, tag: n.id };
  p.body = cutToFit(p.body, (b) => size({ ...p, body: b }) <= PAYLOAD_MAX_BYTES);
  p.title = cutToFit(p.title, (t) => size({ ...p, title: t }) <= PAYLOAD_MAX_BYTES);
  return JSON.stringify(p);
}

export interface SinkDeps {
  subs: Subscriptions;
  stream: { hasVisibleClient(userId: UserId): boolean };
  offline: Pick<OfflineState, 'since'>;
  store: StoreFactory;
  http: HttpFactory;
  vapid: { keys(): Promise<VapidKeys>; subject: string };
  logger: LoggerLike;
}

/** A manifest that lets host.http reach exactly one host (the rule `host`: https, default port, no redirect to another host). */
function manifestFor(host: string): ModuleManifest {
  return { id: PUSH_ID, outbound: [{ kind: 'host', host }] } as unknown as ModuleManifest;
}

export function createPushSink(deps: SinkDeps): NotificationSink {
  const { subs, logger } = deps;
  const kv = deps.store(PUSH_ID);

  async function sendOne(
    sub: SubscriptionRow,
    payload: string,
    urgency: 'high' | 'normal',
    keys: VapidKeys,
  ): Promise<void> {
    const url = isAllowedPushEndpoint(sub.endpoint);
    if (!url) {
      logger.warn({ id: sub.id }, 'push: stored endpoint is not allowed, removing it');
      subs.remove(sub.id);
      return;
    }
    // Only the subscription's own keys may get it removed; every other fault below is the server's and just skips.
    if (!validSubscriptionKeys(sub.p256dh, sub.auth)) {
      logger.warn({ id: sub.id }, 'push: subscription keys unusable, removing it');
      subs.remove(sub.id);
      return;
    }
    let details: ReturnType<typeof generateRequestDetails>;
    try {
      details = generateRequestDetails({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
        vapidDetails: { subject: deps.vapid.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
        TTL: TTL_SECONDS,
        urgency,
      });
    } catch (err) {
      logger.error({ id: sub.id, err: err instanceof Error ? err.message : String(err) }, 'push: could not build the request (server key or subject)');
      return;
    }
    let status: number;
    try {
      const http: HostServices['http'] = deps.http(PUSH_ID, manifestFor(url.hostname.toLowerCase()));
      const res = await http.fetch(sub.endpoint, {
        method: 'POST',
        headers: Object.fromEntries(Object.entries(details.headers).map(([k, v]) => [k, String(v)])),
        body: details.body as Uint8Array,
        as: 'text',
        rule: 'host',
        timeoutMs: SEND_TIMEOUT_MS,
        maxBytes: 64 * 1024,
      });
      status = res.status;
    } catch (err) {
      // No response from the push service (timeout, DNS, reset): a flaky line must not delete devices.
      logger.warn({ id: sub.id, err: err instanceof Error ? err.message : String(err) }, 'push: send failed without a response');
      return;
    }
    if (status === 404 || status === 410) {
      subs.remove(sub.id);
    } else if (status >= 200 && status < 300) {
      subs.markOk(sub.id);
    } else if (status >= 400) {
      if (subs.markFailure(sub.id) >= MAX_FAILURES) subs.remove(sub.id);
    }
  }

  return async ({ userId, notification }) => {
    try {
      if (deps.offline.since() !== null) return; // push needs the internet; skipped, not queued
      const stored = await kv.get<string>(minKey(userId));
      const min = isLevel(stored) ? stored : DEFAULT_MIN;
      if (rank(notification.level) < rank(min)) return;
      // Checked last, right before sending, so a client that went away meanwhile does not lose the alert.
      const targets = subs.forUser(userId);
      if (targets.length === 0 || deps.stream.hasVisibleClient(userId)) return;
      const payload = buildPayload(notification);
      const keys = await deps.vapid.keys();
      const urgency = notification.level === 'critical' ? 'high' : 'normal';
      await Promise.all(targets.map((sub) => sendOne(sub, payload, urgency, keys)));
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'push: delivery failed');
    }
  };
}
