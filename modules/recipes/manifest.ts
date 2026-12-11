import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'recipes',
  name: 'Recipes',
  description: 'TODO: one sentence about what Recipes shows.',
  version: '0.1.0',
  icon: 'recipe',
  defaultLevel: 'edit',
  page: { order: 20, title: 'Recipes', icon: 'recipe' },
  provides: ['dated.items', 'shopping.needs'],
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: ['query.changed'],
  subscribes: [],
  outbound: [{ kind: 'publicUrl' }],
});
