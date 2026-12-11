import { z } from 'zod';
import { DashError, type EventPayload, type HostServices, type Notification } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { config as configSchema, type Config } from '../manifest.js';
import type { Health, NasAdapter, NasReading, SetupHint, Snapshot } from './adapter.js';
import { createDsmAdapter } from './dsm.js';
import { isBadDisk, type Online, toSnapshot } from './health.js';
import { compact, history, MIGRATION, record } from './samples.js';

const OFFLINE_AFTER = 3;
const DAY_MS = 86_400_000;

// SNMP needs `host.snmp` (see CONTRACT-REQUEST.md). The adapter in snmp.ts is written and tested against the proposal but
// is not wired in: selecting it reports a setup hint instead.

const HistoryQuery = z.object({
  series: z.string().min(1).max(64),
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
});

/** What a change of overall health tells the owner. */
const HEALTH_NOTICE: Record<Health, { level: Notification['level']; title: string }> = {
  ok: { level: 'info', title: 'NAS is healthy again' },
  degraded: { level: 'warn', title: 'NAS is degraded' },
  failed: { level: 'critical', title: 'NAS has failed' },
};

const OFFLINE_DEFAULT: Online = { online: false, status: 'failed', detail: 'NAS unreachable', usedPct: 0, freeBytes: 0, tempC: null, disks: [] };

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let adapter: NasAdapter | undefined;
  let adapterKey = '';
  let failures = 0;
  const need = (): SnapshotPusher => {
    if (!pusher) throw new Error('nas: setup has not run');
    return pusher;
  };

  const readConfig = async (host: HostServices, signal: AbortSignal): Promise<Config> => {
    const parsed = configSchema.safeParse((await abortable(signal, host.config<unknown>())) ?? {});
    return parsed.success ? parsed.data : configSchema.parse({});
  };

  const hintFor = async (host: HostServices, cfg: Config): Promise<SetupHint | null> => {
    if (cfg.adapter === 'snmp') return 'snmpPending';
    if (!cfg.address) return 'host';
    if (cfg.allowSelfSigned) return 'selfSigned';
    if (cfg.account === '') return 'account';
    if (!(await host.secrets.get('password'))) return 'password';
    return null;
  };

  async function clearOffline(host: HostServices, signal: AbortSignal): Promise<void> {
    if (await abortable(signal, host.store.get<boolean>('offline'))) await abortable(signal, host.store.set('offline', false));
  }

  /** Everything that follows a good reading: snapshot, status change events, to-dos for dying disks. */
  async function apply(host: HostServices, signal: AbortSignal, cfg: Config, reading: NasReading, withSamples: boolean): Promise<void> {
    const snap = toSnapshot(reading);
    const { status, detail } = snap;
    await abortable(signal, host.store.set('reading', reading));
    await abortable(signal, host.store.set('snapshot', snap));
    need().push(null, snap);

    const prev = (await abortable(signal, host.store.get<Health>('status'))) ?? 'ok';
    if (prev !== status) {
      const payload: EventPayload<'nas.health.changed'> = { status, detail };
      host.bus.publish('nas.health.changed', payload);
      host.notify({
        ...HEALTH_NOTICE[status],
        body: detail,
        dedupeKey: 'nas-health',
      });
      await abortable(signal, host.store.set('status', status));
    }

    const known = (await abortable(signal, host.store.get<Record<string, string>>('disks'))) ?? {};
    const next: Record<string, string> = {};
    for (const d of reading.disks) {
      next[d.id] = d.status;
      if (cfg.createTodoOnFailure && isBadDisk(d.status) && !isBadDisk(known[d.id] ?? 'normal')) {
        const req: EventPayload<'todo.create.request'> = {
          sourceKey: `nas:disk:${d.id}:replace`,
          list: 'deadline',
          title: `Replace NAS disk ${d.name}`,
          due: null,
          assigneeId: null,
          icon: null,
          url: null,
          ownerId: null,
        };
        host.bus.publish('todo.create.request', req);
      }
    }
    if (JSON.stringify(known) !== JSON.stringify(next)) await abortable(signal, host.store.set('disks', next));

    await clearOffline(host, signal);

    if (withSamples) {
      const rows = [
        ...reading.volumes.map((v) => ({ series: `used:${v.id}`, v: v.usedBytes })),
        ...(reading.tempC === null ? [] : [{ series: 'temp:system', v: reading.tempC }]),
        ...reading.disks.flatMap((d) => (d.tempC === null ? [] : [{ series: `temp:${d.id}`, v: d.tempC }])),
      ];
      record(host.store.db, host.now(), rows);
    }
  }

  async function onUnreachable(host: HostServices, signal: AbortSignal, err: unknown): Promise<never> {
    failures++;
    host.log.warn('nas: read failed', { failures, reason: err instanceof DashError ? err.message : 'unreachable' });
    if (failures >= OFFLINE_AFTER) {
      const last = (await abortable(signal, host.store.get<Online>('snapshot'))) ?? OFFLINE_DEFAULT;
      need().push(null, { ...last, online: false });
      if (!(await abortable(signal, host.store.get<boolean>('offline')))) {
        host.bus.publish('device.offline', { kind: 'nas', id: 'nas', name: 'NAS' });
        await abortable(signal, host.store.set('offline', true));
      }
    }
    throw err instanceof DashError ? err : new DashError('upstream', 'NAS unreachable');
  }

  async function poll(host: HostServices, signal: AbortSignal, withSamples: boolean): Promise<void> {
    const cfg = await readConfig(host, signal);
    const hint = await abortable(signal, hintFor(host, cfg));
    if (hint) {
      failures = 0;
      await clearOffline(host, signal);
      need().push(null, { needsSetup: true, hint } satisfies Snapshot);
      return;
    }
    let reading: NasReading;
    try {
      // The adapter holds a session id and the API map: start over when the device or account changes.
      const key = JSON.stringify([cfg.address, cfg.port, cfg.https, cfg.account]);
      if (!adapter || key !== adapterKey) {
        adapter = createDsmAdapter();
        adapterKey = key;
      }
      reading = await abortable(signal, adapter.read(host, cfg));
    } catch (e) {
      if (signal.aborted) throw e;
      return onUnreachable(host, signal, e);
    }
    failures = 0;
    await apply(host, signal, cfg, reading, withSamples);
  }

  return defineServer({
    manifest,
    migrations: [{ id: 1, up: MIGRATION }],

    setup(host) {
      pusher = createSnapshotPusher(host);
      adapter = undefined;
      adapterKey = '';
      failures = 0;
    },

    jobs: {
      health: ({ host, signal }) => poll(host, signal, false),
      usage: ({ host, signal }) => poll(host, signal, true),
      compact: ({ host }) => {
        compact(host.store.db, host.now());
        return Promise.resolve();
      },
    },

    routes(r, host) {
      // The last reading as stored by a job: no credentials ever enter a reading.
      r.get('/detail', { level: 'view' }, async () => {
        const reading = await host.store.get<NasReading>('reading');
        if (!reading) throw new DashError('not_found', 'No reading yet');
        return reading;
      });
      r.get('/history', { level: 'view', query: HistoryQuery }, (req) => {
        const to = req.query.to ?? host.now().getTime();
        const from = req.query.from ?? to - DAY_MS;
        if (from > to) throw new DashError('invalid', '`from` must not be after `to`');
        return { series: req.query.series, points: history(host.store.db, host.now(), req.query.series, from, to) };
      });
    },
  });
}

export default createServer();
