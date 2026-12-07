import type { Player } from "./types.ts";
import { shuffle, type Rng } from "./util.ts";

/** Unrated players count as average (5/10). */
export const ratingOf = (p: Player) => p.rating ?? 5;

export interface BalanceOptions {
  /**
   * Roles to spread evenly (cricket: batsman, bowler, all-rounder, wicket-keeper). When given,
   * every team gets a fair share of each role before strength is evened out.
   */
  roles?: string[];
  /** Per-skill ratings to even out as well as the overall rating (cricket: batting, bowling). */
  skills?: string[];
}

const roleOf = (p: Player, roles: Set<string>) => (p.specialization && roles.has(p.specialization) ? p.specialization : null);
const skillOf = (p: Player, skill: string) => p.skills?.[skill] ?? ratingOf(p);
const spread = (values: number[]) => (values.length ? Math.max(...values) - Math.min(...values) : 0);

/**
 * Splits players into `count` teams of near-equal size and strength.
 *
 * 1. Sizes stay within one of each other.
 * 2. With roles, the scarcest role is dealt out first (keepers before batsmen), each player going to
 *    the team with the fewest of that role, then the weakest team. Players without a role come last.
 * 3. Same-role swaps between teams then even out total strength (and per-skill strength) as far as
 *    they can. Swapping like for like never upsets the role spread or team sizes.
 *
 * Without roles this is Team Balancer's original idea (strongest player to the weakest team) plus the
 * swap pass.
 */
export function balanceTeams(players: Player[], count: number, rng: Rng, options: BalanceOptions = {}): Player[][] {
  // A few restarts from different shuffles, keeping the most even: swaps alone can get stuck.
  const attempts = players.length <= 60 ? 12 : players.length <= 120 ? 4 : 1;
  let best: Player[][] = [];
  let bestScore = Infinity;
  for (let i = 0; i < attempts; i++) {
    const teams = dealAndImprove(players, count, rng, options);
    const score = unevenness(teams.slice(0, Math.max(1, Math.min(count, players.length))), options.skills ?? []);
    if (score < bestScore - 1e-9) {
      best = teams;
      bestScore = score;
    }
  }
  return best;
}

function dealAndImprove(players: Player[], count: number, rng: Rng, options: BalanceOptions): Player[][] {
  const k = Math.max(1, Math.min(count, Math.max(1, players.length)));
  const teams: Player[][] = Array.from({ length: Math.max(1, count) }, () => []);
  if (players.length === 0) return teams;
  const cap = Math.ceil(players.length / k);
  const roleSet = new Set(options.roles ?? []);
  const skills = options.skills ?? [];

  // Group by role; scarce roles first, then the rest, unknown role last. Strongest first within a group.
  const groups = new Map<string | null, Player[]>();
  for (const p of shuffle(players, rng)) {
    const role = roleOf(p, roleSet);
    groups.set(role, [...(groups.get(role) ?? []), p]);
  }
  const order = [...groups.keys()].sort((a, b) => {
    if (a === null) return 1;
    if (b === null) return -1;
    return groups.get(a)!.length - groups.get(b)!.length;
  });

  const totals = teams.map(() => 0);
  const roleCounts = teams.map(() => new Map<string | null, number>());
  for (const role of order) {
    const members = [...groups.get(role)!].sort((x, y) => ratingOf(y) - ratingOf(x));
    for (const player of members) {
      let best = -1;
      for (let t = 0; t < k; t++) {
        if (teams[t].length >= cap) continue;
        if (best === -1) {
          best = t;
          continue;
        }
        const have = roleCounts[t].get(role) ?? 0;
        const bestHave = roleCounts[best].get(role) ?? 0;
        if (role !== null && have !== bestHave) {
          if (have < bestHave) best = t;
          continue;
        }
        if (totals[t] < totals[best] || (totals[t] === totals[best] && teams[t].length < teams[best].length)) best = t;
      }
      teams[best].push(player);
      totals[best] += ratingOf(player);
      roleCounts[best].set(role, (roleCounts[best].get(role) ?? 0) + 1);
    }
  }

  improveBySwaps(teams.slice(0, k), roleSet, skills);
  return teams;
}

/** How uneven a set of teams is: overall strength spread, plus half-weight per-skill spreads. */
function unevenness(teams: Player[][], skills: string[]): number {
  let score = spread(teams.map((t) => t.reduce((s, p) => s + ratingOf(p), 0)));
  for (const skill of skills) score += 0.5 * spread(teams.map((t) => t.reduce((s, p) => s + skillOf(p, skill), 0)));
  return score;
}

/** Hill-climbs with like-for-like swaps between teams until no swap makes the teams more even. */
function improveBySwaps(teams: Player[][], roles: Set<string>, skills: string[]) {
  const size = teams.reduce((n, t) => n + t.length, 0);
  if (teams.length < 2 || size > 240) return; // big rosters: the greedy pass is already close
  let current = unevenness(teams, skills);
  for (let round = 0; round < 200 && current > 0; round++) {
    let best: { a: number; i: number; b: number; j: number; score: number } | null = null;
    for (let a = 0; a < teams.length; a++) {
      for (let b = a + 1; b < teams.length; b++) {
        for (let i = 0; i < teams[a].length; i++) {
          for (let j = 0; j < teams[b].length; j++) {
            const x = teams[a][i];
            const y = teams[b][j];
            if (roleOf(x, roles) !== roleOf(y, roles) || ratingOf(x) === ratingOf(y)) continue;
            teams[a][i] = y;
            teams[b][j] = x;
            const score = unevenness(teams, skills);
            teams[a][i] = x;
            teams[b][j] = y;
            if (score < current - 1e-9 && (!best || score < best.score)) best = { a, i, b, j, score };
          }
        }
      }
    }
    if (!best) return;
    const x = teams[best.a][best.i];
    teams[best.a][best.i] = teams[best.b][best.j];
    teams[best.b][best.j] = x;
    current = best.score;
  }
}

/** Pairs the strongest with the weakest so every pair is about equally strong. */
export function balancePairs(players: Player[], rng: Rng): Player[][] {
  const sorted = [...shuffle(players, rng)].sort((x, y) => ratingOf(y) - ratingOf(x));
  const pairs: Player[][] = [];
  let lo = 0;
  let hi = sorted.length - 1;
  while (lo < hi) pairs.push([sorted[lo++], sorted[hi--]]);
  if (lo === hi) pairs.push([sorted[lo]]);
  return pairs;
}

export interface TeamReport {
  size: number;
  average: number;
  /** Players per role, in the order the roles were given. */
  roles: { role: string; count: number }[];
  /** Average per-skill rating. */
  skills: { skill: string; average: number }[];
}

export interface BalanceReport {
  teams: TeamReport[];
  /** Gap between the strongest and weakest team's average rating. */
  averageGap: number;
  verdict: "even" | "close" | "uneven";
}

/** Summarises how even a set of teams is, for showing next to the roster. */
export function balanceReport(teams: Player[][], options: BalanceOptions = {}): BalanceReport {
  const roles = options.roles ?? [];
  const skills = options.skills ?? [];
  const reports = teams.map<TeamReport>((team) => ({
    size: team.length,
    average: team.length ? Math.round((team.reduce((s, p) => s + ratingOf(p), 0) / team.length) * 10) / 10 : 0,
    roles: roles.map((role) => ({ role, count: team.filter((p) => p.specialization === role).length })),
    skills: skills.map((skill) => ({
      skill,
      average: team.length ? Math.round((team.reduce((s, p) => s + skillOf(p, skill), 0) / team.length) * 10) / 10 : 0,
    })),
  }));
  const filled = reports.filter((r) => r.size > 0);
  const averageGap = Math.round(spread(filled.map((r) => r.average)) * 10) / 10;
  return { teams: reports, averageGap, verdict: averageGap <= 0.5 ? "even" : averageGap <= 1 ? "close" : "uneven" };
}
