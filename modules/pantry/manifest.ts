import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'pantry',
  name: 'Pantry',
  description: 'What the household has at home; the basket subtracts it from what needs buying.',
  version: '0.1.0',
  icon: 'pantry',
  defaultLevel: 'edit',
  page: { order: 40, title: 'Pantry', icon: 'pantry' },
  provides: ['pantry.stock'],
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [{ name: 'today', intervalSec: 3600, mode: 'always', per: 'module' }],
  publishes: ['query.changed'],
  subscribes: ['pantry.add.request'],
  outbound: [],
});
