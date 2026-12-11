import { expect, it } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { deviceOfflineNotifyLink } from '../../../src/core/links/device-offline-notify.ts';
import { linkEnv } from './env.ts';

const auth = { listUsers: () => [{ id: 'admin1', role: 'admin' }, { id: 'm1', role: 'member' }] };
const dev = { kind: 'wled', id: 'desk', name: 'Desk' };

it('device-offline-notify warns admins once per device per 6 hours', async () => {
  const env = linkEnv([deviceOfflineNotifyLink({ auth } as unknown as FeatureDeps)]);
  await env.emit('device.offline', dev);
  await env.emit('device.offline', dev);
  expect(env.notes).toHaveLength(1);
  expect(env.notes[0]).toMatchObject({ level: 'warn', userIds: ['admin1'], title: 'Desk is offline' });
  await env.emit('device.offline', { ...dev, id: 'shelf' });
  expect(env.notes).toHaveLength(2);
  env.clock.now = new Date(env.clock.now.getTime() + 6 * 3_600_000 + 1);
  await env.emit('device.offline', dev);
  expect(env.notes).toHaveLength(3);
});
