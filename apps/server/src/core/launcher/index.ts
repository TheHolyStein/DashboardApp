// App launcher (plan 08): starts and stops separately installed apps as systemd units, see docs/ops/launcher.md.
import { get } from 'node:http';
import { join } from 'node:path';
import type { CoreFeature, FeatureDeps } from '../features.js';
import { appsPortFrom, loadLauncherConfig } from './config.js';
import { registerLauncherRoutes } from './routes.js';
import { createLauncher, createSystemctl } from './service.js';

/**
 * Health probe against the app on loopback. This is the one deliberate exception to "outbound requests only through
 * host.http" (that client refuses loopback): the target is 127.0.0.1 and a port from the root-owned launcher.yaml,
 * never anything from a request. Any status below 500 counts as up; redirects are not followed.
 */
export function probeLoopback(port: number, path: string): Promise<boolean> {
  return new Promise((resolve) => {
    const req = get({ host: '127.0.0.1', port, path, timeout: 2000, agent: false }, (res) => {
      res.destroy(); // only the status matters; never read the body
      resolve((res.statusCode ?? 500) < 500);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
  });
}

export function createLauncherFeature(deps: FeatureDeps): CoreFeature {
  const loaded = loadLauncherConfig(join(deps.config.configDir, 'launcher.yaml'));
  if (!loaded.ok) deps.logger.error({ errors: loaded.errors }, 'launcher.yaml is invalid; the launcher has no apps');
  const config = loaded.ok ? loaded.value : { apps: [] };

  const launcher = createLauncher({
    config,
    systemctl: createSystemctl(new Set(config.apps.map((a) => a.id))),
    probe: probeLoopback,
    scheduler: deps.scheduler,
    audit: deps.audit,
    now: deps.now,
    notify: (userIds, n) => deps.notifications.notify('core', { ...n, userIds }),
    publish: (rev) => deps.stream.sendCore('launcher', { rev }),
    users: () => deps.auth.listUsers(),
    logger: deps.logger,
  });

  return {
    routes(app) {
      registerLauncherRoutes(app, { auth: deps.auth, launcher, appsPort: appsPortFrom(process.env) });
    },
    start() {
      if (config.apps.length === 0) return;
      launcher.adopt().catch((err: unknown) => deps.logger.error({ err: String(err) }, 'launcher: adopt failed'));
    },
    stop() {
      launcher.close();
    },
  };
}
