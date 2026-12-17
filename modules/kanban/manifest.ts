import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export default defineManifest({
  id: 'kanban',
  name: 'Kanban',
  description: 'Shared household kanban boards with columns, cards, due dates and assignees.',
  version: '0.1.0',
  icon: 'note',
  defaultLevel: 'edit',
  page: { order: 50, title: 'Kanban', icon: 'note' },
  provides: ['dated.items'],
  scope: 'shared',
  multiInstance: false,
  tile: { default: { w: 3, h: 2 }, min: { w: 2, h: 1 }, max: { w: 6, h: 4 } },
  settings: z.object({}),
  config: z.object({}),
  levels: ['view', 'edit'],
  jobs: [],
  publishes: ['query.changed'],
  subscribes: [],
  outbound: [],
});
