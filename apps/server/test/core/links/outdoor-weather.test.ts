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

const rain = wx({ nextPrecip: { at: '2026-11-12T22:30:00Z', mm: 2 } });

it('outdoor-weather: an event over midnight notifies once, however many day summaries list it', async () => {
  const env = mk();
  env.clock.now = new Date('2026-11-12T20:00:00Z');
  const night = (date: string) => ({
    userId: 'u1', date,
    events: [{ uid: 'e9', title: 'Stargazing', start: '2026-11-12T22:00:00Z', end: '2026-11-13T02:00:00Z', allDay: false, tags: ['outdoor'] }],
  });
  await env.emit('weather.updated', rain);
  await env.emit('calendar.day.summary', night('2026-11-12'));
  await env.emit('calendar.day.summary', night('2026-11-13'));
  await env.emit('weather.updated', rain);
  expect(env.notes).toHaveLength(1);
});

it('outdoor-weather keeps two users apart and an all-day event notifies once', async () => {
  const env = mk();
  const allDay = (userId: string) => ({
    userId, date: '2026-11-12',
    events: [{ uid: 'e2', title: 'Fair', start: '2026-11-12T00:00:00Z', end: '2026-11-13T00:00:00Z', allDay: true, tags: ['outdoor'] }],
  });
  await env.emit('calendar.day.summary', allDay('u1'));
  await env.emit('calendar.day.summary', allDay('u2'));
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T23:00:00Z', mm: 1 } }));
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T23:30:00Z', mm: 1 } }));
  expect(env.notes.map((n) => n.userIds)).toEqual([['u1'], ['u2']]);
});

it('outdoor-weather ignores a stale summary whose date is past', async () => {
  const env = mk();
  const stale = {
    userId: 'u1', date: '2026-11-10',
    events: [{ uid: 'e3', title: 'Old', start: '2026-11-10T00:00:00Z', end: '2026-11-14T00:00:00Z', allDay: true, tags: ['outdoor'] }],
  };
  await env.emit('calendar.day.summary', stale);
  await env.emit('weather.updated', rain);
  expect(env.notes).toHaveLength(0);
});

it('outdoor-weather forgets old notified keys', async () => {
  const env = mk();
  await env.emit('weather.updated', wx({ nextPrecip: { at: '2026-11-12T13:00:00Z', mm: 2 } }));
  await env.emit('calendar.day.summary', day(['outdoor']));
  expect(env.notes).toHaveLength(1);
  env.clock.now = new Date('2026-11-16T10:00:00Z');
  await env.emit('weather.updated', rain);
  expect(env.state.get('outdoor-weather\u0000notified')).toEqual([]);
});

it('outdoor-weather: a multi-day event that started days ago notifies once across weather updates', async () => {
  const env = mk();
  const trip = {
    userId: 'u1', date: '2026-11-12',
    events: [{ uid: 'trip', title: 'Trip', start: '2026-11-09T08:00:00Z', end: '2026-11-15T18:00:00Z', allDay: false, tags: ['outdoor'] }],
  };
  await env.emit('calendar.day.summary', trip);
  for (let i = 0; i < 4; i++) await env.emit('weather.updated', wx({ nextPrecip: { at: `2026-11-13T1${i}:00:00Z`, mm: 1 } }));
  expect(env.notes).toHaveLength(1);
  // and the key goes only once the event is over by a day
  env.clock.now = new Date('2026-11-17T10:00:00Z');
  await env.emit('weather.updated', wx());
  expect(env.state.get('outdoor-weather\u0000notified')).toEqual([]);
});
