import type { GameStat, PlayerStat, Rule, Stats, WirePlayer, WireRound } from '../manifest.js';

export const playerKey = (userId: string | null, name: string): string =>
  userId !== null ? `u:${userId}` : `g:${name.trim().toLowerCase()}`;

/** Sum of every round's score per player (a missing score counts 0). */
export function totalsOf(players: WirePlayer[], rounds: WireRound[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of players) out[p.key] = 0;
  for (const r of rounds) for (const p of players) out[p.key] = (out[p.key] ?? 0) + (r.scores[p.key] ?? 0);
  return out;
}

/** Keys with the best total under the rule; ties give several. No rounds means no leader. */
export function leadersOf(totals: Record<string, number>, rule: Rule, roundCount: number): string[] {
  const keys = Object.keys(totals);
  if (roundCount === 0 || keys.length === 0) return [];
  const values = keys.map((k) => totals[k] ?? 0);
  const best = rule === 'high' ? Math.max(...values) : Math.min(...values);
  return keys.filter((k) => (totals[k] ?? 0) === best);
}

/** Players ordered best first under the rule (stable for ties). */
export function ranked<T extends { total: number }>(rows: T[], rule: Rule): T[] {
  return [...rows].sort((a, b) => (rule === 'high' ? b.total - a.total : a.total - b.total));
}

export interface FinishedGame {
  name: string;
  players: WirePlayer[];
  winners: string[];
}

const byWinsThenName = (a: PlayerStat, b: PlayerStat): number => b.wins - a.wins || b.played - a.played || a.name.localeCompare(b.name);

/** All-time statistics from finished games, oldest first. Names shown are the newest ones seen. */
export function statsOf(games: FinishedGame[]): Stats {
  const overall = new Map<string, PlayerStat>();
  const perGame = new Map<string, { name: string; played: number; players: Map<string, PlayerStat> }>();
  const bump = (m: Map<string, PlayerStat>, p: WirePlayer, won: boolean): void => {
    const cur = m.get(p.key) ?? { key: p.key, name: p.name, played: 0, wins: 0 };
    cur.name = p.name;
    cur.played += 1;
    if (won) cur.wins += 1;
    m.set(p.key, cur);
  };
  for (const g of games) {
    const id = g.name.trim().toLowerCase();
    const bucket = perGame.get(id) ?? { name: g.name, played: 0, players: new Map<string, PlayerStat>() };
    bucket.name = g.name;
    bucket.played += 1;
    perGame.set(id, bucket);
    for (const p of g.players) {
      const won = g.winners.includes(p.key);
      bump(overall, p, won);
      bump(bucket.players, p, won);
    }
  }
  const games2: GameStat[] = [...perGame.values()]
    .map((b) => ({ name: b.name, played: b.played, players: [...b.players.values()].sort(byWinsThenName) }))
    .sort((a, b) => b.played - a.played || a.name.localeCompare(b.name));
  return { overall: [...overall.values()].sort(byWinsThenName), perGame: games2 };
}
