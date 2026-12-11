import { expect, it } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { moonCalendarLink } from '../../../src/core/links/moon-calendar.ts';
import { linkEnv } from './env.ts';

const auth = { listUsers: () => [{ id: 'a' }, { id: 'b' }] };
const mk = () => linkEnv([moonCalendarLink({ auth } as unknown as FeatureDeps)], { moon: {}, calendar: {} });
const moon = (phase: number) => ({ phase, illumination: 0.5 });

it('moon-calendar pins the full moon day once per transition, for all users', async () => {
  const env = mk();
  await env.emit('moon.updated', moon(0.3));
  await env.emit('moon.updated', moon(0.48)); // enters the window: 0.02 of a month (~0.6 d) before full
  await env.emit('moon.updated', moon(0.49));
  await env.emit('moon.updated', moon(0.51));
  expect(env.published).toHaveLength(1);
  expect(env.published[0]).toEqual({
    name: 'pin.request',
    payload: { sourceKey: 'moon:full:2026-11-13', title: 'Full moon', date: '2026-11-13', userIds: ['a', 'b'] },
  });
  await env.emit('moon.updated', moon(0.6)); // leaves the window
  await env.emit('moon.updated', moon(0.5));
  expect(env.published).toHaveLength(2);
});

it('moon-calendar skips new moon unless onlyFull is off', async () => {
  const env = mk();
  await env.emit('moon.updated', moon(0.98));
  expect(env.published).toEqual([]);
  await env.emit('moon.updated', moon(0.5));
  env.registry.update('moon-calendar', { options: { onlyFull: false } });
  await env.emit('moon.updated', moon(0.97));
  expect(env.published.at(-1)?.payload).toMatchObject({ title: 'New moon' });
});
