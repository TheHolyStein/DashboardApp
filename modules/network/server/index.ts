import { z } from 'zod';
import { DashError, type HostServices, type ModuleDb } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { isPrivateIPv4, SERIES, type Config, type DevicesResponse, type HistoryResponse, type Outage, type Snapshot } from '../manifest.js';
import { readConfig } from './config.js';
import { applyScan, countPresent, listDevices, MIGRATION_DEVICES, nameDevice, pruneDevices, unnameDevice } from './devices.js';
import { normalizeMac } from './oui.js';
import { step, type ConnState, type Tracker } from './connectivity.js';
import { allowedTargets, parseDefaultRoute, probeAll, readCounters, throughput, type CounterReading } from './probe.js';
import { compact, history, insertSamples, MIGRATION_SAMPLES, type Sample } from './samples.js';
import { runSpeedtest } from './speedtest.js';
import { realSys, type Sys } from './sys.js';

const HistoryQuery = z.object({
  series: z.enum(SERIES),
  from: z.coerce.number().int().min(0),
  to: z.coerce.number().int().min(0),
});

const NameBody = z.object({ name: z.string().trim().min(1).max(60), icon: z.string().trim().max(40).default('') });

const SPARK_MS = 30 * 60_000;
const SPARK_POINTS = 60;
const SPEEDTEST_COOLDOWN_MS = 30_000;
const CONN_KEY = 'conn';

interface Last {
  latencyMs: number | null;
  lossPct: number;
  down: number | null;
  up: number | null;
}

interface State {
  pusher: SnapshotPusher;
  conn: ConnState;
  tracker: Tracker;
  counters: CounterReading | undefined;
  last: Last;
  /** undefined until the first scan; false when the helper did not answer. */
  helperAvailable: boolean | undefined;
  speedtestRunning: boolean;
  lastManualSpeedtest: number;
}

/** Opens an outage when the connection went offline, closes the open one when it came back. */
function recordFlip(db: ModuleDb, conn: ConnState): void {
  if (conn.online) {
    db.run('UPDATE m_network_outages SET "end" = ? WHERE "end" IS NULL', [conn.since]);
  } else {
    db.run('INSERT INTO m_network_outages (start, "end") VALUES (?, NULL)', [conn.since]);
  }
}

export function createServer(sys: Sys = realSys) {
  let state: State | undefined;
  const need = (): State => {
    if (!state) throw new Error('network: setup has not run');
    return state;
  };

  const buildSnapshot = (host: HostServices, config: Config): Snapshot => {
    const s = need();
    const nowMs = host.now().getTime();
    return {
      online: s.conn.online,
      since: s.conn.since,
      latencyMs: s.last.latencyMs,
      lossPct: s.last.lossPct,
      down: s.last.down,
      up: s.last.up,
      spark: history(host.store.db, 'latency', nowMs - SPARK_MS, nowMs, SPARK_POINTS),
      devices: countPresent(host.store.db, config, nowMs),
    };
  };

  const pushSnapshot = (host: HostServices, config: Config): void => {
    need().pusher.push(null, buildSnapshot(host, config));
  };

  /** Routes have no job signal; their config read is never aborted. */
  const routeConfig = (host: HostServices): Promise<Config> => readConfig(host, new AbortController().signal);

  const startSpeedtest = async (host: HostServices, signal: AbortSignal, config: Config): Promise<number> => {
    const s = need();
    s.speedtestRunning = true;
    try {
      const mbit = await runSpeedtest(host, signal, config.speedtest.maxMb);
      insertSamples(host.store.db, [{ series: 'speed_down', t: host.now().getTime(), v: mbit }]);
      return mbit;
    } finally {
      s.speedtestRunning = false;
    }
  };

  return defineServer({
    manifest,
    migrations: [
      { id: 1, up: MIGRATION_SAMPLES },
      { id: 2, up: MIGRATION_DEVICES },
    ],

    async setup(host) {
      const nowIso = host.now().toISOString();
      const stored = await host.store.get<ConnState>(CONN_KEY);
      const conn: ConnState =
        stored && typeof stored.online === 'boolean' && typeof stored.since === 'string' ? stored : { online: true, since: nowIso };
      state = {
        pusher: createSnapshotPusher(host),
        conn,
        tracker: { history: [], streakStart: nowIso },
        counters: undefined,
        last: { latencyMs: null, lossPct: 0, down: null, up: null },
        helperAvailable: undefined,
        speedtestRunning: false,
        lastManualSpeedtest: 0,
      };
    },

    jobs: {
      probe: async ({ host, signal }) => {
        const s = need();
        const config = await readConfig(host, signal);
        const nowMs = host.now().getTime();
        const samples: Sample[] = [];

        const cycle = await abortable(signal, probeAll(host, allowedTargets(config.probeTargets)));
        samples.push({ series: 'loss', t: nowMs, v: cycle.lossPct });
        if (cycle.latencyMs !== null) samples.push({ series: 'latency', t: nowMs, v: cycle.latencyMs });

        // Local reads only: DNS, the gateway and the interface counters.
        const dnsStarted = host.now().getTime();
        const dnsOk = await abortable(signal, sys.resolve(config.dnsName).then(() => true, () => false));
        if (dnsOk) samples.push({ series: 'dns', t: nowMs, v: Math.max(0, host.now().getTime() - dnsStarted) });

        const route = parseDefaultRoute((await abortable(signal, sys.readText('/proc/net/route'))) ?? '');
        const gateway = config.gateway || route?.gateway;
        // Raw TCP goes to a private IPv4 only; anything else is skipped and the gateway stays unknown (no sample).
        if (gateway && isPrivateIPv4(gateway)) {
          const up = await abortable(signal, sys.tcpReach(gateway, [80, 443, 53], 1500));
          samples.push({ series: 'gateway', t: nowMs, v: up ? 1 : 0 });
        }

        let down: number | null = null;
        let up: number | null = null;
        if (route) {
          const reading = await abortable(signal, readCounters(sys, route.iface, nowMs));
          if (reading) {
            const rates = s.counters ? throughput(s.counters, reading) : null;
            s.counters = reading;
            if (rates) {
              down = rates.down;
              up = rates.up;
              samples.push({ series: 'rx', t: nowMs, v: down }, { series: 'tx', t: nowMs, v: up });
            }
          }
        }

        const nowIso = host.now().toISOString();
        const result = step(s.conn, s.tracker, cycle.ok, nowIso);
        s.tracker = result.tracker;
        host.store.db.transaction(() => {
          insertSamples(host.store.db, samples);
          if (result.flipped) recordFlip(host.store.db, result.state);
        });
        s.conn = result.state;
        s.last = { latencyMs: cycle.latencyMs, lossPct: cycle.lossPct, down, up };
        if (result.flipped) {
          await abortable(signal, host.store.set(CONN_KEY, s.conn));
          host.bus.publish('net.connectivity.changed', { online: s.conn.online, since: s.conn.since });
        }
        pushSnapshot(host, config);
      },

      devices: async ({ host, signal }) => {
        const s = need();
        const config = await readConfig(host, signal);
        const scan = await abortable(signal, sys.netscan.arp());
        s.helperAvailable = scan !== null;
        if (scan) await abortable(signal, applyScan(host, config, scan));
        pushSnapshot(host, config);
      },

      speedtest: async ({ host, signal }) => {
        const s = need();
        const config = await readConfig(host, signal);
        if (!config.speedtest.enabled || s.speedtestRunning) return;
        await startSpeedtest(host, signal, config);
      },

      compact: ({ host, signal }) => {
        if (signal.aborted) return Promise.reject(new DashError('upstream', 'aborted'));
        compact(host.store.db, host.now().getTime());
        pruneDevices(host.store.db, host.now().getTime());
        return Promise.resolve();
      },
    },

    routes(r, host) {
      r.get('/history', { level: 'view', query: HistoryQuery }, (req): HistoryResponse => {
        const { series, from, to } = req.query;
        return { series, from, to, points: history(host.store.db, series, from, to) };
      });

      r.get('/outages', { level: 'view' }, (): Outage[] =>
        host.store.db.all<Outage>('SELECT start, "end" AS "end" FROM m_network_outages ORDER BY id DESC LIMIT 100'),
      );

      r.get('/devices', { level: 'view' }, async (): Promise<DevicesResponse> => {
        const config = await routeConfig(host);
        return { available: need().helperAvailable !== false, devices: listDevices(host.store.db, config) };
      });

      r.put('/devices/:mac', { level: 'edit', body: NameBody }, async (req) => {
        const mac = normalizeMac(req.params['mac'] ?? '');
        if (!mac || !nameDevice(host.store.db, mac, req.body.name, req.body.icon)) throw new DashError('not_found', 'Unknown device');
        pushSnapshot(host, await routeConfig(host));
        return { mac, name: req.body.name, icon: req.body.icon };
      });

      r.delete('/devices/:mac', { level: 'edit' }, async (req) => {
        const mac = normalizeMac(req.params['mac'] ?? '');
        if (!mac) throw new DashError('not_found', 'Unknown device');
        unnameDevice(host.store.db, mac);
        pushSnapshot(host, await routeConfig(host));
        return undefined;
      });

      r.post('/speedtest', { level: 'edit' }, async () => {
        const s = need();
        const nowMs = host.now().getTime();
        const config = await routeConfig(host);
        if (!config.speedtest.enabled) throw new DashError('conflict', 'Speed tests are disabled');
        if (s.speedtestRunning) throw new DashError('conflict', 'A speed test is already running');
        if (nowMs - s.lastManualSpeedtest < SPEEDTEST_COOLDOWN_MS) throw new DashError('rate_limited', 'Wait a moment before running it again');
        s.lastManualSpeedtest = nowMs;
        const mbit = await startSpeedtest(host, new AbortController().signal, config);
        return { down: mbit, at: host.now().toISOString() };
      });
    },
  });
}

export default createServer(realSys);
