import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'checklists',
  name: 'Checklists',
  description: 'Reusable checklist templates (packing, leaving the house, cleaning) you start as runs, tick together and archive.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: [],
  subscribes: [],
  outbound: [],
});
