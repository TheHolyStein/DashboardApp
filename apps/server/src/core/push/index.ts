// Web Push (plan 08): key pair, subscriptions, the notification sink and the /api/push routes.
import type { CoreFeature, FeatureDeps } from '../features.js';
import { registerPushRoutes } from './routes.js';
import { createPushSink, PUSH_ID } from './sink.js';
import { createSubscriptions } from './subscriptions.js';
import { createVapid } from './vapid.js';

export function createPushFeature(deps: FeatureDeps): CoreFeature {
  const subs = createSubscriptions(deps.db, deps.now);
  const vapid = createVapid(deps.secrets(PUSH_ID), deps.config.baseUrl);
  deps.notifications.registerNotificationSink(
    createPushSink({ subs, stream: deps.stream, offline: deps.offline, store: deps.store, http: deps.http, vapid, logger: deps.logger }),
  );
  return {
    routes(app) {
      registerPushRoutes(app, { auth: deps.auth, subs, store: deps.store, vapid });
    },
  };
}
