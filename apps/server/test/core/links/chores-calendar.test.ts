import { expect, it, vi } from 'vitest';
import type { FeatureDeps } from '../../../src/core/features.ts';
import { choresCalendarLink } from '../../../src/core/links/chores-calendar.ts';
import { flush, linkEnv } from './env.ts';

it('chores-calendar writes the calendar kv flag at start and when toggled', async () => {
  const set = vi.fn(() => Promise.resolve());
  const store = vi.fn(() => ({ set }));
  const env = linkEnv([choresCalendarLink({ store } as unknown as FeatureDeps)], { todo: {}, calendar: {} });
  await env.registry.start();
  expect(store).toHaveBeenCalledWith('calendar');
  expect(set).toHaveBeenLastCalledWith('showChores', true);
  env.registry.update('chores-calendar', { enabled: false });
  await flush();
  expect(set).toHaveBeenLastCalledWith('showChores', false);
  env.registry.update('chores-calendar', { enabled: true });
  await flush();
  expect(set).toHaveBeenLastCalledWith('showChores', true);
});

it('chores-calendar writes false at start when todo is missing', async () => {
  const set = vi.fn(() => Promise.resolve());
  const env = linkEnv([choresCalendarLink({ store: () => ({ set }) } as unknown as FeatureDeps)], { calendar: {} });
  await env.registry.start();
  expect(set).toHaveBeenLastCalledWith('showChores', false);
});

it('chores-calendar follows its needed modules being switched off and on at runtime', async () => {
  const set = vi.fn(() => Promise.resolve());
  const env = linkEnv([choresCalendarLink({ store: () => ({ set }) } as unknown as FeatureDeps)], { todo: {}, calendar: {} });
  await env.registry.start();
  env.modules['todo']!.enabled = false;
  env.registry.modulesChanged();
  await flush();
  expect(set).toHaveBeenLastCalledWith('showChores', false);
  const calls = set.mock.calls.length;
  env.registry.modulesChanged(); // no flip: nothing written again
  await flush();
  expect(set.mock.calls.length).toBe(calls);
  env.modules['todo']!.enabled = true;
  env.registry.modulesChanged();
  await flush();
  expect(set).toHaveBeenLastCalledWith('showChores', true);
});
