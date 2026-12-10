import { expect, it } from 'vitest';
import { outdoorWeatherLink } from '../../../src/core/links/outdoor-weather.ts';
import { linkEnv } from './env.ts';

const day = (tags: string[]) => ({
  userId: 'u1', date: '2026-11-12',
  events: [{ uid: 'e1', title: 'Hike', start: '2026-11-12T12:00:00Z', end: '2026-11-12T15:00:00Z', allDay: false, tags }],
});
const wx = (over: Partial<{ nextPrecip: { at: string; mm: number } | null; pollenMax: number | null }> = {}) => ({
  condition: 'cloudy' as const, tempC: 10, nextPrecip: null, pollenMax: null, aqi: null, ...over,
});
const mk = () => linkEnv([outdoorWeatherLink], { calendar: {}, weather: {} });

it('outdoor-weather notifies once per event, not again on later weather updates', async () => {
  const env = mk();
  await env.emit('calendar.day.summary', day(['outdoor']));
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T13:00:00Z', mm: 2 } }));
  expect(env.notes).toHaveLength(1);
  expect(env.notes[0]).toMatchObject({ userIds: ['u1'] });
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T13:30:00Z', mm: 3 } }));
  await env.emit('calendar.day.summary', day(['outdoor']));
  expect(env.notes).toHaveLength(1);
});

it('outdoor-weather ignores untagged events, late rain, finished events; pollen at the level notifies', async () => {
  const env = mk();
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T13:00:00Z', mm: 2 } }));
  await env.emit('calendar.day.summary', day(['indoor']));
  expect(env.notes).toHaveLength(0);
  await env.emit('calendar.day.summary', day(['outdoor']));
  expect(env.notes).toHaveLength(1);

  const late = mk();
  await late.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T18:00:00Z', mm: 2 }, pollenMax: 3 }));
  await late.emit('calendar.day.summary', day(['outdoor']));
  expect(late.notes).toHaveLength(0);
  await late.emit('weather.updated', wx({ pollenMax: 4 }));
  expect(late.notes).toHaveLength(1);

  const over = mk();
  over.clock.now = new Date('2026-11-12T16:00:00Z');
  await over.emit('weather.updated', wx({ pollenMax: 5 }));
  await over.emit('calendar.day.summary', day(['outdoor']));
  expect(over.notes).toHaveLength(0);
});
