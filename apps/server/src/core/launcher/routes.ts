// /api/launcher: list, start, stop and the access check Caddy's forward_auth asks before proxying /apps/<id>/*.
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthSeam } from '../../seams.js';
import { parseWith, secured } from '../csrf.js';
import type { Launcher } from './service.js';

const IdParams = z.object({ id: z.string().max(64) });

export function registerLauncherRoutes(app: FastifyInstance, deps: { auth: AuthSeam; launcher: Launcher }): void {
  const { auth, launcher } = deps;
  secured(app, auth, 'GET', '/api/launcher', (user) => ({ apps: launcher.list(user) }));
  // 204 allowed, 401 no session, 403 not allowed, 404 unknown app (the status is what forward_auth passes on).
  secured(app, auth, 'GET', '/api/launcher/:id/access', (user, req) => {
    launcher.access(parseWith(IdParams, req.params, 'params').id, user);
  });
  secured(app, auth, 'POST', '/api/launcher/:id/start', async (user, req) => {
    await launcher.start(parseWith(IdParams, req.params, 'params').id, user);
  });
  secured(app, auth, 'POST', '/api/launcher/:id/stop', async (user, req) => {
    await launcher.stop(parseWith(IdParams, req.params, 'params').id, user);
  });
}
