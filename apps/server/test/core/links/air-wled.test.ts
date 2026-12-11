import { expect, it } from 'vitest';
import { airWledLink } from '../../../src/core/links/air-wled.ts';
import { flush, linkEnv } from './env.ts';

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

it('air-wled restores the old target when switched off or retargeted while a colour is active', async () => {
  const env = linkEnv([airWledLink], { wled: {} });
  env.registry.update('air-wled', { options: { target: 'desk' } });
  await env.emit('air.threshold', air('crit'));
  env.registry.update('air-wled', { options: { target: 'shelf' } });
  await flush();
  expect(env.published.at(-1)?.payload).toEqual({ target: 'desk', restore: true });
  const count = env.published.length;
  env.registry.update('air-wled', { enabled: false }); // nothing active any more
  await flush();
  expect(env.published).toHaveLength(count);

  const off = linkEnv([airWledLink], { wled: {} });
  off.registry.update('air-wled', { options: { target: 'desk' } });
  await off.emit('air.threshold', air('warn'));
  off.registry.update('air-wled', { enabled: false });
  await flush();
  expect(off.published.at(-1)?.payload).toEqual({ target: 'desk', restore: true });
  // unchanged target and still enabled: an options edit that keeps the target does nothing
  const same = linkEnv([airWledLink], { wled: {} });
  same.registry.update('air-wled', { options: { target: 'desk' } });
  await same.emit('air.threshold', air('warn'));
  same.registry.update('air-wled', { options: { target: 'desk' } });
  await flush();
  expect(same.published).toHaveLength(1);
});

it('air-wled restores when wled is switched off at runtime', async () => {
  const env = linkEnv([airWledLink], { wled: {} });
  env.registry.update('air-wled', { options: { target: 'desk' } });
  await env.emit('air.threshold', air('warn'));
  env.modules['wled']!.enabled = false;
  env.registry.modulesChanged();
  await flush();
  expect(env.published.at(-1)?.payload).toEqual({ target: 'desk', restore: true });
});
