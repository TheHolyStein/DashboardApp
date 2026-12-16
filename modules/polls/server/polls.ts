import type { ModuleDb } from '@dash/contract';
import type { Snapshot, SnapshotPoll, WirePoll } from '../manifest.js';
import { MAX_SNAPSHOT_POLLS } from '../manifest.js';

export interface PollRow {
  id: string;
  question: string;
  multiple: number;
  anonymous: number;
  allow_add: number;
  created_by: string;
  created_at: string;
  closes_at: string | null;
  closed_at: string | null;
}

interface OptionRow {
  id: string;
  poll_id: string;
  label: string;
  position: number;
}

interface VoteRow {
  poll_id: string;
  option_id: string;
  user_id: string;
  voted_at: string;
}

export interface Caller {
  id: string;
  isAdmin: boolean;
}

/** Closed polls kept in the list; older ones stay in the table but are not sent. */
export const CLOSED_SHOWN = 30;

/** A poll takes votes while it has no closed_at and its close time (if any) has not passed. */
export function isOpenAt(row: Pick<PollRow, 'closed_at' | 'closes_at'>, nowIso: string): boolean {
  return row.closed_at === null && (row.closes_at === null || row.closes_at > nowIso);
}

/** Anonymous polls show no per-option numbers until closed (live counts would out single voters). */
export function hidesCounts(row: Pick<PollRow, 'anonymous' | 'closed_at' | 'closes_at'>, nowIso: string): boolean {
  return row.anonymous === 1 && isOpenAt(row, nowIso);
}

export function pct(count: number, total: number): number {
  return total > 0 ? Math.round((count * 100) / total) : 0;
}

export function countOpen(db: ModuleDb): number {
  return db.get<{ n: number }>('SELECT COUNT(*) AS n FROM m_polls_polls WHERE closed_at IS NULL')?.n ?? 0;
}

export function findPoll(db: ModuleDb, id: string): PollRow | undefined {
  return db.get<PollRow>('SELECT * FROM m_polls_polls WHERE id = ?', [id]);
}

export function optionIdsOf(db: ModuleDb, pollId: string): string[] {
  return db
    .all<{ id: string }>('SELECT id FROM m_polls_options WHERE poll_id = ? ORDER BY position', [pollId])
    .map((r) => r.id);
}

interface Loaded {
  polls: PollRow[];
  options: Map<string, OptionRow[]>;
  votes: Map<string, VoteRow[]>;
}

function group<T extends { poll_id: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const list = out.get(row.poll_id);
    if (list) list.push(row);
    else out.set(row.poll_id, [row]);
  }
  return out;
}

/** Open polls first (newest first), then the latest closed ones. */
function load(db: ModuleDb, openOnly: boolean): Loaded {
  const polls = db.all<PollRow>('SELECT * FROM m_polls_polls WHERE closed_at IS NULL ORDER BY created_at DESC, id DESC');
  if (!openOnly) {
    polls.push(
      ...db.all<PollRow>('SELECT * FROM m_polls_polls WHERE closed_at IS NOT NULL ORDER BY closed_at DESC, id DESC LIMIT ?', [
        CLOSED_SHOWN,
      ]),
    );
  }
  const keep = new Set(polls.map((p) => p.id));
  const options = group(
    db.all<OptionRow>('SELECT id, poll_id, label, position FROM m_polls_options ORDER BY position').filter((o) => keep.has(o.poll_id)),
  );
  const votes = group(
    db.all<VoteRow>('SELECT poll_id, option_id, user_id, voted_at FROM m_polls_votes ORDER BY voted_at, user_id').filter((v) => keep.has(v.poll_id)),
  );
  return { polls, options, votes };
}

function tally(votes: VoteRow[]): { perOption: Map<string, VoteRow[]>; voters: number } {
  const perOption = new Map<string, VoteRow[]>();
  const voters = new Set<string>();
  for (const v of votes) {
    voters.add(v.user_id);
    const list = perOption.get(v.option_id);
    if (list) list.push(v);
    else perOption.set(v.option_id, [v]);
  }
  return { perOption, voters: voters.size };
}

/**
 * The list one caller sees. Voter names are included only for named polls; an anonymous poll yields counts and the
 * caller's own choice, never anyone else's.
 */
export function listFor(
  db: ModuleDb,
  caller: Caller,
  names: ReadonlyMap<string, string>,
  nowIso: string,
): WirePoll[] {
  const { polls, options, votes } = load(db, false);
  return polls.map((p) => {
    const pv = votes.get(p.id) ?? [];
    const { perOption, voters } = tally(pv);
    const anonymous = p.anonymous === 1;
    const hideCounts = hidesCounts(p, nowIso);
    return {
      id: p.id,
      question: p.question,
      multiple: p.multiple === 1,
      anonymous,
      allowAdd: p.allow_add === 1,
      createdBy: { id: p.created_by, name: names.get(p.created_by) ?? '?' },
      createdAt: p.created_at,
      closesAt: p.closes_at,
      closedAt: p.closed_at,
      open: isOpenAt(p, nowIso),
      totalVoters: voters,
      options: (options.get(p.id) ?? []).map((o) => {
        const hits = perOption.get(o.id) ?? [];
        return {
          id: o.id,
          label: o.label,
          ...(hideCounts ? {} : { count: hits.length, pct: pct(hits.length, voters) }),
          ...(anonymous ? {} : { voters: hits.map((h) => names.get(h.user_id) ?? '?') }),
        };
      }),
      mine: pv.filter((v) => v.user_id === caller.id).map((v) => v.option_id),
      canManage: p.created_by === caller.id || caller.isAdmin,
    };
  });
}

/** The caller's own choices on open polls: pollId -> option ids. */
export function minePerPoll(db: ModuleDb, userId: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const rows = db.all<{ poll_id: string; option_id: string }>(
    `SELECT v.poll_id, v.option_id FROM m_polls_votes v
     JOIN m_polls_polls p ON p.id = v.poll_id
     WHERE v.user_id = ? AND p.closed_at IS NULL`,
    [userId],
  );
  for (const r of rows) (out[r.poll_id] ??= []).push(r.option_id);
  return out;
}

/** Shared snapshot: open polls with counts only. Contains no user id, name or per-user choice. */
export function snapshotOf(db: ModuleDb, rev: number, nowIso: string): Snapshot {
  const { polls, options, votes } = load(db, true);
  const open = polls.filter((p) => isOpenAt(p, nowIso));
  const shown: SnapshotPoll[] = open.slice(0, MAX_SNAPSHOT_POLLS).map((p) => {
    const { perOption, voters } = tally(votes.get(p.id) ?? []);
    return {
      id: p.id,
      question: p.question,
      multiple: p.multiple === 1,
      anonymous: p.anonymous === 1,
      allowAdd: p.allow_add === 1,
      closesAt: p.closes_at,
      totalVoters: voters,
      options: (options.get(p.id) ?? []).map((o) => ({
        id: o.id,
        label: o.label,
        ...(hidesCounts(p, nowIso) ? {} : { count: perOption.get(o.id)?.length ?? 0 }),
      })),
    };
  });
  return { rev, openTotal: open.length, polls: shown };
}
