import { z } from 'zod';
import { defineManifest } from '@dash/module-kit';

const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;
/** `host`, `host:port` (name or IPv4 address): what the server's `lanDevice` rule can match. No scheme, path or credentials. */
const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(:\d{1,5})?$/;

const patch = z.object({
  on: z.boolean().optional(),
  bri: z.number().int().min(0).max(255).optional(),
  color: z.string().regex(HEX).optional(),
  fx: z.number().int().min(0).max(255).optional(),
  ps: z.number().int().min(-1).max(250).optional(),
});
/** What a scene or a request may change on a target. Anything left out stays as it is. */
export const Patch = patch;
export type Patch = z.infer<typeof patch>;

export const settings = z.object({
  /** Board or group ids shown as buttons on the tile. Empty = every group, then every board. */
  targets: z.array(z.string()).max(64).default([]),
  showBrightness: z.boolean().default(false),
});
export type Settings = z.infer<typeof settings>;

const board = z.object({
  id: z.string().regex(ID).meta({ label: 'Id', help: 'Short and unique, e.g. desk' }),
  name: z.string().trim().min(1).max(60),
  host: z.string().trim().regex(HOST).meta({ label: 'Address', help: 'IP address or host name of the board, e.g. 192.168.1.40' }),
  icon: z.string().max(40).default('wled').meta({ widget: 'icon' }),
});
const group = z.object({
  id: z.string().regex(ID).meta({ label: 'Id' }),
  name: z.string().trim().min(1).max(60),
  icon: z.string().max(40).default('wled').meta({ widget: 'icon' }),
  boardIds: z.array(z.string()).max(64).default([]).meta({ label: 'Board ids' }),
});
const preset = z.object({
  id: z.string().regex(ID).meta({ label: 'Id' }),
  name: z.string().trim().min(1).max(60),
  state: patch.default({}),
});

/** The hosts `host.http` may reach with `rule: 'lanDevice'`: the board addresses, de-duplicated. */
export const lanHostsOf = (boards: ReadonlyArray<{ host: string }>): string[] => [...new Set(boards.map((b) => b.host))];

export const config = z
  .object({
    boards: z.array(board).max(64).default([]),
    groups: z.array(group).max(32).default([]),
    presets: z.array(preset).max(64).default([]),
    /** Derived from `boards` on every parse (the server reads this key for the `lanDevice` rule). Do not edit. */
    lanHosts: z.array(z.string()).default([]).meta({ label: 'Allowed hosts', help: 'Filled in from the board addresses when you save.' }),
  })
  .check(z.overwrite((c) => ({ ...c, lanHosts: lanHostsOf(c.boards) })))
  .superRefine((c, ctx) => {
    const seen = new Set<string>(['all']);
    for (const [kind, list] of [['boards', c.boards], ['groups', c.groups]] as const) {
      list.forEach((x, i) => {
        if (seen.has(x.id)) ctx.addIssue({ code: 'custom', path: [kind, i, 'id'], message: 'Board and group ids must be unique ("all" is reserved)' });
        seen.add(x.id);
      });
    }
  });
export type Config = z.infer<typeof config>;

export interface BoardState {
  id: string;
  name: string;
  icon: string;
  online: boolean;
  on: boolean;
  bri: number;
  /** #rrggbb of segment 0 */
  color: string;
  fx: number;
  fxName: string;
  version: string | null;
}
export type GroupState = { id: string; name: string; icon: string; boardIds: string[]; on: 'all' | 'some' | 'none'; online: number; total: number };
export type Snapshot = { boards: BoardState[]; groups: GroupState[] };

export default defineManifest({
  id: 'wled',
  name: 'Lights',
  description: 'Switch and colour WLED light boards and groups, and apply scenes.',
  version: '0.1.0',
  icon: 'wled',
  scope: 'shared',
  multiInstance: true,
  tile: { default: { w: 4, h: 2 }, min: { w: 2, h: 1 }, max: { w: 8, h: 6 } },
  settings,
  config,
  levels: ['view', 'edit'],
  jobs: [
    { name: 'poll', intervalSec: 15, mode: 'whenViewed', per: 'module' },
    { name: 'presence', intervalSec: 120, mode: 'always', per: 'module' },
  ],
  publishes: ['device.offline'],
  subscribes: ['wled.apply.request'],
  outbound: [{ kind: 'lanDevice' }],
});
