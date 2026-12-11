import { expect, it } from 'vitest';
import { timerWledLink } from '../../../src/core/links/timer-wled.ts';
import { linkEnv } from './env.ts';

it('timer-wled flashes when a timer finishes, with clock or focus', async () => {
  for (const mod of ['clock', 'focus']) {
    const env = linkEnv([timerWledLink], { [mod]: {}, wled: {} });
    await env.emit('timer.finished', { id: '1', label: 'Tea' });
    expect(env.published).toEqual([{ name: 'wled.apply.request', payload: { target: 'all', flash: true } }]);
  }
});

it('timer-wled ignores timers when wled disabled', async () => {
  const env = linkEnv([timerWledLink], { clock: {}, wled: { enabled: false } });
  await env.emit('timer.finished', { id: '1', label: 'Tea' });
  expect(env.published).toEqual([]);
  const none = linkEnv([timerWledLink], { wled: {} });
  await none.emit('timer.finished', { id: '1', label: 'Tea' });
  expect(none.published).toEqual([]);
});
