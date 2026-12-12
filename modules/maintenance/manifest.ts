import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'maintenance',
  name: 'Maintenance',
  description: 'TODO: one sentence about what Maintenance shows.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  // Per-instance settings (edited in the tile's settings pane). Secrets: manifest `secrets: [{ name, label }]` + host.secrets, never here.
  // settings: z.object({ city: z.string().trim().min(1).max(80).default('Berlin') }),
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  // Jobs (`name` must match a key of `jobs:` in server/index.ts):
  // jobs: [{ name: 'refresh', intervalSec: 900, mode: 'always', per: 'module', timeoutSec: 30 }],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
  // Full page at ?p=<id> (needs `page` in client/index.ts too):
  // page: { order: 50, title: 'Maintenance', icon: 'note' },
  // Cross-module data (never import another module): `provides`/`queries` name entries of the query catalog
  // (packages/contract/src/queries.ts); answer them in server `answer`, ask them with host.query.
  // provides: ['dated.items'], queries: ['shopping.needs'],
});
