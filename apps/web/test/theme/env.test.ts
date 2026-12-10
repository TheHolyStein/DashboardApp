import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { createSceneEnv } from '../../src/theme/env.svelte.js';

const fixture = (moduleId: string): unknown =>
  JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../modules', moduleId, 'fixtures/tile.json'), 'utf8'));

it('reads weather and moon from the snapshots the modules really push', () => {
  const env = createSceneEnv({ now: () => new Date('2026-01-01T12:00:00Z'), sun: () => null, setInterval: () => 0, clearInterval: () => {}, document: undefined });
  env.bindSnapshots(() => ({ weather: fixture('weather'), moon: fixture('moon') }));
  expect(env.weather).toBe('rain');
  expect(env.moonPhase).toBe(0.641);
  env.bindSnapshots(() => ({ weather: { needsSetup: true }, moon: undefined }));
  expect(env.weather).toBeNull();
  expect(env.moonPhase).toBeNull();
});
