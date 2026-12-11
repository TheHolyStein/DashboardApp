import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { Patch, type BoardState, type Config, type Snapshot } from '../manifest.js';
import { DEFAULT_NETSCAN_SOCKET, discover } from './netscan.js';
import { buildSnapshot, newTracker, prune, recordFailure, recordSuccess, type Tracker } from './state.js';
import { apply, boardPresets, cachedNames, readBoard, readConfig, resolveTarget } from './wled-api.js';

type Board = Config['boards'][number];

const FLASH_MS = 2000;
const BEFORE_COLOR_KEY = 'beforeColor';
const FLASH: Patch = { on: true, bri: 255, color: '#ffffff', fx: 0 };

/** The part of a reading that a patch can put back. */
const patchOf = (state: BoardState): Patch => ({ on: state.on, bri: state.bri, color: state.color, fx: state.fx });

const ApplyBody = z
  .object({ target: z.string().min(1).max(40), patch: Patch.optional(), presetId: z.string().min(1).max(40).optional() })
  .refine((b) => (b.patch === undefined) !== (b.presetId === undefined), { message: 'send either patch or presetId' });

interface State {
  pusher: SnapshotPusher;
  tracker: Tracker;
  /** Boards showing a flash right now: the timer that ends it and what to put back. */
  flashes: Map<string, { timer: ReturnType<typeof setTimeout>; restore: Patch }>;
  /** Boards whose restore failed twice: retried after the next good poll. */
  needsRestore: Map<string, Patch>;
  /** Per board, the state from before the first colour request (kept until `restore: true`, so warn then crit then ok restores the original). */
  beforeColor: Map<string, Patch>;
  /** The refresh running now, so concurrent callers share it. */
  inflight: Promise<Snapshot> | undefined;
}

export function createWledServer(opts: { netscanSocket?: string } = {}) {
  const socketPath = opts.netscanSocket ?? DEFAULT_NETSCAN_SOCKET;
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('wled: setup has not run');
    return state;
  };

  const push = (config: Config): Snapshot => {
    const s = need();
    const snapshot = buildSnapshot(s.tracker, config);
    s.pusher.push(null, snapshot);
    return snapshot;
  };

  /** Reads every board in parallel, updates the failure counts, publishes `device.offline` once per outage, pushes the snapshot. */
  const refresh = (host: HostServices, signal: AbortSignal): Promise<Snapshot> => {
    const s = need();
    s.inflight ??= doRefresh(host, signal).finally(() => {
      s.inflight = undefined;
    });
    return abortable(signal, s.inflight);
  };

  const doRefresh = async (host: HostServices, signal: AbortSignal): Promise<Snapshot> => {
    const s = need();
    const config = await abortable(signal, readConfig(host));
    prune(s.tracker, config);
    const results = await Promise.all(
      config.boards.map(async (board) => {
        try {
          return { board, reading: await readBoard(host, signal, board) };
        } catch (err) {
          if (signal.aborted) throw err;
          host.log.warn('wled: board did not answer', { board: board.id, err: String(err) });
          return { board, reading: null };
        }
      }),
    );
    for (const { board, reading } of results) {
      if (reading) {
        recordSuccess(s.tracker, reading);
      } else if (recordFailure(s.tracker, board.id)) {
        host.bus.publish('device.offline', { kind: 'wled', id: board.id, name: board.name });
        host.notify({
          level: 'warn',
          title: `${board.name} is offline`,
          titleKey: 'm.wled.notify.offline',
          vars: { label: board.name },
          dedupeKey: `wled.offline.${board.id}`,
        });
      }
    }
    // A board that came back after a failed flash restore gets its state back now.
    for (const { board, reading } of results) {
      const restore = s.needsRestore.get(board.id);
      if (reading && restore && !s.flashes.has(board.id)) await restoreBoard(host, board.id, restore);
    }
    return push(config);
  };

  /** Puts a board back after a flash: one retry, then it stays marked until a poll finds it reachable. */
  const restoreBoard = async (host: HostServices, id: string, restore: Patch): Promise<void> => {
    const s = need();
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if ((await applyNow(host, id, restore)).ok.includes(id)) {
          s.needsRestore.delete(id);
          return;
        }
      } catch (err) {
        host.log.warn('wled: restore after flash failed', { board: id, err: String(err) });
      }
    }
    s.needsRestore.set(id, restore);
  };

  /** Sends the patch, then shows its effect in the snapshot right away; the next poll confirms it. */
  const applyNow = async (host: HostServices, target: string, patch: Patch, remember = true): Promise<{ ok: string[]; failed: string[] }> => {
    const result = await apply(host, target, patch);
    if (!remember) return result; // a flash is not the board's state
    const s = need();
    for (const id of result.ok) {
      const last = s.tracker.last.get(id);
      if (!last) continue;
      s.tracker.last.set(id, {
        ...last,
        ...(patch.on !== undefined ? { on: patch.on } : {}),
        ...(patch.bri !== undefined ? { bri: patch.bri } : {}),
        ...(patch.color !== undefined ? { color: patch.color.toLowerCase() } : {}),
        ...(patch.fx !== undefined ? { fx: patch.fx } : {}),
      });
    }
    push(await readConfig(host));
    return result;
  };

  /** Writes the remembered states (or removes the key when nothing is left). */
  const saveBeforeColor = async (host: HostServices): Promise<void> => {
    const map = need().beforeColor;
    if (map.size === 0) await host.store.delete(BEFORE_COLOR_KEY);
    else await host.store.set(BEFORE_COLOR_KEY, Object.fromEntries(map));
  };

  const warnAdmins = async (host: HostServices, what: string, key: string): Promise<void> => {
    host.log.warn(`wled: ${what}`);
    const admins = (await host.users()).filter((u) => u.role === 'admin').map((u) => u.id);
    if (admins.length === 0) return;
    host.notify({ level: 'warn', title: `Lights: ${what}`, titleKey: 'm.wled.notify.request', vars: { label: what }, userIds: admins, dedupeKey: `wled.request.${key}` });
  };

  /** Shows the flash on one board and schedules putting back what the board showed before it. */
  const flashBoard = async (host: HostServices, signal: AbortSignal, board: Board): Promise<void> => {
    const s = need();
    if (s.flashes.has(board.id) || s.needsRestore.has(board.id)) return; // already flashing: keep the original state
    // What to restore must come from the board itself, not from a guess.
    const before = await readBoard(host, signal, board).catch(() => undefined);
    if (!before) {
      host.log.warn('wled: flash skipped, board did not answer', { board: board.id });
      return;
    }
    if (s.flashes.has(board.id)) return; // another flash got in while we were reading
    const result = await applyNow(host, board.id, FLASH, false);
    if (!result.ok.includes(board.id)) return;
    const restore = patchOf(before);
    const timer = setTimeout(() => {
      s.flashes.delete(board.id);
      void restoreBoard(host, board.id, restore);
    }, FLASH_MS);
    s.flashes.set(board.id, { timer, restore });
  };

  const patchOfRequest = (config: Config, req: { preset?: string | undefined; on?: boolean | undefined; color?: string | undefined }): Patch | string => {
    let patch: Patch = {};
    if (req.preset !== undefined) {
      const wanted = req.preset.toLowerCase();
      const preset = config.presets.find((p) => p.id.toLowerCase() === wanted || p.name.toLowerCase() === wanted);
      if (!preset) return `unknown preset "${req.preset}"`;
      patch = { ...preset.state };
    }
    if (req.on !== undefined) patch.on = req.on;
    if (req.color !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(req.color)) return `invalid color "${req.color}"`;
      patch.color = req.color;
    }
    return patch;
  };

  return defineServer({
    manifest,

    async setup(host) {
      // A colour request outlives the process: what the boards looked like before it is kept in the store.
      const saved = (await host.store.get<Record<string, Patch>>(BEFORE_COLOR_KEY)) ?? {};
      state = {
        pusher: createSnapshotPusher(host),
        tracker: newTracker(),
        flashes: new Map(),
        needsRestore: new Map(),
        beforeColor: new Map(Object.entries(saved)),
        inflight: undefined,
      };
    },

    // Boards still showing a flash are put back (best effort, bounded) before the process goes.
    async teardown(host) {
      const s = need();
      const pending = [...s.flashes.entries()];
      for (const [, f] of pending) clearTimeout(f.timer);
      s.flashes.clear();
      const work = Promise.all([...pending.map(([id, f]) => [id, f.restore] as const), ...s.needsRestore].map(([id, restore]) => restoreBoard(host, id, restore)));
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([work, new Promise<void>((r) => (timer = setTimeout(r, 2000)))]);
      clearTimeout(timer);
    },

    jobs: {
      poll: async ({ host, signal }) => void (await refresh(host, signal)),
      // Runs without a viewer so an unreachable board is noticed (and announced) on its own, only slower.
      presence: async ({ host, signal }) => void (await refresh(host, signal)),
    },

    on: {
      'wled.apply.request': async (req, host) => {
        const signal = new AbortController().signal;
        const config = await readConfig(host);
        const boards = resolveTarget(config, req.target);
        if (!boards) return warnAdmins(host, `unknown target "${req.target}"`, `target.${req.target}`);
        const s = need();
        if (req.restore) {
          // The state a colour request replaced; boards with nothing remembered are left alone.
          await Promise.all(
            boards.map(async (board) => {
              const before = s.beforeColor.get(board.id);
              if (!before) return;
              s.beforeColor.delete(board.id);
              await restoreBoard(host, board.id, before);
            }),
          );
          await saveBeforeColor(host);
          return;
        }
        const base = patchOfRequest(config, req);
        if (typeof base === 'string') return warnAdmins(host, base, `request.${req.target}.${req.preset ?? req.color ?? ''}`);

        // Per board: an effect is named, and every board numbers its effects itself.
        const patchFor = async (board: Board): Promise<Patch | null> => {
          if (req.effect === undefined) return base;
          const wanted = req.effect.toLowerCase();
          const fx = (await cachedNames(host, signal, board, 'effects')).findIndex((n) => n.toLowerCase() === wanted);
          if (fx < 0) {
            host.log.warn('wled: board has no such effect', { board: board.id, effect: req.effect });
            return Object.keys(base).length > 0 ? base : null;
          }
          return { ...base, fx };
        };

        await Promise.all(
          boards.map(async (board) => {
            if (req.color !== undefined && !req.flash && !s.beforeColor.has(board.id)) {
              // Read the board itself, not our last poll: this is what `restore` must put back.
              const before = await readBoard(host, signal, board).catch(() => undefined);
              if (before && !s.beforeColor.has(board.id)) {
                s.beforeColor.set(board.id, patchOf(before));
                await saveBeforeColor(host);
              }
            }
            if (req.flash) return flashBoard(host, signal, board);
            const patch = await patchFor(board);
            if (patch) await applyNow(host, board.id, patch);
          }),
        );
      },
    },

    routes(r, host) {
      const boardOf = async (id: string | undefined): Promise<Board> => {
        const board = (await readConfig(host)).boards.find((b) => b.id === id);
        if (!board) throw new DashError('not_found', 'Not found');
        return board;
      };

      r.get('/state', { level: 'view' }, async (): Promise<Snapshot> => {
        const s = need();
        const config = await readConfig(host);
        // Before the first poll nothing is known yet: look now rather than answering "everything offline".
        if (config.boards.length > 0 && s.tracker.last.size === 0 && s.tracker.failures.size === 0) {
          return refresh(host, new AbortController().signal);
        }
        return buildSnapshot(s.tracker, config);
      });

      // Lets the settings dialog show admin-only helpers (the server still enforces the role on each route).
      r.get('/me', { level: 'view' }, (req) => ({ admin: req.user.role === 'admin' }));

      // Dashboard scenes, for the detail view's buttons. The admin's own config; nothing secret in it.
      r.get('/presets', { level: 'view' }, async () => (await readConfig(host)).presets);

      r.post('/apply', { level: 'edit', body: ApplyBody }, async (req) => {
        const config = await readConfig(host);
        let patch = req.body.patch;
        if (req.body.presetId !== undefined) {
          const preset = config.presets.find((p) => p.id === req.body.presetId);
          if (!preset) throw new DashError('not_found', 'Unknown preset');
          patch = preset.state;
        }
        return applyNow(host, req.body.target, patch ?? {});
      });

      r.get('/boards/:id/effects', { level: 'view' }, async (req) => {
        const board = await boardOf(req.params['id']);
        const signal = new AbortController().signal;
        const named = (list: string[]): Array<{ id: number; name: string }> =>
          list.map((name, id) => ({ id, name })).filter((e) => e.name !== 'RSVD' && e.name !== '-');
        const [effects, palettes] = await Promise.all([
          cachedNames(host, signal, board, 'effects'),
          cachedNames(host, signal, board, 'palettes'),
        ]);
        return { effects: named(effects), palettes: named(palettes) };
      });

      r.get('/boards/:id/presets', { level: 'view' }, async (req) => boardPresets(host, await boardOf(req.params['id'])));

      r.post('/discover', { level: 'edit' }, async (req) => {
        if (req.user.role !== 'admin') throw new DashError('forbidden', 'Only an admin can search for boards');
        return discover(socketPath);
      });
    },
  });
}

export default createWledServer();
