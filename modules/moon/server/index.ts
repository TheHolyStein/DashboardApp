import { z } from 'zod';
import { DashError, type HostServices, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, {
  config as configSchema,
  settings as settingsSchema,
  type Config,
  type DetailData,
  type MoonBase,
  type Settings,
  type Snapshot,
} from '../manifest.js';
import { monthPhases, moonCore, moonInfo, phaseAt } from './moon.js';
import { extremes, fetchTides, nextExtremes, type Series } from './tides.js';

const TIDE_PREFIX = 'tides:';
const tideKey = (instanceId: string): string => `${TIDE_PREFIX}${instanceId}`;
/** What the tides job keeps per instance: the series and the point it was fetched for. */
const storedTides = z.object({ lat: z.number(), lon: z.number(), series: z.array(z.tuple([z.string(), z.number()])) });

interface State {
  pusher: SnapshotPusher;
  /** The phase of the last `moon.updated` this boot; undefined until the first run publishes. */
  lastPhase: number | undefined;
}

const circularDistance = (a: number, b: number): number => {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
};

/** The tide point an instance shows, or null when tides are off or no point is set. */
const tidePointOf = (settings: Settings): Settings['tidePoint'] => (settings.showTides ? settings.tidePoint : null);

/** Moon values for a home location, or phase only (rise and set null) without one. */
const baseOf = (at: Date, home: Config['home']): MoonBase =>
  home ? moonInfo(at, home.lat, home.lon) : { ...moonCore(at), rise: null, set: null };

function createServer() {
  // Created in `setup(host)`, which the loader runs once before any job, route or handler.
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('moon: setup has not run');
    return state;
  };

  const readConfig = async (host: HostServices, signal: AbortSignal): Promise<Config> => {
    const raw = await abortable(signal, host.config<unknown>());
    const parsed = configSchema.safeParse(raw ?? {});
    return parsed.success ? parsed.data : configSchema.parse({});
  };

  const settingsOf = (instance: ModuleInstance<unknown>): Settings => {
    const parsed = settingsSchema.safeParse(instance.settings ?? {});
    return parsed.success ? parsed.data : settingsSchema.parse({});
  };

  /** The stored series of an instance, but only when it was fetched for the tide point the instance has now. */
  const seriesFor = async (
    host: HostServices,
    signal: AbortSignal,
    instance: ModuleInstance<unknown>,
    point: Settings['tidePoint'],
  ): Promise<Series | null> => {
    if (!point) return null;
    const parsed = storedTides.safeParse(await abortable(signal, host.store.get<unknown>(tideKey(instance.id))));
    if (!parsed.success || parsed.data.lat !== point.lat || parsed.data.lon !== point.lon) return null;
    return parsed.data.series;
  };

  const snapshotFor = async (
    host: HostServices,
    signal: AbortSignal,
    home: Config['home'],
    instance: ModuleInstance<unknown>,
  ): Promise<Snapshot> => {
    const at = host.now();
    const point = tidePointOf(settingsOf(instance));
    const series = await seriesFor(host, signal, instance, point);
    const tide = point ? { place: point.name, next: series ? nextExtremes(series, at) : [] } : null;
    return { ...baseOf(at, home), southern: (home?.lat ?? 0) < 0, tide };
  };

  /** Reads the home location and pushes one instance's snapshot. */
  const pushSnapshot = async (
    state: State,
    host: HostServices,
    signal: AbortSignal,
    instance: ModuleInstance<unknown>,
  ): Promise<void> => {
    const { home } = await readConfig(host, signal);
    state.pusher.push(instance.id, await snapshotFor(host, signal, home, instance));
  };

  return defineServer({
    manifest,

    // Nothing is stored in a table; the tide series live in host.store. Created here, never at module scope.
    async setup(host) {
      state = { pusher: createSnapshotPusher(host), lastPhase: undefined };
      // Drop stored tide series of instances removed while this module was not set up.
      const live = new Set((await host.instances<unknown>()).map((i) => i.id));
      for (const key of await host.store.keys(TIDE_PREFIX)) {
        if (!live.has(key.slice(TIDE_PREFIX.length))) await host.store.delete(key);
      }
    },

    async onInstanceChange(kind, instance, host) {
      const s = need();
      if (kind === 'removed') {
        s.pusher.forget(instance.id);
        await host.store.delete(tideKey(instance.id));
        return;
      }
      // Show the new tile at once instead of at the next moon run.
      await pushSnapshot(s, host, new AbortController().signal, instance);
    },

    jobs: {
      // Local arithmetic: no network. Pushes every instance's snapshot. `moon.updated` goes out at the first run and
      // when the phase has moved by at least 0.01 (about seven hours), but only once a home location is set, as the
      // weather module's sun event does: without one the module is not set up.
      moon: async ({ host, signal }) => {
        const s = need();
        const { home } = await readConfig(host, signal);
        const instances = await abortable(signal, host.instances<unknown>());
        for (const instance of instances) {
          s.pusher.push(instance.id, await snapshotFor(host, signal, home, instance));
        }
        if (!home) return;
        const { phase, illumination } = phaseAt(host.now());
        if (s.lastPhase === undefined || circularDistance(phase, s.lastPhase) >= 0.01) {
          host.bus.publish('moon.updated', { phase, illumination });
          s.lastPhase = phase;
        }
      },

      // Only for an instance that shows tides and has a point; otherwise nothing is requested.
      tides: async ({ host, instance, signal }) => {
        if (!instance) return;
        const s = need();
        const point = tidePointOf(settingsOf(instance));
        if (!point) return;
        const series = await fetchTides(host, signal, point.lat, point.lon);
        await abortable(signal, host.store.set(tideKey(instance.id), { lat: point.lat, lon: point.lon, series }));
        await pushSnapshot(s, host, signal, instance);
      },
    },

    routes(r, host) {
      // Instance-scoped: the shell sends `x-dash-instance`; the server answers 404 unless the caller may see that tile's page.
      r.get('/detail', { level: 'view', instance: 'required' }, async (req): Promise<DetailData> => {
        const instance = req.instance;
        if (!instance) throw new DashError('not_found', 'Not found');
        const signal = new AbortController().signal;
        const at = host.now();
        const { home } = await readConfig(host, signal);
        const point = tidePointOf(settingsOf(instance));
        const series = await seriesFor(host, signal, instance, point);
        return {
          moon: baseOf(at, home),
          month: monthPhases(at),
          tide: point && series ? { place: point.name, series, extremes: extremes(series) } : null,
        };
      });
    },
  });
}

export default createServer();
