import { z } from 'zod';
import { DashError } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest from '../manifest.js';
import { durationSec, moveBy, progress, snapshotItems } from './logic.js';
import { HISTORY_LIMIT, MAX_RUNS, MAX_TEMPLATES, type HistoryDto, type RunDto, type RunItem, type Snapshot, type TemplateDto, type TemplateItem } from './types.js';

const ItemIn = z.object({
  id: z.string().min(1).max(64).optional(),
  label: z.string().trim().min(1).max(120),
  section: z.boolean().default(false),
});
const TemplateBody = z.object({
  name: z.string().trim().min(1).max(80),
  icon: z.string().trim().min(1).max(32).nullable().default(null),
  items: z.array(ItemIn).max(200).default([]),
});
const MoveBody = z.object({ dir: z.enum(['up', 'down']) });
const TickBody = z.object({ itemId: z.string().min(1).max(64), done: z.boolean() });

interface TemplateRow {
  id: string;
  name: string;
  icon: string | null;
  position: number;
  items: string;
}
interface RunRow {
  id: string;
  template_id: string | null;
  name: string;
  started_at: string;
  started_by: string;
  items: string;
  finished_at: string | null;
}

const parseItems = <T>(text: string): T[] => JSON.parse(text) as T[];

function createServer() {
  let pusher: SnapshotPusher | undefined;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_checklists_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT,
        position INTEGER NOT NULL,
        items TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE m_checklists_runs (
        id TEXT PRIMARY KEY,
        template_id TEXT,
        name TEXT NOT NULL,
        started_at TEXT NOT NULL,
        started_by TEXT NOT NULL,
        items TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX m_checklists_runs_finished ON m_checklists_runs (finished_at);`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
    },
    routes(r, host) {
      const nameOf = async (userId: string, fallback: string): Promise<string> => (await host.users()).find((u) => u.id === userId)?.name ?? fallback;

      const snapshot = (): Snapshot => {
        const templates: TemplateDto[] = host.store.db
          .all<TemplateRow>('SELECT id, name, icon, position, items FROM m_checklists_templates ORDER BY position, id')
          .map((t) => ({ id: t.id, name: t.name, icon: t.icon, items: parseItems<TemplateItem>(t.items) }));
        const runRows = host.store.db.all<RunRow>(
          'SELECT id, template_id, name, started_at, started_by, items, finished_at FROM m_checklists_runs ORDER BY started_at, id',
        );
        const runs: RunDto[] = [];
        const history: HistoryDto[] = [];
        for (const row of runRows) {
          const items = parseItems<RunItem>(row.items);
          if (row.finished_at === null) {
            runs.push({ id: row.id, templateId: row.template_id, name: row.name, startedAt: row.started_at, startedBy: row.started_by, items });
          } else {
            const p = progress(items);
            history.push({
              id: row.id,
              name: row.name,
              startedAt: row.started_at,
              finishedAt: row.finished_at,
              durationSec: durationSec(row.started_at, row.finished_at),
              done: p.done,
              total: p.total,
            });
          }
        }
        history.sort((a, b) => (a.finishedAt < b.finishedAt ? 1 : a.finishedAt > b.finishedAt ? -1 : 0));
        return { templates, runs, history: history.slice(0, HISTORY_LIMIT) };
      };
      const publish = (): Snapshot => {
        const s = snapshot();
        pusherOf().push(null, s);
        return s;
      };
      const withIds = (items: z.infer<typeof ItemIn>[]): TemplateItem[] =>
        items.map((i) => ({ id: i.id ?? newId(host.now()), label: i.label, section: i.section }));
      const templateRow = (id: string | undefined): TemplateRow => {
        const row = host.store.db.get<TemplateRow>('SELECT id, name, icon, position, items FROM m_checklists_templates WHERE id = ?', [id]);
        if (!row) throw new DashError('not_found', 'Template not found');
        return row;
      };
      const activeRun = (id: string | undefined): RunRow => {
        const row = host.store.db.get<RunRow>(
          'SELECT id, template_id, name, started_at, started_by, items, finished_at FROM m_checklists_runs WHERE id = ? AND finished_at IS NULL',
          [id],
        );
        if (!row) throw new DashError('not_found', 'Run not found');
        return row;
      };

      r.get('/state', { level: 'view' }, () => snapshot());

      r.post('/templates', { level: 'edit', body: TemplateBody }, (req) => {
        if ((host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_checklists_templates')?.n ?? 0) >= MAX_TEMPLATES)
          throw new DashError('invalid', `At most ${MAX_TEMPLATES} templates are allowed`);
        const id = newId(host.now());
        host.store.db.run(
          `INSERT INTO m_checklists_templates (id, name, icon, position, items, created_at)
           VALUES (?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM m_checklists_templates), ?, ?)`,
          [id, req.body.name, req.body.icon, JSON.stringify(withIds(req.body.items)), host.now().toISOString()],
        );
        return publish();
      });
      r.put('/templates/:id', { level: 'edit', body: TemplateBody }, (req) => {
        const row = templateRow(req.params['id']);
        host.store.db.run('UPDATE m_checklists_templates SET name = ?, icon = ?, items = ? WHERE id = ?', [
          req.body.name,
          req.body.icon,
          JSON.stringify(withIds(req.body.items)),
          row.id,
        ]);
        return publish();
      });
      r.delete('/templates/:id', { level: 'edit' }, (req) => {
        host.store.db.run('DELETE FROM m_checklists_templates WHERE id = ?', [req.params['id']]);
        publish();
        return undefined;
      });
      r.post('/templates/:id/move', { level: 'edit', body: MoveBody }, (req) => {
        const row = templateRow(req.params['id']);
        host.store.db.transaction(() => {
          const rows = host.store.db.all<{ id: string }>('SELECT id FROM m_checklists_templates ORDER BY position, id');
          const ids = moveBy(
            rows.map((x) => x.id),
            rows.findIndex((x) => x.id === row.id),
            req.body.dir,
          );
          ids.forEach((id, i) => host.store.db.run('UPDATE m_checklists_templates SET position = ? WHERE id = ?', [i + 1, id]));
        });
        return publish();
      });

      r.post('/templates/:id/start', { level: 'edit' }, async (req) => {
        const starter = await nameOf(req.user.id, req.user.name); // await first, then read and write synchronously
        const row = templateRow(req.params['id']);
        if ((host.store.db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_checklists_runs WHERE finished_at IS NULL')?.n ?? 0) >= MAX_RUNS)
          throw new DashError('invalid', `At most ${MAX_RUNS} checklists can run at once`);
        const items = snapshotItems(parseItems<TemplateItem>(row.items));
        const id = newId(host.now());
        host.store.db.run(
          'INSERT INTO m_checklists_runs (id, template_id, name, started_at, started_by, items, finished_at) VALUES (?, ?, ?, ?, ?, ?, NULL)',
          [id, row.id, row.name, host.now().toISOString(), starter, JSON.stringify(items)],
        );
        return publish();
      });
      r.post('/runs/:id/tick', { level: 'edit', body: TickBody }, async (req) => {
        const who = await nameOf(req.user.id, req.user.name); // await first, then read-modify-write without yielding
        const row = activeRun(req.params['id']);
        const items = parseItems<RunItem>(row.items);
        const item = items.find((i) => i.id === req.body.itemId && !i.section);
        if (!item) throw new DashError('not_found', 'Item not found');
        if (req.body.done) {
          if (!item.doneAt) {
            item.doneAt = host.now().toISOString();
            item.doneBy = who;
          }
        } else {
          item.doneAt = null;
          item.doneBy = null;
        }
        host.store.db.run('UPDATE m_checklists_runs SET items = ? WHERE id = ?', [JSON.stringify(items), row.id]);
        return publish();
      });
      r.post('/runs/:id/reset', { level: 'edit' }, (req) => {
        const row = activeRun(req.params['id']);
        const items = parseItems<RunItem>(row.items).map((i) => ({ ...i, doneBy: null, doneAt: null }));
        host.store.db.run('UPDATE m_checklists_runs SET items = ? WHERE id = ?', [JSON.stringify(items), row.id]);
        return publish();
      });
      r.post('/runs/:id/finish', { level: 'edit' }, (req) => {
        const row = activeRun(req.params['id']);
        host.store.db.transaction(() => {
          host.store.db.run('UPDATE m_checklists_runs SET finished_at = ? WHERE id = ?', [host.now().toISOString(), row.id]);
          host.store.db.run(
            `DELETE FROM m_checklists_runs WHERE finished_at IS NOT NULL AND id NOT IN (
               SELECT id FROM m_checklists_runs WHERE finished_at IS NOT NULL ORDER BY finished_at DESC, id DESC LIMIT ?)`,
            [HISTORY_LIMIT],
          );
        });
        return publish();
      });
      // Abandon: the run is dropped without a history entry.
      r.delete('/runs/:id', { level: 'edit' }, (req) => {
        host.store.db.run('DELETE FROM m_checklists_runs WHERE id = ? AND finished_at IS NULL', [req.params['id']]);
        publish();
        return undefined;
      });
    },
  });
}

export default createServer();
