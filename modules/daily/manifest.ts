import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

export const KINDS = ['quote', 'photo', 'art'] as const;
export type Kind = (typeof KINDS)[number];

export const settings = z.object({
  kind: z.enum(KINDS).default('quote').meta({ label: 'Show' }),
  fit: z.enum(['cover', 'contain']).default('cover').meta({ label: 'Image fit' }),
  showCaption: z.boolean().default(true).meta({ label: 'Show caption' }),
});
export type Settings = z.infer<typeof settings>;

export type QuoteSnapshot = { kind: 'quote'; text: string; author: string; date: string };
export type ImageSnapshot = {
  kind: 'photo' | 'art';
  title: string;
  /** Plain text, sanitised on the server. */
  credit: string;
  sourceUrl: string;
  /** sha256 of the re-encoded WebP, served from `GET /img/:hash`. */
  imageHash: string;
  thumbHash: string;
  date: string;
};
export type Snapshot = QuoteSnapshot | ImageSnapshot;

export default defineManifest({
  id: 'daily',
  name: 'Daily',
  description: 'A quote, photo or artwork of the day.',
  version: '0.1.0',
  icon: 'note',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 4, h: 3 }, min: { w: 2, h: 2 }, max: { w: 12, h: 8 } },
  settings,
  config: z.object({}),
  levels: ['view'],
  jobs: [{ name: 'pick', intervalSec: 3600, mode: 'always', per: 'instance' }],
  publishes: [],
  subscribes: [],
  outbound: [
    { kind: 'host', host: 'zenquotes.io' },
    { kind: 'host', host: 'commons.wikimedia.org' },
    { kind: 'host', host: 'upload.wikimedia.org' },
    { kind: 'host', host: 'api.wikimedia.org' },
    { kind: 'host', host: 'api.artic.edu' },
    { kind: 'host', host: 'www.artic.edu' },
  ],
});
