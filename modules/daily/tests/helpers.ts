import sharp from 'sharp';
import type { ModuleInstance } from '@dash/contract';
import { createMockHostWithSetup, loadFixture, type MockHost } from '@dash/module-kit/testing';
import { settings as settingsSchema, type Settings } from '../manifest.js';
import server from '../server/index.js';

export const dir = import.meta.dirname + '/..';
export const NOW = new Date('2026-11-28T08:00:00.000Z');

export const instance = (id: string, over: Partial<Settings> = {}): ModuleInstance<Settings> => ({
  id,
  ownerId: 'u1',
  pageId: 'p1',
  settings: settingsSchema.parse(over),
});

/** A small generated picture (sharp builds it; no fixture files, no network). */
export function makeImage(format: 'jpeg' | 'png' | 'webp' | 'gif', width = 2400, height = 1200): Promise<Buffer> {
  const base = sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } });
  return base[format]().toBuffer();
}

export function respondOk(host: MockHost): void {
  host.respond('zenquotes.io', { data: loadFixture(dir, 'quote') });
}

export async function respondImages(host: MockHost, data?: Buffer): Promise<void> {
  const img = data ?? (await makeImage('jpeg'));
  host.respond('upload.wikimedia.org', { data: img });
  host.respond('www.artic.edu/iiif', { data: img });
}

export async function setup(opts: { instances?: Array<ModuleInstance<Settings>>; now?: Date } = {}) {
  const host = await createMockHostWithSetup(server, {
    now: opts.now ?? NOW,
    prepare: (h) => {
      h.setInstances(opts.instances ?? []);
    },
  });
  const job = (inst: ModuleInstance<Settings>, signal = new AbortController().signal): Promise<void> => {
    const fn = server.jobs?.['pick'];
    if (!fn) throw new Error('no job pick');
    return fn({ host, instance: inst, signal });
  };
  return { host, job };
}

export const makeArtFixture = (): unknown => loadFixture(dir, 'art');
