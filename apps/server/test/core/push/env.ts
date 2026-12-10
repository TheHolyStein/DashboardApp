// Harness for the Web Push tests: real db, real notifications service, fake http/secrets/store/stream. No live network.
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/require-await */
import { createECDH, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { HostServices, ModuleManifest } from '@dash/contract';
import type BetterSqlite3 from 'better-sqlite3';
import { buildApp } from '../../../src/core/app.ts';
import { loadConfig } from '../../../src/core/config.ts';
import { openDb } from '../../../src/core/db.ts';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { migrateCore } from '../../../src/core/migrate.ts';
import { createNotifications, type NotificationsService } from '../../../src/core/notifications.ts';
import { createOfflineState, type OfflineState } from '../../../src/core/offline.ts';
import { createPushFeature } from '../../../src/core/push/index.ts';
import { testAuth } from '../helpers.ts';
import { silentLogger } from '../module-env.ts';

export const USERS = {
  alice: { id: 'alice', name: 'Alice', handle: 'alice', role: 'member' as const },
  bob: { id: 'bob', name: 'Bob', handle: 'bob', role: 'member' as const },
};
export const clock = { now: new Date('2026-11-12T10:00:00.000Z') };

export const FCM = 'https://fcm.googleapis.com/fcm/send/abc123';
export const MOZ = 'https://updates.push.services.mozilla.com/wpush/v2/x';
const b64u = (b: Buffer): string => b.toString('base64url');

/** A syntactically real subscription (valid P-256 public key and 16-byte auth secret). */
export function keys(): { p256dh: string; auth: string } {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(randomBytes(16)) };
}
export const subBody = (endpoint = FCM, extra: object = {}): { endpoint: string; keys: { p256dh: string; auth: string } } => ({
  endpoint,
  keys: keys(),
  ...extra,
});

export interface SentRequest {
  moduleId: string;
  manifest: ModuleManifest;
  url: string;
  opts: Parameters<HostServices['http']['fetch']>[1];
}

export interface PushEnv {
  app: FastifyInstance;
  db: BetterSqlite3.Database;
  notifications: NotificationsService;
  offline: OfflineState;
  sent: SentRequest[];
  /** What the fake push service answers (status); throw to simulate a network error. */
  respond: { fn: (url: string) => number };
  visible: Set<string>;
  secrets: Map<string, string>;
  kv: Map<string, unknown>;
  call(method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, as: string | null, body?: unknown): Promise<{ status: number; json: any }>;
  /** Lets fire-and-forget deliveries settle. */
  settle(): Promise<void>;
  subscribe(user: string, endpoint?: string): Promise<string>;
}

export async function pushEnv(over: { baseUrl?: string } = {}): Promise<PushEnv> {
  clock.now = new Date('2026-11-12T10:00:00.000Z');
  const db = openDb(':memory:');
  migrateCore(db);
  const auth = testAuth({ users: USERS });
  const now = (): Date => clock.now;
  const sent: SentRequest[] = [];
  const respond: PushEnv['respond'] = { fn: () => 201 };
  const visible = new Set<string>();
  const secrets = new Map<string, string>();
  const kv = new Map<string, unknown>();
  const offline = createOfflineState(() => {});
  const notifications = createNotifications({
    db,
    auth,
    bus: { publish() {} },
    stream: { sendToUser() {} },
    now,
    logger: silentLogger,
  });
  const config = loadConfig({ NODE_ENV: 'test', ...(over.baseUrl ? { DASH_BASE_URL: over.baseUrl } : {}) });
  const deps: FeatureDeps = {
    config,
    db,
    now,
    logger: silentLogger,
    audit: () => {},
    auth,
    bus: { publish() {}, subscribe() {} },
    stream: { hasVisibleClient: (u: string) => visible.has(u), sendCore() {} } as never,
    scheduler: {} as never,
    snapshots: {} as never,
    notifications,
    offline,
    modules: [],
    store: () =>
      ({
        get: async (k: string) => kv.get(k),
        set: async (k: string, v: unknown) => void kv.set(k, v),
        delete: async (k: string) => void kv.delete(k),
        keys: async () => [...kv.keys()],
        blob: {} as never,
      }) as never,
    secrets: () => ({
      get: async (k: string) => secrets.get(k),
      set: async (k: string, v: string) => void secrets.set(k, v),
      delete: async (k: string) => void secrets.delete(k),
    }),
    http: (moduleId, manifest) => ({
      fetch: async (url, opts) => {
        sent.push({ moduleId, manifest, url, opts });
        const status = respond.fn(url);
        return { status, headers: {}, data: '' as never, fromCache: false };
      },
    }),
  };
  const feature = createPushFeature(deps);
  const app = await buildApp({
    config,
    db,
    auth,
    modules: [],
    webDistDir: new URL('.', import.meta.url).pathname,
    logger: false,
    features: [feature],
  });
  const call: PushEnv['call'] = async (method, url, as, body) => {
    const res = await app.inject({
      method,
      url,
      headers: as ? { 'x-test-user': as, 'x-csrf': `csrf-${as}`, 'user-agent': 'Test Browser' } : {},
      ...(body === undefined ? {} : { payload: body as object }),
    });
    const json = res.body && String(res.headers['content-type']).includes('json') ? res.json<unknown>() : undefined;
    return { status: res.statusCode, json };
  };
  return {
    app,
    db,
    notifications,
    offline,
    sent,
    respond,
    visible,
    secrets,
    kv,
    call,
    settle: async () => {
      for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
    },
    async subscribe(user, endpoint = FCM) {
      const r = await call('POST', '/api/push/subscribe', user, subBody(endpoint));
      if (r.status >= 300) throw new Error(`subscribe failed ${r.status}`);
      return (r.json as { id: string }).id;
    },
  };
}
