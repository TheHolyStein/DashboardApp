// /api/launcher: list, start, stop and the access check Caddy's forward_auth asks before proxying /apps/<id>/* on the separate apps origin (appsPort, see docs/ops/launcher.md).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthSeam } from '../../seams.js';
import { parseWith, requireCsrf, secured } from '../csrf.js';
import type { Launcher } from './service.js';

const IdParams = z.object({ id: z.string().max(64) });

export function registerLauncherRoutes(app: FastifyInstance, deps: { auth: AuthSeam; launcher: Launcher; appsPort?: number }): void {
  const { auth, launcher } = deps;
  const appsPort = deps.appsPort ?? 8443;
  secured(app, auth, 'GET', '/api/launcher', (user) => ({ apps: launcher.list(user), appsPort }));
  // 204 allowed, 401 no session, 403 not allowed, 404 unknown app (the status is what forward_auth passes on).
  secured(app, auth, 'GET', '/api/launcher/:id/access', (user, req) => {
    launcher.access(parseWith(IdParams, req.params, 'params').id, user);
  });
  secured(app, auth, 'POST', '/api/launcher/:id/start', async (user, req) => {
    await launcher.start(parseWith(IdParams, req.params, 'params').id, user);
  });
  // 202: the request is accepted and the stop runs in the background (it can take a while); progress comes through
  // core:launcher. Unknown id (404) and missing permission (403) are answered before that.
  app.route({
    method: 'POST',
    url: '/api/launcher/:id/stop',
    handler: (req, reply) => {
      const user = auth.requireUser(req);
      requireCsrf(req);
      const id = parseWith(IdParams, req.params, 'params').id;
      launcher.access(id, user);
      launcher.stop(id, user).catch(() => {}); // failures end in the app's state, never in the response
      return reply.status(202).send({ accepted: true });
    },
  });
}
