import { loserOf, newMatch } from "./matches.ts";
import type { Match } from "./types.ts";
import { nextPowerOfTwo } from "./util.ts";

/** Standard seeded bracket order: for 8 → [1,8,4,5,2,7,3,6] (1 v 8, 4 v 5, 2 v 7, 3 v 6). */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((seed) => [seed, n + 1 - seed]);
  }
  return order;
}

/** "Final", "Semi-finals", "Quarter-finals", "Round of 16"... for a round that is `roundsLeft` before the final. */
export function knockoutRoundLabel(roundsLeft: number): string {
  if (roundsLeft === 0) return "Final";
  if (roundsLeft === 1) return "Semi-finals";
  if (roundsLeft === 2) return "Quarter-finals";
  return `Round of ${2 ** (roundsLeft + 1)}`;
}

/**
 * Builds a single-elimination bracket for entries listed best seed first.
 * Missing seeds up to the next power of two become byes for the top seeds.
 */
export function buildKnockout(
  seeded: string[],
  options: { stage?: string; thirdPlace?: boolean } = {},
): Match[] {
  const stage = options.stage ?? "knockout";
  const n = seeded.length;
  if (n < 2) return [];
  const size = nextPowerOfTwo(n);
  const rounds = Math.log2(size);
  const matches: Match[] = [];
  const idOf = (round: number, index: number) => `${stage}-r${round}-m${index}`;
  const order = bracketOrder(size);

  for (let round = 1; round <= rounds; round++) {
    const count = size / 2 ** round;
    const roundLabel = knockoutRoundLabel(rounds - round);
    for (let i = 0; i < count; i++) {
      if (round === 1) {
        const seedA = order[2 * i];
        const seedB = order[2 * i + 1];
        const a = seedA <= n ? seeded[seedA - 1] : null;
        const b = seedB <= n ? seeded[seedB - 1] : null;
        const bye = a === null || b === null;
        matches.push(
          newMatch({
            id: idOf(round, i),
            stage,
            round,
            index: i,
            roundLabel,
            a: a ?? b,
            b: a === null || b === null ? null : b,
            bye,
            status: bye ? "completed" : "scheduled",
            winner: bye ? (a ?? b) : null,
          }),
        );
      } else {
        matches.push(
          newMatch({
            id: idOf(round, i),
            stage,
            round,
            index: i,
            roundLabel,
            aFrom: `W:${idOf(round - 1, 2 * i)}`,
            bFrom: `W:${idOf(round - 1, 2 * i + 1)}`,
          }),
        );
      }
    }
  }

  if (options.thirdPlace && rounds >= 2 && n >= 4) {
    matches.push(
      newMatch({
        id: `${stage}-3rd`,
        stage,
        round: rounds,
        index: 1,
        roundLabel: "Third place",
        aFrom: `L:${idOf(rounds - 1, 0)}`,
        bFrom: `L:${idOf(rounds - 1, 1)}`,
      }),
    );
  }
  return propagate(matches);
}

function resolve(ref: string | null | undefined, byId: Map<string, Match>): string | null {
  if (!ref) return null;
  const [kind, id] = ref.split(":");
  const source = byId.get(id);
  if (!source || source.status !== "completed") return null;
  if (kind === "W") return source.winner;
  return loserOf(source);
}

/** Fills each unplayed slot from the winner/loser of the match it depends on. */
export function propagate(matches: Match[]): Match[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const ordered = [...matches].sort((x, y) => x.round - y.round);
  for (const m of ordered) {
    if (m.status === "completed" || (!m.aFrom && !m.bFrom)) continue;
    const a = resolve(m.aFrom, byId);
    const b = resolve(m.bFrom, byId);
    if (a !== m.a || b !== m.b) byId.set(m.id, { ...m, a, b });
  }
  return matches.map((m) => byId.get(m.id)!);
}

/** Matches that were filled from `matchId`; their result depends on it. */
export function dependentsOf(matchId: string, matches: Match[]): Match[] {
  return matches.filter((m) => m.aFrom?.endsWith(`:${matchId}`) || m.bFrom?.endsWith(`:${matchId}`));
}
