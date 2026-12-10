import { expect, it } from 'vitest';
import { focusWledLink } from '../../../src/core/links/focus-wled.ts';
import { linkEnv } from './env.ts';

it('focus-wled applies the preset of each phase and nothing for an empty one', async () => {
  const env = linkEnv([focusWledLink], { focus: {}, wled: {} });
  await env.emit('focus.phase', { phase: 'work' });
  await env.emit('focus.phase', { phase: 'break' });
  await env.emit('focus.phase', { phase: 'idle' });
  expect(env.published.map((p) => p.payload)).toEqual([
    { target: 'all', preset: 'Focus' },
    { target: 'all', preset: 'Break' },
  ]);
  env.registry.update('focus-wled', { options: { idle: 'Evening' } });
  await env.emit('focus.phase', { phase: 'idle' });
  expect(env.published.at(-1)?.payload).toEqual({ target: 'all', preset: 'Evening' });
});
