import { expect, it } from 'vitest';
import { calendarWledLink } from '../../../src/core/links/calendar-wled.ts';
import { linkEnv } from './env.ts';

const ev = (tags: string[]) => ({ uid: 'u', title: 'Up', start: '2026-11-12T06:00:00Z', userIds: ['a'], tags });

it('calendar-wled publishes wled.apply.request with configured preset when started event has tag wake, nothing otherwise', async () => {
  const env = linkEnv([calendarWledLink], { calendar: {}, wled: {} });
  await env.emit('calendar.event.started', ev(['work']));
  expect(env.published).toEqual([]);
  await env.emit('calendar.event.started', ev(['wake']));
  expect(env.published).toEqual([{ name: 'wled.apply.request', payload: { target: 'all', preset: 'Wake' } }]);
  env.registry.update('calendar-wled', { options: { target: 'desk', preset: 'Sunrise' } });
  await env.emit('calendar.event.started', ev(['wake']));
  expect(env.published.at(-1)?.payload).toEqual({ target: 'desk', preset: 'Sunrise' });
});

it('calendar-wled is inactive without wled', async () => {
  const env = linkEnv([calendarWledLink], { calendar: {} });
  await env.emit('calendar.event.started', ev(['wake']));
  expect(env.published).toEqual([]);
});
