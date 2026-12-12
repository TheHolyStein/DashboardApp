import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'basket',
  name: 'Basket',
  description: 'Shared shopping list built from the planned meals and hand-added items, ticked off together.',
  version: '0.1.0',
  icon: 'basket',
  defaultLevel: 'edit',
  page: { order: 30, title: 'Basket', icon: 'basket' },
  queries: ['shopping.needs', 'pantry.stock'],
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: ['pantry.add.request'],
  subscribes: ['query.changed', 'basket.add.request', 'basket.remove.request'],
  outbound: [],
});
