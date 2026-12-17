import { z } from 'zod';
import { BinaryResponse, DashError, type HostServices, type UserId } from '@dash/contract';
import { abortable, createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { COLORS, type Entry, type Overview, type Project, type Snapshot, type State } from '../manifest.js';
import { csvLine } from './csv.js';
import { dayStart, lastDays, localDay, localToUtc, sinceDay, toLocalInput } from './time.js';
import { aggregate, type TimeRow } from './totals.js';

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const Local = z.string().regex(LOCAL);
const Name = z.string().trim().min(1).max(40);
const Note = z.string().trim().max(120);
const Color = z.enum(COLORS);

const NewProject = z.object({ name: Name, color: Color });
const PatchProject = z.object({ name: Name.optional(), color: Color.optional(), archived: z.boolean().optional() });
const StartBody = z.object({ projectId: z.string().min(1).max(64) });
const NewEntry = z.object({ projectId: z.string().min(1).max(64), start: Local, end: Local, note: Note.default('') });
const PatchEntry = z.object({
  projectId: z.string().min(1).max(64).optional(),
  start: Local.optional(),
  end: Local.optional(),
  note: Note.optional(),
});

const MAX_PROJECTS = 50;
const MAX_ENTRY_MS = 24 * 3_600_000;
const OPEN_END = '9999-12-31T00:00:00.000Z';
const FUTURE_SLACK_MS = 60_000;
const RECENT_ENTRIES = 100;
const EXPORT_LIMIT = 50_000;
const DAYS = 14;

interface ProjectRow {
  id: string;
  name: string;
  color: string;
  archived: number;
}
interface EntryRow {
  id: string;
  project_id: string;
  start_at: string;
  end_at: string | null;
  note: string;
}

const toProject = (r: ProjectRow): Project => ({ id: r.id, name: r.name, color: r.color as Project['color'], archived: r.archived === 1 });
const sum = (m: Map<string, number>): number => [...m.values()].reduce((a, b) => a + b, 0);
const record = (m: Map<string, number>): Record<string, number> => Object.fromEntries(m);

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let epoch = '';
  /** Per-owner revision and the last pushed content (JSON), so a rev rises only when something changed. */
  const revs = new Map<UserId, number>();
  const last = new Map<UserId, string>();
  const need = (): SnapshotPusher => {
    if (!pusher) throw new Error('timetrack: setup has not run');
    return pusher;
  };

  const zoneOf = async (host: HostServices, owner: UserId, signal?: AbortSignal): Promise<string> => {
    const users = await (signal ? abortable(signal, host.users()) : host.users());
    return users.find((u) => u.id === owner)?.timeZone ?? 'UTC';
  };

  const projectsOf = (host: HostServices, owner: UserId): Project[] =>
    host.store.db
      .all<ProjectRow>('SELECT id, name, color, archived FROM m_timetrack_projects WHERE user_id = ? ORDER BY created_at, id', [owner])
      .map(toProject);

  const runningRow = (host: HostServices, owner: UserId): EntryRow | undefined =>
    host.store.db.get<EntryRow>('SELECT id, project_id, start_at, end_at, note FROM m_timetrack_entries WHERE user_id = ? AND end_at IS NULL', [owner]);

  const rowsSince = (host: HostServices, owner: UserId, firstDay: string): TimeRow[] =>
    host.store.db.all<TimeRow>(
      'SELECT project_id, start_at, end_at FROM m_timetrack_entries WHERE user_id = ? AND (end_at IS NULL OR end_at >= ?)',
      [owner, sinceDay(firstDay)],
    );

  /** The owner's snapshot content, without epoch/rev. Synchronous: reads only the database. */
  const content = (host: HostServices, owner: UserId, timeZone: string): Omit<State, 'epoch' | 'rev'> => {
    const nowMs = host.now().getTime();
    const today = localDay(nowMs, timeZone);
    const finished = rowsSince(host, owner, today).filter((r) => r.end_at !== null);
    const running = runningRow(host, owner);
    const projects = projectsOf(host, owner);
    const active = projects.filter((p) => !p.archived);
    const newest = host.store.db.get<{ project_id: string }>(
      'SELECT project_id FROM m_timetrack_entries WHERE user_id = ? ORDER BY start_at DESC LIMIT 1',
      [owner],
    );
    return {
      dayStart: new Date(dayStart(today, timeZone)).toISOString(),
      todayDoneMs: sum(aggregate(finished, nowMs, timeZone, today, 1).today),
      running: running ? { entryId: running.id, projectId: running.project_id, startedAt: running.start_at } : null,
      lastProjectId: newest && active.some((p) => p.id === newest.project_id) ? newest.project_id : null,
      projects: active,
    };
  };

  /**
   * Builds the owner's state (rev rises only on a change) and pushes the public snapshot to the owner's instances.
   * The pushed snapshot has no private data: a shared page delivers it to every viewer.
   */
  const commit = async (host: HostServices, owner: UserId, timeZone: string): Promise<State> => {
    const body = content(host, owner, timeZone);
    const text = JSON.stringify(body);
    if (last.get(owner) !== text) {
      last.set(owner, text);
      revs.set(owner, (revs.get(owner) ?? 0) + 1);
    }
    const state: State = { epoch, rev: revs.get(owner) ?? 0, ...body };
    const snapshot: Snapshot = { epoch, rev: state.rev, running: state.running !== null };
    for (const instance of await host.instances()) if (instance.ownerId === owner) need().push(instance.id, snapshot);
    return state;
  };

  /** Ends the owner's running entry at now, but at most 24 h after its start (a forgotten timer). True when cut. */
  const stopRunning = (host: HostServices, owner: UserId): boolean => {
    const running = runningRow(host, owner);
    if (!running) return false;
    const nowMs = host.now().getTime();
    const startMs = Date.parse(running.start_at);
    const capped = nowMs - startMs > MAX_ENTRY_MS;
    host.store.db.run('UPDATE m_timetrack_entries SET end_at = ? WHERE id = ?', [new Date(capped ? startMs + MAX_ENTRY_MS : nowMs).toISOString(), running.id]);
    return capped;
  };

  /** Throws when [startMs, endMs) overlaps another entry of the owner (a running one is open-ended). */
  const checkOverlap = (host: HostServices, owner: UserId, startMs: number, endMs: number | null, exceptId: string): void => {
    const hit = host.store.db.get<{ id: string }>(
      'SELECT id FROM m_timetrack_entries WHERE user_id = ? AND id <> ? AND start_at < ? AND (end_at IS NULL OR end_at > ?) LIMIT 1',
      [owner, exceptId, endMs === null ? OPEN_END : new Date(endMs).toISOString(), new Date(startMs).toISOString()],
    );
    if (hit) throw new DashError('conflict', 'This overlaps another entry');
  };

  const ownProject = (host: HostServices, owner: UserId, id: string): ProjectRow => {
    const row = host.store.db.get<ProjectRow>('SELECT id, name, color, archived FROM m_timetrack_projects WHERE id = ? AND user_id = ?', [id, owner]);
    if (!row) throw new DashError('not_found', 'Project not found');
    return row;
  };
  const ownEntry = (host: HostServices, owner: UserId, id: string): EntryRow => {
    const row = host.store.db.get<EntryRow>('SELECT id, project_id, start_at, end_at, note FROM m_timetrack_entries WHERE id = ? AND user_id = ?', [id, owner]);
    if (!row) throw new DashError('not_found', 'Entry not found');
    return row;
  };

  const checkSpan = (startMs: number, endMs: number | null, nowMs: number): void => {
    if (!Number.isFinite(startMs) || (endMs !== null && !Number.isFinite(endMs))) throw new DashError('invalid', 'Invalid time');
    if (startMs > nowMs + FUTURE_SLACK_MS) throw new DashError('invalid', 'The start is in the future');
    if (endMs === null) return;
    if (endMs <= startMs) throw new DashError('invalid', 'The end must be after the start');
    if (endMs > nowMs + FUTURE_SLACK_MS) throw new DashError('invalid', 'The end is in the future');
    if (endMs - startMs > MAX_ENTRY_MS) throw new DashError('invalid', 'An entry can be at most 24 hours');
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_timetrack_projects (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          name TEXT NOT NULL,
          color TEXT NOT NULL,
          archived INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );
        CREATE INDEX m_timetrack_projects_user ON m_timetrack_projects (user_id, created_at);
        CREATE TABLE m_timetrack_entries (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          project_id TEXT NOT NULL,
          start_at TEXT NOT NULL,
          end_at TEXT,
          note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL
        );
        CREATE INDEX m_timetrack_entries_user ON m_timetrack_entries (user_id, start_at);
        CREATE UNIQUE INDEX m_timetrack_entries_running ON m_timetrack_entries (user_id) WHERE end_at IS NULL;`,
      },
    ],

    setup(host) {
      pusher = createSnapshotPusher(host);
      epoch = newId(host.now());
    },

    jobs: {
      // Every minute: re-push each owner's snapshot (the local day may have rolled over). Unchanged ones are not sent.
      rollover: async ({ host, signal }) => {
        const instances = await abortable(signal, host.instances());
        const done = new Set<UserId>();
        for (const instance of instances) {
          if (done.has(instance.ownerId)) continue;
          done.add(instance.ownerId);
          await commit(host, instance.ownerId, await zoneOf(host, instance.ownerId, signal));
        }
      },
    },

    onInstanceChange: async (kind, instance, host) => {
      if (kind === 'removed') {
        need().forget(instance.id);
        return;
      }
      if (kind === 'added') await commit(host, instance.ownerId, await zoneOf(host, instance.ownerId));
    },

    routes(r, host) {
      // The owner's private state (the pushed snapshot has none): the caller's own data only.
      r.get('/state', { level: 'view' }, async (req) => commit(host, req.user.id, await zoneOf(host, req.user.id)));

      r.get('/overview', { level: 'view' }, async (req): Promise<Overview> => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const nowMs = host.now().getTime();
        const today = localDay(nowMs, tz);
        const days = lastDays(today, DAYS);
        const totals = aggregate(rowsSince(host, owner, days[0] ?? today), nowMs, tz, today, DAYS);
        const entries = host.store.db
          .all<EntryRow>(
            'SELECT id, project_id, start_at, end_at, note FROM m_timetrack_entries WHERE user_id = ? ORDER BY start_at DESC, id DESC LIMIT ?',
            [owner, RECENT_ENTRIES],
          )
          .map((e): Entry => ({
            id: e.id,
            projectId: e.project_id,
            start: e.start_at,
            end: e.end_at,
            startLocal: toLocalInput(Date.parse(e.start_at), tz),
            endLocal: e.end_at === null ? null : toLocalInput(Date.parse(e.end_at), tz),
            note: e.note,
          }));
        return {
          asOf: new Date(nowMs).toISOString(),
          projects: projectsOf(host, owner),
          entries,
          today: record(totals.today),
          week: record(totals.week),
          days: days.map((date) => ({ date, ms: record(totals.byDay.get(date) ?? new Map<string, number>()) })),
          todayTotal: sum(totals.today),
          weekTotal: sum(totals.week),
        };
      });

      // ---- projects
      r.post('/projects', { level: 'edit', body: NewProject }, async (req) => {
        const owner = req.user.id;
        const count = host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_timetrack_projects WHERE user_id = ?', [owner]);
        if ((count?.n ?? 0) >= MAX_PROJECTS) throw new DashError('invalid', 'Too many projects');
        const id = newId(host.now());
        host.store.db.run('INSERT INTO m_timetrack_projects (id, user_id, name, color, archived, created_at) VALUES (?, ?, ?, ?, 0, ?)', [
          id,
          owner,
          req.body.name,
          req.body.color,
          host.now().toISOString(),
        ]);
        await commit(host, owner, await zoneOf(host, owner));
        return { id };
      });

      r.patch('/projects/:id', { level: 'edit', body: PatchProject }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const row = ownProject(host, owner, req.params['id'] ?? '');
        const b = req.body;
        host.store.db.transaction(() => {
          host.store.db.run('UPDATE m_timetrack_projects SET name = ?, color = ?, archived = ? WHERE id = ? AND user_id = ?', [
            b.name ?? row.name,
            b.color ?? row.color,
            b.archived === undefined ? row.archived : b.archived ? 1 : 0,
            row.id,
            owner,
          ]);
          // An archived project cannot keep a timer running.
          if (b.archived === true && runningRow(host, owner)?.project_id === row.id) stopRunning(host, owner);
        });
        await commit(host, owner, tz);
        return undefined;
      });

      r.delete('/projects/:id', { level: 'edit' }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const row = ownProject(host, owner, req.params['id'] ?? '');
        host.store.db.transaction(() => {
          host.store.db.run('DELETE FROM m_timetrack_entries WHERE user_id = ? AND project_id = ?', [owner, row.id]);
          host.store.db.run('DELETE FROM m_timetrack_projects WHERE id = ? AND user_id = ?', [row.id, owner]);
        });
        await commit(host, owner, tz);
        return undefined;
      });

      // ---- timer: starting stops the running one (one transaction), so there is never more than one
      r.post('/timer/start', { level: 'edit', body: StartBody }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const project = ownProject(host, owner, req.body.projectId);
        if (project.archived === 1) throw new DashError('invalid', 'The project is archived');
        const nowIso = host.now().toISOString();
        let capped = false;
        host.store.db.transaction(() => {
          const running = runningRow(host, owner);
          if (running?.project_id === project.id) return; // already running on this project
          capped = stopRunning(host, owner);
          host.store.db.run('INSERT INTO m_timetrack_entries (id, user_id, project_id, start_at, end_at, note, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)', [
            newId(host.now()),
            owner,
            project.id,
            nowIso,
            '',
            nowIso,
          ]);
        });
        return { ...(await commit(host, owner, tz)), ...(capped ? { capped } : {}) };
      });

      r.post('/timer/stop', { level: 'edit' }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const capped = stopRunning(host, owner);
        return { ...(await commit(host, owner, tz)), ...(capped ? { capped } : {}) };
      });

      // ---- entries (manual times are wall times in the owner's zone)
      r.post('/entries', { level: 'edit', body: NewEntry }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        ownProject(host, owner, req.body.projectId);
        const startMs = localToUtc(req.body.start, tz);
        const endMs = localToUtc(req.body.end, tz);
        checkSpan(startMs, endMs, host.now().getTime());
        checkOverlap(host, owner, startMs, endMs, '');
        const id = newId(host.now());
        host.store.db.run('INSERT INTO m_timetrack_entries (id, user_id, project_id, start_at, end_at, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
          id,
          owner,
          req.body.projectId,
          new Date(startMs).toISOString(),
          new Date(endMs).toISOString(),
          req.body.note,
          host.now().toISOString(),
        ]);
        await commit(host, owner, tz);
        return { id };
      });

      r.patch('/entries/:id', { level: 'edit', body: PatchEntry }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const row = ownEntry(host, owner, req.params['id'] ?? '');
        const b = req.body;
        if (b.projectId !== undefined) ownProject(host, owner, b.projectId);
        if (row.end_at === null && b.end !== undefined) throw new DashError('invalid', 'A running entry has no end yet');
        const startMs = b.start === undefined ? Date.parse(row.start_at) : localToUtc(b.start, tz);
        const endMs = row.end_at === null ? null : b.end === undefined ? Date.parse(row.end_at) : localToUtc(b.end, tz);
        checkSpan(startMs, endMs, host.now().getTime());
        checkOverlap(host, owner, startMs, endMs, row.id);
        host.store.db.run('UPDATE m_timetrack_entries SET project_id = ?, start_at = ?, end_at = ?, note = ? WHERE id = ? AND user_id = ?', [
          b.projectId ?? row.project_id,
          new Date(startMs).toISOString(),
          endMs === null ? null : new Date(endMs).toISOString(),
          b.note ?? row.note,
          row.id,
          owner,
        ]);
        await commit(host, owner, tz);
        return undefined;
      });

      r.delete('/entries/:id', { level: 'edit' }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const row = ownEntry(host, owner, req.params['id'] ?? '');
        host.store.db.run('DELETE FROM m_timetrack_entries WHERE id = ? AND user_id = ?', [row.id, owner]);
        await commit(host, owner, tz);
        return undefined;
      });

      // ---- CSV export of the caller's own entries
      r.get('/export', { level: 'view' }, async (req) => {
        const owner = req.user.id;
        const tz = await zoneOf(host, owner);
        const nowMs = host.now().getTime();
        const names = new Map(projectsOf(host, owner).map((p) => [p.id, p.name]));
        const rows = host.store.db.all<EntryRow>(
          'SELECT id, project_id, start_at, end_at, note FROM m_timetrack_entries WHERE user_id = ? ORDER BY start_at, id LIMIT ?',
          [owner, EXPORT_LIMIT],
        );
        const lines = [csvLine(['Project', 'Date', 'Start (UTC)', 'End (UTC)', 'Minutes', 'Note'])];
        for (const e of rows) {
          const start = Date.parse(e.start_at);
          const end = e.end_at === null ? nowMs : Date.parse(e.end_at);
          lines.push(
            csvLine([names.get(e.project_id) ?? '', localDay(start, tz), e.start_at, e.end_at ?? '', Math.round(Math.max(0, end - start) / 60_000), e.note]),
          );
        }
        return new BinaryResponse(new TextEncoder().encode('﻿' + lines.join('\r\n') + '\r\n'), 'text/csv; charset=utf-8', 'private, no-store');
      });
    },
  });
}

export default createServer();
