import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { Link } from '../../../src/core/links/registry.ts';
import { linkEnv } from './env.ts';

const sun = { sunrise: '2026-11-12T06:00:00Z', sunset: '2026-11-12T16:00:00Z', isDay: true };

function probe(over: Partial<Link> = {}, fn: (...a: never[]) => unknown = vi.fn()): { link: Link; fn: typeof fn } {
  return { fn, link: { id: 'probe', name: 'Probe', description: 'd', needs: ['weather'], defaultOn: true, on: { 'time.sun': fn as never }, ...over } };
}

describe('link registry', () => {
  it('disabled link receives nothing', async () => {
    const { link, fn } = probe();
    const env = linkEnv([link], { weather: {} });
    await env.emit('time.sun', sun);
    expect(fn).toHaveBeenCalledTimes(1);
    env.registry.update('probe', { enabled: false });
    await env.emit('time.sun', sun);
    expect(fn).toHaveBeenCalledTimes(1);
    env.registry.update('probe', { enabled: true });
    await env.emit('time.sun', sun);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('link with missing needed module is inactive and shown as unavailable', async () => {
    const { link, fn } = probe({ needs: ['weather', ['clock', 'focus']] });
    const env = linkEnv([link], { weather: {} });
    await env.emit('time.sun', sun);
    expect(fn).not.toHaveBeenCalled();
    expect(env.registry.list()[0]).toMatchObject({ id: 'probe', enabled: true, available: false, missing: ['clock or focus'] });
    env.modules['focus'] = { enabled: true, setupRan: true };
    await env.emit('time.sun', sun);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(env.registry.list()[0]).toMatchObject({ available: true, missing: [] });
    env.modules['weather']!.enabled = false; // a disabled module does not count
    expect(env.registry.list()[0]?.available).toBe(false);
  });

  it('5 errors disable the link and notify admins', async () => {
    const fn = vi.fn(() => {
      throw new Error('boom');
    });
    const env = linkEnv([probe({}, fn).link], { weather: {} });
    for (let i = 0; i < 4; i++) await env.emit('time.sun', sun);
    expect(env.notes).toHaveLength(0);
    await env.emit('time.sun', sun);
    expect(env.notes).toHaveLength(1);
    expect(env.notes[0]).toMatchObject({ level: 'warn', userIds: ['admin1'] });
    await env.emit('time.sun', sun);
    expect(fn).toHaveBeenCalledTimes(5);
    expect(env.registry.list()[0]).toMatchObject({ tripped: true, available: false });
  });

  it('a success resets the error count; async rejections count too', async () => {
    let fail = true;
    const fn = vi.fn(async () => {
      await Promise.resolve();
      if (fail) throw new Error('async boom');
    });
    const env = linkEnv([probe({}, fn).link], { weather: {} });
    for (let i = 0; i < 4; i++) await env.emit('time.sun', sun);
    fail = false;
    await env.emit('time.sun', sun);
    fail = true;
    for (let i = 0; i < 4; i++) await env.emit('time.sun', sun);
    expect(env.notes).toHaveLength(0);
    await env.emit('time.sun', sun);
    expect(env.notes).toHaveLength(1);
  });

  it('options validated', async () => {
    const seen: unknown[] = [];
    const fn = vi.fn((_p: unknown, ctx: { options: unknown }) => void seen.push(ctx.options));
    const { link } = probe({ options: z.object({ level: z.number().int().min(1).max(5).default(4) }) }, fn);
    const env = linkEnv([link], { weather: {} });
    await env.emit('time.sun', sun);
    expect(seen).toEqual([{ level: 4 }]);
    expect(() => env.registry.update('probe', { options: { level: 9 } })).toThrow(/invalid/i);
    expect(() => env.registry.update('probe', { options: { level: 2, extra: 1 } })).toThrow(/invalid/i);
    env.registry.update('probe', { options: { level: 2 } });
    await env.emit('time.sun', sun);
    expect(seen.at(-1)).toEqual({ level: 2 });
    expect(env.registry.list()[0]?.fields).toEqual([{ key: 'level', label: 'Level', required: false, default: 4, kind: 'number', min: 1, max: 5 }]);
    expect(env.registry.list()[0]?.values).toEqual({ level: 2 });
    expect(() => env.registry.update('nope', { enabled: true })).toThrow(/not found/i);
  });

  it('link state persists through ctx.state and links publish as core', async () => {
    const link: Link = {
      id: 'st', name: 'St', description: '', needs: [], defaultOn: true,
      on: {
        'time.sun': (_p, ctx) => {
          ctx.state.set('n', (ctx.state.get<number>('n') ?? 0) + 1);
          ctx.publish('timer.finished', { id: 'x', label: String(ctx.state.get('n')) });
        },
      },
    };
    const env = linkEnv([link]);
    await env.emit('time.sun', sun);
    await env.emit('time.sun', sun);
    expect(env.published.filter((p) => p.name === 'timer.finished').map((p) => p.payload)).toEqual([
      { id: 'x', label: '1' }, { id: 'x', label: '2' },
    ]);
  });
});
