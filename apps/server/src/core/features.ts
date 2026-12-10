// Core features that sit on top of the service graph (links, launcher, web push). compose.ts builds them
// after the modules are loaded, app.ts mounts their routes, main.ts starts them once the server listens.
import type BetterSqlite3 from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import type { AppConfig, AuthSeam, CoreSeam } from '../seams.js';
import type {
  Bus,
  HttpFactory,
  LoadedModule,
  LoggerLike,
  Scheduler,
  SecretsFactory,
  StoreFactory,
} from './modules/deps.js';
import type { NotificationsService } from './notifications.js';
import type { OfflineState } from './offline.js';
import type { Snapshots } from './snapshots.js';
import type { StreamService } from './stream.js';

export interface FeatureDeps {
  config: AppConfig;
  db: BetterSqlite3.Database;
  now: () => Date;
  logger: LoggerLike;
  audit: CoreSeam['audit'];
  auth: AuthSeam;
  bus: Bus;
  stream: StreamService;
  scheduler: Scheduler;
  snapshots: Snapshots;
  notifications: NotificationsService;
  offline: OfflineState;
  /** All modules, including failed ones; read `enabled`/`failed`/`setupRan` at the time of use. */
  modules: LoadedModule[];
  store: StoreFactory;
  secrets: SecretsFactory;
  http: HttpFactory;
  /** Registers a listener that runs after an admin enabled or disabled a module. */
  onModulesChanged?(fn: () => void): void;
}

export interface CoreFeature {
  /** Registers the feature's `/api/...` routes. */
  routes?(app: FastifyInstance): void;
  /** Runs once the server listens (timers start here, never in the factory). */
  start?(): void;
  /** Stops timers and pending work; runs before the database closes. */
  stop?(): void | Promise<void>;
}
