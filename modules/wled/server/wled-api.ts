import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable } from '@dash/module-kit';
import { config as configSchema, type BoardState, type Config, type Patch } from '../manifest.js';

type Board = Config['boards'][number];

const TIMEOUT_MS = 2000;
const LIST_TTL_MS = 24 * 60 * 60 * 1000;
const LAN = { rule: 'lanDevice', timeoutMs: TIMEOUT_MS } as const;

const WledState = z.object({
  on: z.boolean(),
  bri: z.number(),
  seg: z
    .array(z.object({ id: z.number().optional(), col: z.array(z.array(z.number())).optional(), fx: z.number().optional() }))
    .default([]),
});
const WledInfo = z.object({ ver: z.string().optional() });
const NameList = z.array(z.string());
const PresetFile = z.record(z.string(), z.object({ n: z.string().optional() }).passthrough());

export type WledStateJson = z.infer<typeof WledState>;
export type WledInfoJson = z.infer<typeof WledInfo>;

export async function readConfig(host: HostServices): Promise<Config> {
  const parsed = configSchema.safeParse((await host.config<unknown>()) ?? {});
  return parsed.success ? parsed.data : configSchema.parse({});
}

const url = (board: Board, path: string): string => `http://${board.host}${path}`;

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

export function mapBoard(board: Board, state: WledStateJson, info: WledInfoJson, effects: readonly string[]): BoardState {
  const seg = state.seg.find((s) => s.id === 0) ?? state.seg[0];
  const rgb = seg?.col?.[0] ?? [0, 0, 0];
  const fx = seg?.fx ?? 0;
  return {
    id: board.id,
    name: board.name,
    icon: board.icon,
    online: true,
    on: state.on,
    bri: Math.round(state.bri),
    color: `#${hex2(rgb[0] ?? 0)}${hex2(rgb[1] ?? 0)}${hex2(rgb[2] ?? 0)}`,
    fx,
    fxName: effects[fx] ?? '',
    version: info.ver ?? null,
  };
}

/** The body of `POST /json/state` for a patch. Colour and effect go to segment 0. */
export function toWledState(patch: Patch): object {
  const body: Record<string, unknown> = {};
  if (patch.on !== undefined) body['on'] = patch.on;
  if (patch.bri !== undefined) body['bri'] = Math.max(0, Math.min(255, Math.round(patch.bri)));
  if (patch.ps !== undefined) body['ps'] = patch.ps;
  const seg: Record<string, unknown> = {};
  if (patch.color !== undefined) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(patch.color);
    if (!m) throw new DashError('invalid', 'color must be #rrggbb');
    seg['col'] = [[parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)]];
  }
  if (patch.fx !== undefined) seg['fx'] = patch.fx;
  if (Object.keys(seg).length > 0) body['seg'] = [{ id: 0, ...seg }];
  return body;
}

async function getJson<T>(host: HostServices, board: Board, path: string, schema: z.ZodType<T>): Promise<T> {
  const res = await host.http.fetch<unknown>(url(board, path), LAN);
  if (res.status >= 400) throw new DashError('upstream', `${board.id}: HTTP ${res.status}`);
  const parsed = schema.safeParse(res.data);
  if (!parsed.success) throw new DashError('upstream', `${board.id}: unexpected response from ${path}`);
  return parsed.data;
}

/** Name lists change only with a firmware update: cached per board for 24 h. A failed fetch yields what is cached or `[]`. */
export async function cachedNames(host: HostServices, signal: AbortSignal, board: Board, kind: 'effects' | 'palettes'): Promise<string[]> {
  const key = `${kind}:${board.id}`;
  const hit = await abortable(signal, host.store.get<{ at: number; list: string[] }>(key));
  const now = host.now().getTime();
  if (hit && now - hit.at < LIST_TTL_MS) return hit.list;
  try {
    const list = await abortable(signal, getJson(host, board, `/json/${kind}`, NameList));
    await abortable(signal, host.store.set(key, { at: now, list }));
    return list;
  } catch (err) {
    if (signal.aborted) throw err;
    return hit?.list ?? [];
  }
}

/** Reads state and info of one board. Throws when the board does not answer. */
export async function readBoard(host: HostServices, signal: AbortSignal, board: Board): Promise<BoardState> {
  const [state, info] = await abortable(
    signal,
    Promise.all([getJson(host, board, '/json/state', WledState), getJson(host, board, '/json/info', WledInfo)]),
  );
  return mapBoard(board, state, info, await cachedNames(host, signal, board, 'effects'));
}

export async function writeBoard(host: HostServices, board: Board, patch: Patch): Promise<void> {
  const res = await host.http.fetch<unknown>(url(board, '/json/state'), {
    ...LAN,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(toWledState(patch)),
  });
  if (res.status >= 400) throw new DashError('upstream', `${board.id}: HTTP ${res.status}`);
}

/** The board's own presets, from `/presets.json`; empty slots are skipped. */
export async function boardPresets(host: HostServices, board: Board): Promise<Array<{ id: number; name: string }>> {
  const file = await getJson(host, board, '/presets.json', PresetFile);
  return Object.entries(file)
    .map(([id, p]) => ({ id: Number(id), name: p.n ?? '' }))
    .filter((p) => Number.isInteger(p.id) && p.id > 0 && p.name !== '')
    .sort((a, b) => a.id - b.id);
}

/** Board ids a target stands for: a board id, a group id, or `all`. `null` for an unknown target. */
export function resolveTarget(config: Config, target: string): Board[] | null {
  if (target === 'all') return config.boards;
  const direct = config.boards.find((b) => b.id === target);
  if (direct) return [direct];
  const group = config.groups.find((g) => g.id === target);
  if (group) return config.boards.filter((b) => group.boardIds.includes(b.id));
  return null;
}

/** Sends `patch` to every board of `target` in parallel. A failing board is reported, never thrown. */
export async function apply(host: HostServices, target: string, patch: Patch): Promise<{ ok: string[]; failed: string[] }> {
  const config = await readConfig(host);
  const boards = resolveTarget(config, target);
  if (!boards) throw new DashError('not_found', `unknown target "${target}"`);
  toWledState(patch); // an invalid patch throws before anything is sent
  const results = await Promise.allSettled(boards.map((b) => writeBoard(host, b, patch)));
  const ok: string[] = [];
  const failed: string[] = [];
  results.forEach((r, i) => (r.status === 'fulfilled' ? ok : failed).push(boards[i]!.id));
  return { ok, failed };
}
