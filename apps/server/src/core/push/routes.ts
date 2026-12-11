// /api/push/*: key, subscribe/unsubscribe, per-user settings and the device list. All behind a session (and CSRF for writes).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { DashError } from '@dash/contract';
import type { AuthSeam } from '../../seams.js';
import { parseWith, secured } from '../csrf.js';
import type { StoreFactory } from '../modules/deps.js';
import { DEFAULT_MIN, isLevel, minKey, PUSH_ID } from './sink.js';
import { ENDPOINT_MAX, isAllowedPushEndpoint, UA_MAX, validSubscriptionKeys, type Subscriptions } from './subscriptions.js';
import type { VapidKeys } from './vapid.js';

/** Unpadded base64url of exactly `bytes` bytes. */
const b64u = (bytes: number) =>
  z.string().regex(/^[A-Za-z0-9_-]+$/).refine((s) => Buffer.from(s, 'base64url').length === bytes && s.length === Math.ceil((bytes * 4) / 3));

const SubscribeBody = z
  .object({
    endpoint: z.string().min(1).max(ENDPOINT_MAX),
    keys: z.object({ p256dh: b64u(65), auth: b64u(16) }).strict(),
    ua: z.string().max(UA_MAX).optional(),
  })
  .strict();
const UnsubscribeBody = z.object({ endpoint: z.string().min(1).max(ENDPOINT_MAX) }).strict();
const SettingsBody = z.object({ minLevel: z.enum(['info', 'warn', 'critical']) }).strict();
const IdParams = z.object({ id: z.string().min(1).max(64) });

export interface PushRouteDeps {
  auth: AuthSeam;
  subs: Subscriptions;
  store: StoreFactory;
  vapid: { keys(): Promise<VapidKeys> };
}

export function registerPushRoutes(app: FastifyInstance, deps: PushRouteDeps): void {
  const { auth, subs } = deps;
  const kv = deps.store(PUSH_ID);

  secured(app, auth, 'GET', '/api/push/key', async () => ({ publicKey: (await deps.vapid.keys()).publicKey }));

  secured(app, auth, 'POST', '/api/push/subscribe', (user, req) => {
    const body = parseWith(SubscribeBody, req.body);
    if (!isAllowedPushEndpoint(body.endpoint)) throw new DashError('invalid', 'Unknown push service', { in: 'body', field: 'endpoint' });
    if (!validSubscriptionKeys(body.keys.p256dh, body.keys.auth)) throw new DashError('invalid', 'Invalid subscription keys', { in: 'body', field: 'keys' });
    const header = req.headers['user-agent'];
    const ua = (body.ua ?? (typeof header === 'string' ? header : '')).slice(0, UA_MAX) || null;
    const id = subs.upsert(user.id, { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth, ua });
    return { id };
  });

  secured(app, auth, 'DELETE', '/api/push/subscribe', (user, req) => {
    const body = parseWith(UnsubscribeBody, req.body);
    subs.removeEndpoint(user.id, body.endpoint);
    return undefined;
  });

  secured(app, auth, 'GET', '/api/push/settings', async (user) => {
    const stored = await kv.get<string>(minKey(user.id));
    return { minLevel: isLevel(stored) ? stored : DEFAULT_MIN, devices: subs.devices(user.id) };
  });

  secured(app, auth, 'PUT', '/api/push/settings', async (user, req) => {
    await kv.set(minKey(user.id), parseWith(SettingsBody, req.body).minLevel);
    return undefined;
  });

  secured(app, auth, 'DELETE', '/api/push/devices/:id', (user, req) => {
    const { id } = parseWith(IdParams, req.params, 'params');
    if (!subs.removeDevice(user.id, id)) throw new DashError('not_found', 'Device not found');
    return undefined;
  });
}
