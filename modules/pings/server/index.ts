import { z } from 'zod';
import { DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  config as configSchema,
  settings as settingsSchema,
  type Config,
  type DetailData,
  type HistoryData,
  type Settings,
  type Snapshot,
  type Target,
} from '../manifest.js';
import { advance, emptyState, pingTarget, type TargetState } from './check.js';
import { compact, DAY, dropSeriesNotIn, history, insertRaw, SAMPLES_SQL, uptime } from './samples.js';

const STATE_PREFIX = 'state:';

const DetailQuery = z.object({ id: z.string().min(1).max(40) });
const HistoryQuery = z
  .object({
    series: z.string().regex(/^(ms|up):[a-z0-9][a-z0-9-]{0,39}$/),
    from: z.coerce.number().int().nonnegative(),
    to: z.coerce.number().int().nonnegative(),
  })
  .refine((q) => q.to > q.from, { message: 'to must be after from' });

/** Parsed inside the handler, after the instance check, so a caller who may not see the instance gets 404 rather than 422. */
function parseQuery<S extends z.ZodType>(schema: S, query: unknown): z.infer<S> {
  const parsed = schema.safeParse(query ?? {});
  if (!parsed.success) throw new DashError('invalid', 'invalid query', parsed.error.issues);
  return parsed.data;
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('pings: setup has not run');
    return pusher;
  };

  /** `valid: false` = the stored config did not parse: run with no targets, but never treat that as "all targets were removed". */
  const readConfig = async (host: HostServices, signal: AbortSignal): Promise<Config & { valid: boolean }> => {
    const raw = await abortable(signal, host.config<unknown>());
    const parsed = configSchema.safeParse(raw ?? {});
    if (parsed.success) return { ...parsed.data, valid: true };
    host.log.warn('pings: stored config is invalid; skipping cleanup', { issues: parsed.error.issues.length });
    return { ...configSchema.parse({}), valid: false };
  };

  const settingsOf = (instance: ModuleInstance): Settings => {
    const parsed = settingsSchema.safeParse(instance.settings ?? {});
    return parsed.success ? parsed.data : settingsSchema.parse({});
  };

  /** Empty `targetIds` shows every target. */
  const visibleTargets = (config: Config, settings: Settings): Target[] =>
    settings.targetIds.length === 0 ? config.targets : config.targets.filter((t) => settings.targetIds.includes(t.id));

  const readState = async (host: HostServices, signal: AbortSignal, id: string): Promise<TargetState> =>
    (await abortable(signal, host.store.get<TargetState>(STATE_PREFIX + id))) ?? emptyState();

  const snapshotOf = (targets: Target[], states: Map<string, TargetState>): Snapshot => ({
    targets: targets.map((t) => {
      const s = states.get(t.id) ?? emptyState();
      return { id: t.id, name: t.name, icon: t.icon, up: s.up, ms: s.ms, since: s.since };
    }),
  });

  const pushAll = async (host: HostServices, signal: AbortSignal, config: Config, states: Map<string, TargetState>): Promise<void> => {
    const instances = await abortable(signal, host.instances<unknown>());
    for (const instance of instances) pusherOf().push(instance.id, snapshotOf(visibleTargets(config, settingsOf(instance)), states));
  };

  return defineServer({
    manifest,
    migrations: [
      { id: 1, up: SAMPLES_SQL + '\nCREATE INDEX m_pings_samples_t ON m_pings_samples (res, t);' },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    onInstanceChange(kind, instance) {
      if (kind === 'removed') pusherOf().forget(instance.id);
      return Promise.resolve();
    },

    jobs: {
      check: async ({ host, signal }) => {
        const config = await readConfig(host, signal);
        const results = await Promise.all(config.targets.map((t) => pingTarget(host, signal, t)));
        const now = host.now();
        const nowIso = now.toISOString();

        const states = new Map<string, TargetState>();
        const flips: Array<{ target: Target; flip: 'down' | 'up' }> = [];
        const samples: Array<{ series: string; v: number }> = [];
        for (const [i, target] of config.targets.entries()) {
          const result = results[i];
          if (!result) continue;
          const { state, flip } = advance(await readState(host, signal, target.id), result, nowIso);
          states.set(target.id, state);
          if (flip) flips.push({ target, flip });
          samples.push({ series: `up:${target.id}`, v: result.ok ? 1 : 0 });
          if (result.ms !== null) samples.push({ series: `ms:${target.id}`, v: result.ms });
        }

        // State and samples first, so a crash between here and the alerts can at worst lose an alert, never repeat one.
        for (const [id, state] of states) await abortable(signal, host.store.set(STATE_PREFIX + id, state));
        insertRaw(host.store.db, now.getTime(), samples);

        // Forget targets that are no longer configured.
        const known = new Set(config.targets.map((t) => STATE_PREFIX + t.id));
        if (config.valid) {
          for (const key of await abortable(signal, host.store.keys(STATE_PREFIX))) {
            if (!known.has(key)) await abortable(signal, host.store.delete(key));
          }
        }

        for (const { target, flip } of flips) {
          if (flip === 'down') {
            host.bus.publish('device.offline', { kind: 'ping', id: target.id, name: target.name });
            if (target.alert) {
              host.notify({
                level: 'warn',
                title: `${target.name} is down`,
                titleKey: 'm.pings.notify.down',
                vars: { name: target.name },
                dedupeKey: `pings:${target.id}`,
              });
            }
          } else if (target.alert) {
            host.notify({
              level: 'info',
              title: `${target.name} is back up`,
              titleKey: 'm.pings.notify.up',
              vars: { name: target.name },
              dedupeKey: `pings:${target.id}`,
            });
          }
        }

        await pushAll(host, signal, config, states);
      },

      compact: async ({ host, signal }) => {
        const config = await readConfig(host, signal);
        compact(host.store.db, host.now().getTime());
        if (config.valid) dropSeriesNotIn(host.store.db, config.targets.map((t) => t.id));
      },
    },

    routes(r, host) {
      const signal = new AbortController().signal;
      /** The configured target `id`, if the caller's instance shows it; else 404. */
      const targetOf = async (instance: ModuleInstance | null, id: string): Promise<Target> => {
        if (!instance) throw new DashError('not_found', 'Not found');
        const config = await readConfig(host, signal);
        const target = visibleTargets(config, settingsOf(instance)).find((t) => t.id === id);
        if (!target) throw new DashError('not_found', 'Not found');
        return target;
      };

      r.get('/detail', { level: 'view', instance: 'required' }, async (req): Promise<DetailData> => {
        const target = await targetOf(req.instance, parseQuery(DetailQuery, req.query).id);
        const state = await readState(host, signal, target.id);
        const now = host.now().getTime();
        const db = host.store.db;
        return {
          id: target.id,
          name: target.name,
          kind: target.kind,
          up: state.up,
          ms: state.ms,
          since: state.since,
          uptime: {
            h24: uptime(db, `up:${target.id}`, DAY, now),
            d30: uptime(db, `up:${target.id}`, 30 * DAY, now),
          },
        };
      });

      r.get('/history', { level: 'view', instance: 'required' }, async (req): Promise<HistoryData> => {
        const q = parseQuery(HistoryQuery, req.query);
        await targetOf(req.instance, q.series.slice(q.series.indexOf(':') + 1));
        return { series: q.series, points: history(host.store.db, q.series, q.from, q.to, host.now().getTime()) };
      });
    },
  });
}

export default createServer();
