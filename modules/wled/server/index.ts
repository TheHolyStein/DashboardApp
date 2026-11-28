import { z } from 'zod';
import { DashError, type HostServices } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { Patch, type Config, type Snapshot } from '../manifest.js';
import { DEFAULT_NETSCAN_SOCKET, discover } from './netscan.js';
import { buildSnapshot, newTracker, prune, recordFailure, recordSuccess, type Tracker } from './state.js';
import { apply, boardPresets, cachedNames, readBoard, readConfig, resolveTarget } from './wled-api.js';

type Board = Config['boards'][number];

const FLASH_MS = 2000;
const FLASH: Patch = { on: true, bri: 255, color: '#ffffff', fx: 0 };

const ApplyBody = z
  .object({ target: z.string().min(1).max(40), patch: Patch.optional(), presetId: z.string().min(1).max(40).optional() })
  .refine((b) => (b.patch === undefined) !== (b.presetId === undefined), { message: 'send either patch or presetId' });

interface State {
  pusher: SnapshotPusher;
  tracker: Tracker;
  /** Pending flash restores, cleared at teardown. */
  timers: Set<ReturnType<typeof setTimeout>>;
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
  const refresh = async (host: HostServices, signal: AbortSignal): Promise<Snapshot> => {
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
    return push(config);
  };

  /** Sends the patch, then shows its effect in the snapshot right away; the next poll confirms it. */
  const applyNow = async (host: HostServices, target: string, patch: Patch): Promise<{ ok: string[]; failed: string[] }> => {
    const result = await apply(host, target, patch);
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

  const warnAdmins = async (host: HostServices, what: string): Promise<void> => {
    host.log.warn(`wled: ${what}`);
    const admins = (await host.users()).filter((u) => u.role === 'admin').map((u) => u.id);
    if (admins.length === 0) return;
    host.notify({ level: 'warn', title: `Lights: ${what}`, titleKey: 'm.wled.notify.request', vars: { label: what }, userIds: admins });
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

    setup(host) {
      state = { pusher: createSnapshotPusher(host), tracker: newTracker(), timers: new Set() };
    },

    teardown() {
      const s = need();
      for (const t of s.timers) clearTimeout(t);
      s.timers.clear();
      return Promise.resolve();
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
        if (!boards) return warnAdmins(host, `unknown target "${req.target}"`);
        const base = patchOfRequest(config, req);
        if (typeof base === 'string') return warnAdmins(host, base);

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

        const s = need();
        await Promise.all(
          boards.map(async (board) => {
            if (req.flash) {
              // Restore what the board last showed; a board never read yet is read now.
              let before = s.tracker.last.get(board.id);
              if (!before) before = await readBoard(host, signal, board).catch(() => undefined);
              const result = await applyNow(host, board.id, FLASH);
              if (before && result.ok.includes(board.id)) {
                const restore: Patch = { on: before.on, bri: before.bri, color: before.color, fx: before.fx };
                const timer = setTimeout(() => {
                  s.timers.delete(timer);
                  applyNow(host, board.id, restore).catch((err: unknown) =>
                    host.log.warn('wled: could not restore after flash', { board: board.id, err: String(err) }),
                  );
                }, FLASH_MS);
                s.timers.add(timer);
              }
              return;
            }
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
