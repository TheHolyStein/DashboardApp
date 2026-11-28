import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

const language = z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9 .+#-]{0,39}$/, 'a language name');
const topic = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{0,49}$/, 'a topic');

/** Per-instance settings. Empty `languages` = any language. */
export const settings = z.object({
  languages: z.array(language).max(5).default([]).meta({ label: 'Languages' }),
  topics: z.array(topic).max(5).default([]).meta({ label: 'Topics' }),
  minStars: z.number().int().min(0).max(1_000_000).default(50).meta({ label: 'Minimum stars' }),
  window: z.enum(['week', 'month', 'year']).default('month').meta({ label: 'Created within' }),
});
export type Settings = z.infer<typeof settings>;

/** The optional API token is a declared module secret (`manifest.secrets`), not config. */
export const config = z.object({});
export type Config = z.infer<typeof config>;

export type Snapshot = {
  fullName: string;
  description: string;
  stars: number;
  language: string | null;
  topics: string[];
  url: string;
  date: string;
};

/** Body of `GET /readme`: plain text, never markup. */
export type ReadmeData = { fullName: string; text: string };
/** Body of `GET /history`, newest first. */
export type HistoryData = { items: Array<{ date: string; fullName: string; url: string }> };

export default defineManifest({
  id: 'github',
  name: 'GitHub',
  description: 'A new, popular GitHub repository each day, matching your languages and topics.',
  version: '0.1.0',
  icon: 'github',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 4, h: 2 }, min: { w: 2, h: 2 }, max: { w: 8, h: 6 }, staleAfterSec: 7200 },
  settings,
  config,
  levels: ['view', 'edit'],
  jobs: [{ name: 'pick', intervalSec: 3600, mode: 'always', per: 'instance' }],
  publishes: ['item.readLater'],
  subscribes: [],
  outbound: [{ kind: 'host', host: 'api.github.com' }],
  secrets: [{ name: 'token', label: 'GitHub token (optional, raises the rate limit)' }],
});
