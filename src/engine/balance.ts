import type { Player } from "./types.ts";
import { shuffle, type Rng } from "./util.ts";

const ratingOf = (p: Player) => p.rating ?? 5;

/**
 * Splits players into `count` teams of near-equal size and strength.
 * This is Team Balancer's original greedy idea (strongest player to the weakest
 * team), with team sizes kept within one of each other.
 */
export function balanceTeams(players: Player[], count: number, rng: Rng): Player[][] {
  const teams: Player[][] = Array.from({ length: Math.max(1, count) }, () => []);
  const totals = teams.map(() => 0);
  const cap = Math.ceil(players.length / teams.length);
  const allSame = players.every((p) => ratingOf(p) === ratingOf(players[0]));
  const ordered = allSame ? shuffle(players, rng) : [...shuffle(players, rng)].sort((x, y) => ratingOf(y) - ratingOf(x));
  for (const player of ordered) {
    let best = -1;
    for (let t = 0; t < teams.length; t++) {
      if (teams[t].length >= cap) continue;
      if (best === -1 || totals[t] < totals[best] || (totals[t] === totals[best] && teams[t].length < teams[best].length)) {
        best = t;
      }
    }
    teams[best].push(player);
    totals[best] += ratingOf(player);
  }
  return teams;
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

export function teamStrength(team: Player[]): number {
  return team.reduce((sum, p) => sum + ratingOf(p), 0);
}
