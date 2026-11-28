import { DashError, type HostServices, type HttpOptions, type HttpResult, type ModuleInstance } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest, { settings as settingsSchema, type HistoryData, type ReadmeData, type Settings, type Snapshot } from '../manifest.js';
import { buildQuery, chooseRepo, parseSearch, readmeToText, SEEN_DAYS, shiftDate } from './search.js';

const API = 'https://api.github.com';
const KEEP_DAYS = 400;
const HISTORY_ROWS = 60;

interface Row {
  shown_on: string;
  full_name: string;
  snapshot: string;
  readme: string;
}

const settingsOf = (instance: ModuleInstance): Settings => {
  const parsed = settingsSchema.safeParse(instance.settings ?? {});
  return parsed.success ? parsed.data : settingsSchema.parse({});
};

/** The instance owner's calendar date (the server runs in UTC). */
async function localDate(host: HostServices, signal: AbortSignal, ownerId: string): Promise<string> {
  const now = host.now();
  const user = (await abortable(signal, host.users())).find((u) => u.id === ownerId);
  try {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: user?.timeZone ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) return parts;
  } catch {
    // unknown zone: fall through to UTC
  }
  return now.toISOString().slice(0, 10);
}

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('github: setup has not run');
    return pusher;
  };

  const headers = async (host: HostServices, signal: AbortSignal, accept: string): Promise<Record<string, string>> => {
    const h: Record<string, string> = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dash-github-module' };
    const token = await abortable(signal, host.secrets.get('token'));
    if (token) h['Authorization'] = `Bearer ${token}`; // only ever sent upstream; never logged or stored
    return h;
  };

  /** host.http throws DashError('upstream'); anything else a transport might throw is normalised the same way. */
  const fetchUp = async <T>(host: HostServices, signal: AbortSignal, url: string, opts: HttpOptions): Promise<HttpResult<T>> => {
    try {
      return await abortable(signal, host.http.fetch<T>(url, opts));
    } catch (err) {
      if (err instanceof DashError) throw err;
      throw new DashError('upstream', 'GitHub request failed');
    }
  };

  const latest = (host: HostServices, instanceId: string): Row | undefined =>
    host.store.db.get<Row>('SELECT shown_on, full_name, snapshot, readme FROM m_github_seen WHERE instance_id = ? ORDER BY shown_on DESC LIMIT 1', [instanceId]);

  const pushRow = (instanceId: string, row: Row): void => {
    pusherOf().push(instanceId, JSON.parse(row.snapshot) as Snapshot);
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_github_seen (
          instance_id TEXT NOT NULL,
          shown_on TEXT NOT NULL,
          full_name TEXT NOT NULL,
          snapshot TEXT NOT NULL,
          readme TEXT NOT NULL,
          PRIMARY KEY (instance_id, shown_on)
        );
        CREATE INDEX m_github_seen_name ON m_github_seen (instance_id, full_name);`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
    },

    onInstanceChange(kind, instance, host) {
      if (kind === 'removed') {
        pusherOf().forget(instance.id);
        host.store.db.run('DELETE FROM m_github_seen WHERE instance_id = ?', [instance.id]);
      }
      return Promise.resolve();
    },

    jobs: {
      pick: async ({ host, instance, signal }) => {
        if (!instance) return;
        const today = await localDate(host, signal, instance.ownerId);
        const current = latest(host, instance.id);
        if (current) pushRow(instance.id, current);
        if (current?.shown_on === today) return; // one repo per local date per instance

        const settings = settingsOf(instance);
        const q = buildQuery(settings, today);
        const url = `${API}/search/repositories?${new URLSearchParams({ q, sort: 'stars', order: 'desc', per_page: '30' }).toString()}`;
        const res = await fetchUp<unknown>(host, signal, url, { headers: await headers(host, signal, 'application/vnd.github+json') });
        if (res.status === 403 || res.status === 429) {
          // Rate limited: keep yesterday's repo (already pushed above); the failed run marks the tile stale.
          host.log.warn('github: rate limited', { status: res.status });
          throw new DashError('upstream', 'GitHub rate limit reached');
        }
        if (res.status !== 200) throw new DashError('upstream', `GitHub answered ${res.status}`);

        const cutoff = shiftDate(today, SEEN_DAYS);
        const seen = new Set(
          host.store.db
            .all<{ full_name: string }>('SELECT full_name FROM m_github_seen WHERE instance_id = ? AND shown_on >= ?', [instance.id, cutoff])
            .map((r) => r.full_name),
        );
        const repo = chooseRepo(parseSearch(res.data, today), seen);
        if (!repo) return; // nothing new matches; keep what is shown

        let readme = '';
        try {
          const r = await fetchUp<string>(host, signal, `${API}/repos/${repo.fullName}/readme`, {
            as: 'text',
            maxBytes: 1_000_000,
            headers: await headers(host, signal, 'application/vnd.github.raw+json'),
          });
          if (r.status === 200 && typeof r.data === 'string') readme = readmeToText(r.data);
        } catch (err) {
          if (signal.aborted) throw err;
          host.log.warn('github: readme unavailable', { err: String(err) });
        }

        const row: Row = { shown_on: today, full_name: repo.fullName, snapshot: JSON.stringify(repo), readme };
        host.store.db.transaction(() => {
          host.store.db.run('INSERT OR REPLACE INTO m_github_seen (instance_id, shown_on, full_name, snapshot, readme) VALUES (?, ?, ?, ?, ?)', [
            instance.id,
            row.shown_on,
            row.full_name,
            row.snapshot,
            row.readme,
          ]);
          host.store.db.run('DELETE FROM m_github_seen WHERE instance_id = ? AND shown_on < ?', [instance.id, shiftDate(today, KEEP_DAYS)]);
        });
        pushRow(instance.id, row);
      },
    },

    routes(r, host) {
      const need = (instance: ModuleInstance | null): ModuleInstance => {
        if (!instance) throw new DashError('not_found', 'Not found');
        return instance;
      };

      r.get('/readme', { level: 'view', instance: 'required' }, (req): ReadmeData => {
        const row = latest(host, need(req.instance).id);
        if (!row) throw new DashError('not_found', 'No repository yet');
        return { fullName: row.full_name, text: row.readme };
      });

      r.get('/history', { level: 'view', instance: 'required' }, (req): HistoryData => {
        const rows = host.store.db.all<Row>(
          'SELECT shown_on, full_name, snapshot, readme FROM m_github_seen WHERE instance_id = ? ORDER BY shown_on DESC LIMIT ?',
          [need(req.instance).id, HISTORY_ROWS],
        );
        return { items: rows.map((x) => ({ date: x.shown_on, fullName: x.full_name, url: (JSON.parse(x.snapshot) as Snapshot).url })) };
      });

      r.post('/later', { level: 'edit', instance: 'required' }, (req) => {
        const row = latest(host, need(req.instance).id);
        if (!row) throw new DashError('not_found', 'No repository yet');
        const snap = JSON.parse(row.snapshot) as Snapshot;
        host.bus.publish('item.readLater', { title: snap.fullName, url: snap.url, source: 'GitHub', userId: req.user.id });
        return { ok: true };
      });
    },
  });
}

export default createServer();
