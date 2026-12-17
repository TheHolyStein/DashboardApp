import { z } from 'zod';
import { DashError, type HostServices, type QueryArgs, type QueryCtx, type QueryResult } from '@dash/contract';
import { createSnapshotPusher, defineServer, type SnapshotPusher } from '@dash/module-kit';
import manifest from '../manifest.js';
import { localMidnightUtc, validDate } from './dates.js';
import { COLORS, DIRS, MAX_WIP } from './model.js';
import { migrations } from './migrations.js';
import * as repo from './repo.js';

const Name = (max: number) => z.string().trim().min(1).max(max);
const Due = z.string().refine(validDate, 'not a date');
const Wip = z.number().int().min(1).max(MAX_WIP);
const Color = z.enum(COLORS);

const BoardBody = z.object({ name: Name(60), columns: z.array(Name(40)).min(1).max(12).optional() });
const BoardPatch = z.object({ name: Name(60) });
const ColumnBody = z.object({ name: Name(40), wip: Wip.nullable().optional() });
const ColumnPatch = z.object({ name: Name(40).optional(), wip: Wip.nullable().optional() });
const ColumnMove = z.object({ dir: z.enum(['left', 'right']) });
const CardBody = z.object({
  title: Name(120),
  notes: z.string().max(2000).optional(),
  assigneeId: z.string().min(1).max(64).nullable().optional(),
  due: Due.nullable().optional(),
  color: Color.nullable().optional(),
});
const CardPatch = CardBody.partial();
const CardMove = z.object({ dir: z.enum(DIRS) });

const DEFAULT_COLUMNS = ['To do', 'Doing', 'Done'];

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  const pushAll = (host: HostServices): KanbanSnapshotResult => {
    const snap = repo.snapshotOf(host.store.db);
    pusherOf().push(null, snap);
    return snap;
  };
  type KanbanSnapshotResult = ReturnType<typeof repo.snapshotOf>;

  /** After every write: tell calendar/briefing the dated cards may have changed, push the household snapshot, answer it. */
  const changed = (host: HostServices): KanbanSnapshotResult => {
    try {
      host.bus.publish('query.changed', { name: 'dated.items', source: 'kanban' });
    } catch (err) {
      host.log.warn('kanban: query.changed failed', { err: String(err) });
    }
    return pushAll(host);
  };

  const checkAssignee = async (host: HostServices, id: string | null | undefined): Promise<void> => {
    if (id === null || id === undefined) return;
    if (!(await host.users()).some((u) => u.id === id)) throw new DashError('invalid', 'unknown user');
  };

  const answerDated = async (
    ctx: QueryCtx,
    args: QueryArgs<'dated.items'>,
    host: HostServices,
  ): Promise<Array<QueryResult<'dated.items'>>> => {
    const from = Date.parse(args.from);
    const to = Date.parse(args.to);
    const users = await host.users();
    const zone = users.find((u) => u.id === ctx.userId)?.timeZone ?? 'UTC';
    const out: Array<QueryResult<'dated.items'>> = [];
    for (const c of repo.datedCards(host.store.db)) {
      const at = localMidnightUtc(c.due, zone);
      if (Number.isNaN(at) || at < from || at >= to) continue;
      out.push({
        id: `card:${c.id}`,
        kind: 'kanban',
        title: c.title,
        start: new Date(at).toISOString(),
        end: null,
        allDay: true,
        icon: 'note',
        color: null,
        done: c.done,
        createdBy: c.assigneeId,
        creatorLabel: users.find((u) => u.id === c.assigneeId)?.name ?? null,
        href: '?p=kanban',
        toggleUrl: null,
      });
    }
    return out.sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  };

  return defineServer({
    manifest,
    migrations,
    setup(host) {
      pusher = createSnapshotPusher(host); // no push here: the stream is not connected during setup
    },
    onInstanceChange: (kind, _instance, host) => {
      if (kind === 'added') pushAll(host);
      return Promise.resolve();
    },
    answer: { 'dated.items': answerDated },
    routes(r, host) {
      const db = host.store.db;

      r.get('/view', { level: 'view' }, () => repo.snapshotOf(db));
      r.get('/archived', { level: 'view' }, () => repo.archivedOf(db));
      r.get('/mine', { level: 'view' }, (req) => repo.mineOf(db, req.user.id));

      r.post('/boards', { level: 'edit', body: BoardBody }, (req) => {
        const id = repo.createBoard(db, host.now(), req.body.name, req.body.columns ?? DEFAULT_COLUMNS);
        return { id, snapshot: changed(host) };
      });
      r.patch('/boards/:id', { level: 'edit', body: BoardPatch }, (req) => {
        repo.renameBoard(db, req.params['id'] ?? '', req.body.name);
        return changed(host);
      });
      r.delete('/boards/:id', { level: 'edit' }, (req) => {
        repo.deleteBoard(db, req.params['id'] ?? '');
        changed(host);
        return undefined;
      });

      r.post('/boards/:id/columns', { level: 'edit', body: ColumnBody }, (req) => {
        const id = repo.addColumn(db, host.now(), req.params['id'] ?? '', req.body.name, req.body.wip ?? null);
        return { id, snapshot: changed(host) };
      });
      r.patch('/columns/:id', { level: 'edit', body: ColumnPatch }, (req) => {
        repo.updateColumn(db, req.params['id'] ?? '', req.body);
        return changed(host);
      });
      r.post('/columns/:id/move', { level: 'edit', body: ColumnMove }, (req) => {
        repo.moveColumn(db, req.params['id'] ?? '', req.body.dir);
        return changed(host);
      });
      r.delete('/columns/:id', { level: 'edit' }, (req) => {
        repo.deleteColumn(db, req.params['id'] ?? '');
        changed(host);
        return undefined;
      });

      r.post('/columns/:id/cards', { level: 'edit', body: CardBody }, async (req) => {
        await checkAssignee(host, req.body.assigneeId);
        const id = repo.createCard(db, host.now(), req.params['id'] ?? '', req.body, req.user.id);
        return { id, snapshot: changed(host) };
      });
      r.patch('/cards/:id', { level: 'edit', body: CardPatch }, async (req) => {
        await checkAssignee(host, req.body.assigneeId);
        repo.updateCard(db, host.now(), req.params['id'] ?? '', req.body);
        return changed(host);
      });
      r.post('/cards/:id/move', { level: 'edit', body: CardMove }, (req) => {
        const moved = repo.moveCard(db, host.now(), req.params['id'] ?? '', req.body.dir);
        return moved ? changed(host) : repo.snapshotOf(db);
      });
      r.post('/cards/:id/archive', { level: 'edit' }, (req) => {
        repo.archiveCard(db, host.now(), req.params['id'] ?? '');
        return changed(host);
      });
      r.post('/cards/:id/restore', { level: 'edit' }, (req) => {
        repo.restoreCard(db, host.now(), req.params['id'] ?? '');
        return changed(host);
      });
      r.delete('/cards/:id', { level: 'edit' }, (req) => {
        if (repo.deleteCard(db, req.params['id'] ?? '')) changed(host);
        return undefined;
      });
    },
  });
}

export default createServer();
