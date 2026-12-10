import { expect, it } from 'vitest';
import { airWledLink } from '../../../src/core/links/air-wled.ts';
import { linkEnv } from './env.ts';

const air = (level: 'ok' | 'warn' | 'crit', sensorId = 's1') => ({ sensorId, metric: 'co2', value: 1200, level });

it('air-wled does nothing while its target is empty', async () => {
  const env = linkEnv([airWledLink], { wled: {} });
  await env.emit('air.threshold', air('crit'));
  expect(env.published).toEqual([]);
});

it('air-wled colours by level and restores previous state request on ok', async () => {
  const env = linkEnv([airWledLink], { wled: {} });
  env.registry.update('air-wled', { options: { target: 'desk' } });
  await env.emit('air.threshold', air('warn'));
  await env.emit('air.threshold', air('crit'));
  await env.emit('air.threshold', air('ok'));
  expect(env.published.map((p) => p.payload)).toEqual([
    { target: 'desk', color: '#ffb000' },
    { target: 'desk', color: '#ff2000' },
    { target: 'desk', restore: true },
  ]);
});

it('air-wled keeps the colour while another sensor is still poor', async () => {
  const env = linkEnv([airWledLink], { wled: {} });
  env.registry.update('air-wled', { options: { target: 'desk' } });
  await env.emit('air.threshold', air('warn', 'a'));
  await env.emit('air.threshold', air('crit', 'b'));
  await env.emit('air.threshold', air('ok', 'b'));
  expect(env.published.at(-1)?.payload).toEqual({ target: 'desk', color: '#ffb000' });
  await env.emit('air.threshold', air('ok', 'a'));
  expect(env.published.at(-1)?.payload).toEqual({ target: 'desk', restore: true });
});
