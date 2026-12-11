import { expect, it, vi } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { sunThemeLink } from '../../../src/core/links/sun-theme.ts';
import { linkEnv } from './env.ts';

const sun = { sunrise: '2026-11-12T06:00:00Z', sunset: '2026-11-12T16:00:00Z', isDay: true };

it('sun-theme sends the latest time.sun as core:sun and republishes it after a restart', async () => {
  const sendCore = vi.fn();
  const link = sunThemeLink({ stream: { sendCore } } as unknown as FeatureDeps);
  const env = linkEnv([link], { weather: {} });
  await env.emit('time.sun', sun);
  expect(sendCore).toHaveBeenCalledWith('sun', sun);
  // "restart": a new registry over the same persisted state
  const again = vi.fn();
  const env2 = linkEnv([sunThemeLink({ stream: { sendCore: again } } as unknown as FeatureDeps)], { weather: {} });
  await env2.registry.start();
  expect(again).not.toHaveBeenCalled(); // nothing stored there
  await env.registry.start();
  expect(sendCore).toHaveBeenCalledTimes(2);
});

it('sun-theme sends nothing without weather', async () => {
  const sendCore = vi.fn();
  const env = linkEnv([sunThemeLink({ stream: { sendCore } } as unknown as FeatureDeps)]);
  await env.emit('time.sun', sun);
  expect(sendCore).not.toHaveBeenCalled();
});

it('sun-theme stops republishing at start when the link is switched off', async () => {
  const sendCore = vi.fn();
  const env = linkEnv([sunThemeLink({ stream: { sendCore } } as unknown as FeatureDeps)], { weather: {} });
  await env.emit('time.sun', sun);
  env.registry.update('sun-theme', { enabled: false });
  sendCore.mockClear();
  await env.registry.start();
  expect(sendCore).not.toHaveBeenCalled();
});
