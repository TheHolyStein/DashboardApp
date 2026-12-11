import type { BoardState, Config, GroupState, Snapshot } from '../manifest.js';

/** A board that fails this many polls in a row is offline. */
export const OFFLINE_AFTER = 3;

/** Per-host poll bookkeeping: consecutive failures, which boards are offline, the last good reading. */
export interface Tracker {
  failures: Map<string, number>;
  offline: Set<string>;
  last: Map<string, BoardState>;
}

export const newTracker = (): Tracker => ({ failures: new Map(), offline: new Set(), last: new Map() });

/** Forgets boards that are no longer configured. */
export function prune(t: Tracker, config: Config): void {
  const ids = new Set(config.boards.map((b) => b.id));
  for (const map of [t.failures, t.last] as const) for (const id of [...map.keys()]) if (!ids.has(id)) map.delete(id);
  for (const id of [...t.offline]) if (!ids.has(id)) t.offline.delete(id);
}

/** Records a good reading. Returns true when the board was offline before. */
export function recordSuccess(t: Tracker, state: BoardState): boolean {
  t.failures.set(state.id, 0);
  t.last.set(state.id, state);
  return t.offline.delete(state.id);
}

/** Records a failed poll. Returns true exactly once: when the board has just gone offline. */
export function recordFailure(t: Tracker, id: string): boolean {
  const n = (t.failures.get(id) ?? 0) + 1;
  t.failures.set(id, n);
  if (n >= OFFLINE_AFTER && !t.offline.has(id)) {
    t.offline.add(id);
    return true;
  }
  return false;
}

/** The reading to show for a board: the last good one, flagged offline once the board is offline (or never answered). */
export function boardView(t: Tracker, board: Config['boards'][number]): BoardState {
  const last = t.last.get(board.id);
  if (last) return { ...last, name: board.name, icon: board.icon, online: !t.offline.has(board.id) };
  return { id: board.id, name: board.name, icon: board.icon, online: false, on: false, bri: 0, color: '#000000', fx: 0, fxName: '', version: null };
}

function groupOn(online: readonly BoardState[]): GroupState['on'] {
  const lit = online.filter((m) => m.on).length;
  if (online.length > 0 && lit === online.length) return 'all';
  if (lit > 0) return 'some';
  return 'none';
}

export function buildSnapshot(t: Tracker, config: Config): Snapshot {
  const boards = config.boards.map((b) => boardView(t, b));
  const byId = new Map(boards.map((b) => [b.id, b]));
  const groups: GroupState[] = config.groups.map((g) => {
    const members = g.boardIds.map((id) => byId.get(id)).filter((b): b is BoardState => b !== undefined);
    const online = members.filter((m) => m.online);
    return {
      id: g.id,
      name: g.name,
      icon: g.icon,
      boardIds: members.map((m) => m.id),
      on: groupOn(online),
      online: online.length,
      total: members.length,
    };
  });
  return { boards, groups };
}
