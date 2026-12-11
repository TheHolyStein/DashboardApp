import type { Translate } from '@dash/contract';
import type { BoardState, GroupState, Patch, Settings, Snapshot } from '../manifest.js';

/** What a button or card stands for: a group or a single board. */
export interface Target {
  kind: 'group' | 'board';
  id: string;
  name: string;
  icon: string;
  on: 'all' | 'some' | 'none';
  /** At least one board can be reached. */
  reachable: boolean;
  /** Mean brightness of the lit, reachable boards (0 when none). */
  bri: number;
  /** Colour of the first reachable board. */
  color: string;
  boardIds: string[];
}

export function groupOn(members: readonly BoardState[]): GroupState['on'] {
  const online = members.filter((m) => m.online);
  const lit = online.filter((m) => m.on).length;
  if (online.length > 0 && lit === online.length) return 'all';
  if (lit > 0) return 'some';
  return 'none';
}

/** The status line of a button or card. */
export function statusOf(target: Target, t: Translate): string {
  if (!target.reachable) return t('m.wled.offline', 'Offline');
  switch (target.on) {
    case 'all':
      return t('m.wled.on', 'On');
    case 'some':
      return t('m.wled.some', 'Some on');
    case 'none':
      return t('m.wled.off', 'Off');
  }
}

/** `aria-pressed` of an on/off toggle: partly lit groups are `mixed`. */
export function pressedOf(target: Target): 'true' | 'mixed' | 'false' {
  switch (target.on) {
    case 'all':
      return 'true';
    case 'some':
      return 'mixed';
    case 'none':
      return 'false';
  }
}

const boardTarget = (b: BoardState): Target => ({
  kind: 'board',
  id: b.id,
  name: b.name,
  icon: b.icon,
  on: b.on ? 'all' : 'none',
  reachable: b.online,
  bri: b.bri,
  color: b.color,
  boardIds: [b.id],
});

function groupTarget(g: GroupState, boards: ReadonlyMap<string, BoardState>): Target {
  const members = g.boardIds.map((id) => boards.get(id)).filter((b): b is BoardState => b !== undefined);
  const online = members.filter((m) => m.online);
  const lit = online.filter((m) => m.on);
  const base = lit.length > 0 ? lit : online;
  return {
    kind: 'group',
    id: g.id,
    name: g.name,
    icon: g.icon,
    on: groupOn(members),
    reachable: online.length > 0,
    bri: lit.length > 0 ? Math.round(lit.reduce((n, m) => n + m.bri, 0) / lit.length) : 0,
    color: base[0]?.color ?? '#ffffff',
    boardIds: members.map((m) => m.id),
  };
}

/** Groups first, then boards, each with its derived state (so optimistic board changes show in the group). */
export function targetsOf(snapshot: Snapshot | undefined): { groups: Target[]; boards: Target[] } {
  if (!snapshot) return { groups: [], boards: [] };
  const byId = new Map(snapshot.boards.map((b) => [b.id, b]));
  return { groups: snapshot.groups.map((g) => groupTarget(g, byId)), boards: snapshot.boards.map(boardTarget) };
}

/** The buttons a tile shows: the configured targets, or (none configured) every group, then every board. */
export function tileTargets(snapshot: Snapshot | undefined, settings: Settings | undefined): Target[] {
  const { groups, boards } = targetsOf(snapshot);
  const all = [...groups, ...boards];
  const wanted = settings?.targets ?? [];
  if (wanted.length === 0) return all;
  return wanted.map((id) => all.find((t) => t.id === id)).filter((t): t is Target => t !== undefined);
}

/** Applies a patch to a board reading, as the server will once the board has taken it. */
export function patchBoard(b: BoardState, patch: Patch): BoardState {
  return {
    ...b,
    ...(patch.on !== undefined ? { on: patch.on } : {}),
    ...(patch.bri !== undefined ? { bri: patch.bri } : {}),
    ...(patch.color !== undefined ? { color: patch.color.toLowerCase() } : {}),
    ...(patch.fx !== undefined ? { fx: patch.fx, fxName: '' } : {}),
  };
}
