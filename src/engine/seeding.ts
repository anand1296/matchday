import type { Entry, Player, Seeding } from "./types.ts";
import { average, shuffle, type Rng } from "./util.ts";

/** Average self-rating of an entry's players (unrated players count as the middle, 5). */
export function entryRating(entry: Entry, players: Player[]): number {
  const byId = new Map(players.map((p) => [p.id, p]));
  return average(entry.playerIds.map((id) => byId.get(id)?.rating ?? 5));
}

/**
 * Assigns seeds 1..n.
 *  - rating: strongest average self-rating first (ties drawn by lot)
 *  - manual: keeps the admin's seed numbers, unseeded entries follow by lot
 *  - none:   a random draw
 * Returns entries ordered by seed.
 */
export function assignSeeds(entries: Entry[], players: Player[], mode: Seeding, rng: Rng): Entry[] {
  let ordered: Entry[];
  if (mode === "rating") {
    const keyed = shuffle(entries, rng).map((e) => ({ e, r: entryRating(e, players) }));
    ordered = keyed.sort((x, y) => y.r - x.r).map((k) => k.e);
  } else if (mode === "manual") {
    const seeded = entries.filter((e) => e.seed != null).sort((x, y) => (x.seed ?? 0) - (y.seed ?? 0));
    const rest = shuffle(
      entries.filter((e) => e.seed == null),
      rng,
    );
    ordered = [...seeded, ...rest];
  } else {
    ordered = shuffle(entries, rng);
  }
  return ordered.map((e, i) => ({ ...e, seed: i + 1 }));
}
