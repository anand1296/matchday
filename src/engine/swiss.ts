import { newMatch } from "./matches.ts";
import { computeStandings } from "./standings.ts";
import type { Colour, Match, TournamentConfig } from "./types.ts";

export interface SwissInput {
  /** Entry ids, best seed first. */
  ids: string[];
  /** Matches of the Swiss stage so far. */
  matches: Match[];
  round: number;
  config: TournamentConfig;
  /** Assign White/Black (chess, and chess teams on board one). */
  colours: boolean;
}

/** Default number of Swiss rounds: enough that one clear winner can emerge. */
export function defaultSwissRounds(entries: number): number {
  if (entries < 2) return 0;
  return Math.min(Math.max(2, Math.ceil(Math.log2(entries))), entries - 1);
}

/** The configured round count, or the default when unset, never more than players - 1. */
export function effectiveSwissRounds(config: TournamentConfig, entries: number): number {
  const wanted = config.swissRounds > 0 ? config.swissRounds : defaultSwissRounds(entries);
  return Math.max(1, Math.min(wanted, entries - 1));
}

const pairKey = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);

/**
 * Pairs one Swiss round.
 *
 * Entries are ranked by score then seed. The lowest-ranked entry that has not
 * had a bye rests when the count is odd (and scores a win). Entries are paired
 * with a similar score, never meeting twice when avoidable (backtracking), top
 * half of a score group against its bottom half. Colours go to whoever is owed
 * White.
 */
export function pairSwissRound(input: SwissInput): Match[] {
  const { ids, matches, round, config, colours } = input;
  const seedIndex = new Map(ids.map((id, i) => [id, i]));
  const rows = computeStandings(ids, matches, config, { rankBy: "buchholz" });
  const points = new Map(rows.map((r) => [r.entryId, r.points]));
  const ranked = [...ids].sort(
    (x, y) => (points.get(y) ?? 0) - (points.get(x) ?? 0) || seedIndex.get(x)! - seedIndex.get(y)!,
  );

  const played = new Set<string>();
  const hadBye = new Set<string>();
  const whites = new Map<string, number>();
  const blacks = new Map<string, number>();
  const last = new Map<string, Colour>();
  for (const m of matches) {
    if (m.bye && m.a) hadBye.add(m.a);
    if (!m.a || !m.b || m.bye) continue;
    played.add(pairKey(m.a, m.b));
    const colourA: Colour = m.aColour ?? "white";
    const colourB: Colour = colourA === "white" ? "black" : "white";
    const count = (id: string, c: Colour) => {
      const map = c === "white" ? whites : blacks;
      map.set(id, (map.get(id) ?? 0) + 1);
      last.set(id, c);
    };
    count(m.a, colourA);
    count(m.b, colourB);
  }

  let pool = [...ranked];
  let byeId: string | null = null;
  if (pool.length % 2 === 1) {
    for (let i = pool.length - 1; i >= 0; i--) {
      if (!hadBye.has(pool[i])) {
        byeId = pool[i];
        break;
      }
    }
    byeId ??= pool[pool.length - 1];
    pool = pool.filter((id) => id !== byeId);
  }

  const candidatesFor = (list: string[]): string[] => {
    const x = list[0];
    const rest = list.slice(1);
    const sameScore = list.filter((id) => points.get(id) === points.get(x)).length;
    const preferred = round === 1 ? Math.floor(list.length / 2) : Math.max(1, Math.floor(sameScore / 2));
    return rest
      .map((id, i) => ({ id, d: Math.abs((points.get(id) ?? 0) - (points.get(x) ?? 0)), off: Math.abs(i + 1 - preferred) }))
      .sort((p, q) => p.d - q.d || p.off - q.off)
      .map((c) => c.id);
  };

  const solve = (list: string[], allowRematch: boolean): [string, string][] | null => {
    if (list.length === 0) return [];
    const x = list[0];
    for (const y of candidatesFor(list)) {
      if (!allowRematch && played.has(pairKey(x, y))) continue;
      const rest = list.filter((id) => id !== x && id !== y);
      const tail = solve(rest, allowRematch);
      if (tail) return [[x, y], ...tail];
    }
    return null;
  };

  const pairs = solve(pool, false) ?? solve(pool, true) ?? [];
  const out: Match[] = [];
  pairs.forEach(([x, y], index) => {
    let a = x;
    let b = y;
    let aColour: Colour | undefined;
    if (colours) {
      const owed = (id: string) => (whites.get(id) ?? 0) - (blacks.get(id) ?? 0);
      let xWhite: boolean;
      if (owed(x) !== owed(y)) xWhite = owed(x) < owed(y);
      else if (last.get(x) !== last.get(y) && last.get(x) && last.get(y)) xWhite = last.get(x) === "black";
      else xWhite = true;
      if (!xWhite) [a, b] = [y, x];
      aColour = "white";
    }
    out.push(
      newMatch({
        id: `swiss-r${round}-m${index}`,
        stage: "swiss",
        round,
        index,
        roundLabel: `Round ${round}`,
        a,
        b,
        aColour,
      }),
    );
  });
  if (byeId) {
    out.push(
      newMatch({
        id: `swiss-r${round}-bye`,
        stage: "swiss",
        round,
        index: pairs.length,
        roundLabel: `Round ${round}`,
        a: byeId,
        bye: true,
        status: "completed",
        winner: byeId,
      }),
    );
  }
  return out;
}
