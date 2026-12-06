import { newMatch } from "./matches.ts";
import type { Match } from "./types.ts";

/**
 * Round-robin fixtures by the circle method.
 *
 * Every entry meets every other entry once per leg. With an odd number of
 * entries one entry rests each round (a bye, simply no match). Even legs
 * reverse who is "a" (home), and the first table alternates within a leg so
 * nobody is always home.
 */
export function roundRobin(
  ids: string[],
  options: { legs?: number; stage: string; startRound?: number },
): Match[] {
  const legs = Math.max(1, options.legs ?? 1);
  const startRound = options.startRound ?? 1;
  const list: (string | null)[] = [...ids];
  if (list.length % 2 === 1) list.push(null);
  const n = list.length;
  if (n < 2) return [];
  const rounds = n - 1;
  const matches: Match[] = [];

  for (let leg = 0; leg < legs; leg++) {
    let arr = [...list];
    for (let r = 0; r < rounds; r++) {
      const round = startRound + leg * rounds + r;
      let index = 0;
      for (let i = 0; i < n / 2; i++) {
        const x = arr[i];
        const y = arr[n - 1 - i];
        if (x === null || y === null) continue;
        const flip = (leg % 2 === 1) !== (i === 0 && r % 2 === 1);
        matches.push(
          newMatch({
            id: `${options.stage}-r${round}-m${index}`,
            stage: options.stage,
            round,
            index,
            roundLabel: `Round ${round}`,
            a: flip ? y : x,
            b: flip ? x : y,
          }),
        );
        index++;
      }
      arr = [arr[0], arr[n - 1], ...arr.slice(1, n - 1)];
    }
  }
  return matches;
}

/** Entries that have no match in a given round (they rest). */
export function restingEntries(matches: Match[], ids: string[], stage: string, round: number): string[] {
  const playing = new Set<string>();
  for (const m of matches) {
    if (m.stage === stage && m.round === round) {
      if (m.a) playing.add(m.a);
      if (m.b) playing.add(m.b);
    }
  }
  return ids.filter((id) => !playing.has(id));
}
