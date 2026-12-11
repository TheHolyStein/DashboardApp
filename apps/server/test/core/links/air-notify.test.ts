import { expect, it } from 'vitest';
import { airNotifyLink } from '../../../src/core/links/air-notify.ts';
import { linkEnv } from './env.ts';

const air = (level: 'ok' | 'warn' | 'crit', sensorId = 's1') => ({ sensorId, metric: 'co2', value: 1200, level });

it('air-notify notifies everyone once per sensor and level per hour, never on ok', async () => {
  const env = linkEnv([airNotifyLink]);
  await env.emit('air.threshold', air('ok'));
  await env.emit('air.threshold', air('warn'));
  await env.emit('air.threshold', air('warn'));
  expect(env.notes).toHaveLength(1);
  expect(env.notes[0]).toMatchObject({ level: 'warn', title: 'Ventilate: co2 1200' });
  expect(env.notes[0]?.userIds).toBeUndefined();
  await env.emit('air.threshold', air('crit'));
  await env.emit('air.threshold', air('warn', 's2'));
  expect(env.notes).toHaveLength(3);
  env.clock.now = new Date(env.clock.now.getTime() + 3_600_001);
  await env.emit('air.threshold', air('warn'));
  expect(env.notes).toHaveLength(4);
});
