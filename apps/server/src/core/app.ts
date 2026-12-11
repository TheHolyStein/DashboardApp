import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type BetterSqlite3 from 'better-sqlite3';
import { CONTRACT_VERSION } from '@dash/contract';
import type { AppConfig, AuthSeam, CoreSeam } from '../seams.js';
import { registerAdminModuleRoutes } from './admin-modules.js';
import { errorHandler } from './errors.js';
import type { CoreFeature } from './features.js';
import { registerInstanceRoutes, type CoreRouteDeps } from './instances.js';
import type { LoadedModule, LoggerLike, Scheduler, Stream } from './modules/deps.js';
import { registerNotificationRoutes, type NotificationsService } from './notifications.js';
import { registerPageRoutes } from './pages.js';
import type { Snapshots } from './snapshots.js';
import { registerStreamRoutes, type StreamService } from './stream.js';
import { mountModule } from './modules/router.js';
import { DEFAULT_WEB_DIST, registerStatic } from './static.js';
import { SERVER_VERSION } from './version.js';

export interface AppDeps {
  config: AppConfig;
  db: BetterSqlite3.Database;
  auth: AuthSeam;
  modules: LoadedModule[];
  /** Built web app directory; defaults to the repo's apps/web/dist. */
  webDistDir?: string;
  /** Fastify logger option; defaults to pino with redaction. Tests pass `false`. */
  logger?: FastifyServerOptions['logger'];
  /** When both are given, `GET /api/stream` and `POST /api/stream/view` are registered. */
  stream?: StreamService;
  scheduler?: Pick<Scheduler, 'markViewed'>;
  /** When given, registers pages, instances, layout, notifications and admin-module routes (task A8). */
  pagesApi?: PagesApiDeps;
  /** Core features (links, launcher, push); their routes are registered after the core routes. */
  features?: CoreFeature[];
}

export interface PagesApiDeps {
  scheduler: Pick<Scheduler, 'syncInstances' | 'register'>;
  stream: Pick<Stream, 'sendToUser' | 'sendSnapshot'>;
  snapshots?: Pick<Snapshots, 'forInstance'>;
  notifications: Pick<NotificationsService, 'api'>;
  audit: CoreSeam['audit'];
  onModulesChanged?: () => void;
  now: () => Date;
  /** Defaults to the app's logger. */
  logger?: LoggerLike;
}

const BODY_LIMIT = 1024 * 1024;

const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
};

export const DEFAULT_LOGGER = {
  level: 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["set-cookie"]',
      'res.headers["set-cookie"]',
      'req.body',
    ],
    censor: '[redacted]',
  },
};

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? DEFAULT_LOGGER,
    bodyLimit: BODY_LIMIT,
  });

  app.addHook('onSend', async (_req, reply) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) reply.header(name, value);
  });
  app.setErrorHandler(errorHandler);

  await app.register(deps.auth.plugin);

  app.get('/api/health', () => ({ ok: true, version: SERVER_VERSION, contract: CONTRACT_VERSION }));

  for (const mod of deps.modules) mountModule(app, mod, deps.auth, deps.db);

  if (deps.stream && deps.scheduler) {
    registerStreamRoutes(app, { stream: deps.stream, scheduler: deps.scheduler, auth: deps.auth });
  }

  if (deps.pagesApi) {
    const p = deps.pagesApi;
    const routeDeps: CoreRouteDeps = {
      db: deps.db,
      auth: deps.auth,
      modules: deps.modules,
      scheduler: p.scheduler,
      stream: p.stream,
      ...(p.snapshots ? { snapshots: p.snapshots } : {}),
      now: p.now,
      logger: p.logger ?? app.log,
    };
    registerPageRoutes(app, routeDeps);
    registerInstanceRoutes(app, routeDeps);
    registerNotificationRoutes(app, { auth: deps.auth, notifications: p.notifications });
    registerAdminModuleRoutes(app, { ...routeDeps, scheduler: p.scheduler, audit: p.audit, ...(p.onModulesChanged ? { onModulesChanged: p.onModulesChanged } : {}) });
  }

  for (const feature of deps.features ?? []) feature.routes?.(app);

  await registerStatic(app, deps.webDistDir ?? DEFAULT_WEB_DIST);
  return app;
}
