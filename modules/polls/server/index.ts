import { z } from 'zod';
import { DashError } from '@dash/contract';
import { createSnapshotPusher, defineServer, newId, type SnapshotPusher } from '@dash/module-kit';
import manifest, { MAX_OPEN_POLLS, MAX_OPTIONS, MIN_OPTIONS, type PollList } from '../manifest.js';
import { countOpen, findPoll, isOpenAt, listFor, minePerPoll, optionIdsOf, snapshotOf, type PollRow } from './polls.js';

const Label = z.string().trim().min(1).max(80);
const NewPoll = z.object({
  question: z.string().trim().min(1).max(200),
  options: z.array(Label).min(MIN_OPTIONS).max(MAX_OPTIONS),
  multiple: z.boolean().default(false),
  anonymous: z.boolean().default(false),
  allowAdd: z.boolean().default(false),
  /** Minutes from now until the poll closes by itself; absent or null = stays open until closed by hand. */
  closesInMin: z.number().int().min(1).max(60 * 24 * 365).nullable().optional(),
});
const VoteBody = z.object({ optionIds: z.array(z.string().min(1).max(64)).max(MAX_OPTIONS) });
const OptionBody = z.object({ label: Label });

const lower = (s: string): string => s.trim().toLocaleLowerCase('en');

function createServer() {
  let pusher: SnapshotPusher | undefined;
  let rev = 0;
  let started = false;
  const pusherOf = (): SnapshotPusher => {
    if (!pusher) throw new Error('setup has not run');
    return pusher;
  };

  return defineServer({
    manifest,
    migrations: [
      {
        id: 1,
        up: `CREATE TABLE m_polls_polls (
          id TEXT PRIMARY KEY,
          question TEXT NOT NULL,
          multiple INTEGER NOT NULL DEFAULT 0,
          anonymous INTEGER NOT NULL DEFAULT 0,
          allow_add INTEGER NOT NULL DEFAULT 0,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          closes_at TEXT,
          closed_at TEXT
        );
        CREATE INDEX m_polls_polls_state ON m_polls_polls (closed_at, created_at);
        CREATE TABLE m_polls_options (
          id TEXT PRIMARY KEY,
          poll_id TEXT NOT NULL,
          label TEXT NOT NULL,
          position INTEGER NOT NULL
        );
        CREATE INDEX m_polls_options_poll ON m_polls_options (poll_id, position);
        CREATE TABLE m_polls_votes (
          poll_id TEXT NOT NULL,
          option_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          voted_at TEXT NOT NULL,
          PRIMARY KEY (option_id, user_id)
        );
        CREATE INDEX m_polls_votes_poll_user ON m_polls_votes (poll_id, user_id);`,
      },
    ],
    setup(host) {
      pusher = createSnapshotPusher(host);
      rev = host.now().getTime(); // monotonic across restarts: clients reload when it differs
      // No push here: the snapshot stream is not connected until every module's setup has finished.
    },
    onInstanceChange: (kind, _instance, host) => {
      if (kind === 'added') pusherOf().push(null, snapshotOf(host.store.db, rev, host.now().toISOString()));
      return Promise.resolve();
    },
    jobs: {
      closeDue: ({ host }) => {
        const nowIso = host.now().toISOString();
        const due = host.store.db.all<PollRow>(
          'SELECT * FROM m_polls_polls WHERE closed_at IS NULL AND closes_at IS NOT NULL AND closes_at <= ?',
          [nowIso],
        );
        for (const poll of due) {
          host.store.db.run('UPDATE m_polls_polls SET closed_at = ? WHERE id = ? AND closed_at IS NULL', [poll.closes_at, poll.id]);
          host.notify({
            level: 'info',
            title: `Your poll closed: ${poll.question}`,
            titleKey: 'm.polls.notify.closed',
            vars: { question: poll.question },
            userIds: [poll.created_by],
            dedupeKey: `polls-closed-${poll.id}`,
          });
        }
        if (due.length > 0 || !started) {
          started = true;
          if (due.length > 0) rev += 1;
          pusherOf().push(null, snapshotOf(host.store.db, rev, nowIso));
        }
        return Promise.resolve();
      },
    },
    routes(r, host) {
      const db = host.store.db;
      const nowIso = (): string => host.now().toISOString();
      const namesOf = async (): Promise<Map<string, string>> => new Map((await host.users()).map((u) => [u.id, u.name]));

      const changed = (): void => {
        rev += 1;
        pusherOf().push(null, snapshotOf(db, rev, nowIso()));
      };
      const listOf = async (req: { user: { id: string; role: string } }): Promise<PollList> => ({
        rev,
        polls: listFor(db, { id: req.user.id, isAdmin: req.user.role === 'admin' }, await namesOf(), nowIso()),
      });
      const openPoll = (id: string | undefined): PollRow => {
        const poll = id ? findPoll(db, id) : undefined;
        if (!poll) throw new DashError('not_found', 'Not found');
        return poll;
      };
      const mustBeOpen = (poll: PollRow): void => {
        if (!isOpenAt(poll, nowIso())) throw new DashError('conflict', 'This poll is closed');
      };
      const mustManage = (poll: PollRow, user: { id: string; role: string }): void => {
        if (poll.created_by !== user.id && user.role !== 'admin') {
          throw new DashError('forbidden', 'Only the creator or an admin may do this');
        }
      };

      r.get('/polls', { level: 'view' }, async (req) => listOf(req));

      // The caller's own choices on open polls (the tile uses it to hide polls already voted in).
      r.get('/mine', { level: 'view' }, (req) => ({ rev, mine: minePerPoll(db, req.user.id) }));

      r.post('/polls', { level: 'edit', body: NewPoll }, async (req) => {
        const b = req.body;
        const labels = b.options;
        if (new Set(labels.map(lower)).size !== labels.length) throw new DashError('invalid', 'Options must differ');
        if (countOpen(db) >= MAX_OPEN_POLLS) throw new DashError('conflict', 'Too many open polls', { max: MAX_OPEN_POLLS });
        const now = host.now();
        const id = newId(now);
        const closesAt = b.closesInMin ? new Date(now.getTime() + b.closesInMin * 60_000).toISOString() : null;
        db.transaction(() => {
          db.run(
            `INSERT INTO m_polls_polls (id, question, multiple, anonymous, allow_add, created_by, created_at, closes_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, b.question, b.multiple ? 1 : 0, b.anonymous ? 1 : 0, b.allowAdd ? 1 : 0, req.user.id, now.toISOString(), closesAt],
          );
          labels.forEach((label, i) => {
            db.run('INSERT INTO m_polls_options (id, poll_id, label, position) VALUES (?, ?, ?, ?)', [newId(now), id, label, i]);
          });
        });
        changed();
        const others = (await host.users()).map((u) => u.id).filter((uid) => uid !== req.user.id);
        if (others.length > 0) {
          host.notify({
            level: 'info',
            title: `New poll: ${b.question}`,
            titleKey: 'm.polls.notify.new',
            vars: { question: b.question },
            userIds: others,
            dedupeKey: `polls-new-${id}`,
          });
        }
        return await listOf(req);
      });

      // Voting is the caller's own state, so it needs only `view` (listed in viewWrites). It replaces the caller's
      // previous choice; an empty list withdraws the vote.
      r.post('/polls/:id/vote', { level: 'view', body: VoteBody }, async (req) => {
        const poll = openPoll(req.params['id']);
        mustBeOpen(poll);
        const ids = [...new Set(req.body.optionIds)];
        const valid = new Set(optionIdsOf(db, poll.id));
        if (ids.some((o) => !valid.has(o))) throw new DashError('invalid', 'Unknown option');
        if (poll.multiple === 0 && ids.length > 1) throw new DashError('invalid', 'Pick one option');
        const at = nowIso();
        db.transaction(() => {
          db.run('DELETE FROM m_polls_votes WHERE poll_id = ? AND user_id = ?', [poll.id, req.user.id]);
          for (const o of ids) {
            db.run('INSERT INTO m_polls_votes (poll_id, option_id, user_id, voted_at) VALUES (?, ?, ?, ?)', [poll.id, o, req.user.id, at]);
          }
        });
        changed();
        return await listOf(req);
      });

      // Only on polls created with allowAdd; any voter may add. Also the caller's own state in spirit, so `view`.
      r.post('/polls/:id/options', { level: 'view', body: OptionBody }, async (req) => {
        const poll = openPoll(req.params['id']);
        mustBeOpen(poll);
        if (poll.allow_add === 0) throw new DashError('forbidden', 'Adding options is off for this poll');
        const existing = db.all<{ label: string }>('SELECT label FROM m_polls_options WHERE poll_id = ?', [poll.id]);
        if (existing.length >= MAX_OPTIONS) throw new DashError('invalid', 'This poll has the most options already');
        if (existing.some((o) => lower(o.label) === lower(req.body.label))) throw new DashError('conflict', 'That option exists');
        db.run('INSERT INTO m_polls_options (id, poll_id, label, position) VALUES (?, ?, ?, ?)', [
          newId(host.now()),
          poll.id,
          req.body.label,
          existing.length,
        ]);
        changed();
        return await listOf(req);
      });

      r.post('/polls/:id/close', { level: 'edit' }, async (req) => {
        const poll = openPoll(req.params['id']);
        mustManage(poll, req.user);
        if (poll.closed_at === null) {
          db.run('UPDATE m_polls_polls SET closed_at = ? WHERE id = ?', [nowIso(), poll.id]);
          changed();
          if (poll.created_by !== req.user.id) {
            host.notify({
              level: 'info',
              title: `Your poll closed: ${poll.question}`,
              titleKey: 'm.polls.notify.closed',
              vars: { question: poll.question },
              userIds: [poll.created_by],
              dedupeKey: `polls-closed-${poll.id}`,
            });
          }
        }
        return await listOf(req);
      });

      r.delete('/polls/:id', { level: 'edit' }, (req) => {
        const poll = openPoll(req.params['id']);
        mustManage(poll, req.user);
        db.transaction(() => {
          db.run('DELETE FROM m_polls_votes WHERE poll_id = ?', [poll.id]);
          db.run('DELETE FROM m_polls_options WHERE poll_id = ?', [poll.id]);
          db.run('DELETE FROM m_polls_polls WHERE id = ?', [poll.id]);
        });
        changed();
        return undefined;
      });
    },
  });
}

export default createServer();
