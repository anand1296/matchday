import { evaluateMatch } from "./scoring.ts";
import type { Match, RankBy, StandingRow, TournamentConfig } from "./types.ts";
import { round2 } from "./util.ts";

export interface StandingsOptions {
  rankBy?: RankBy;
  /** Seed per entry id, the final tiebreak (lower seed ranks higher). */
  seeds?: Record<string, number | null | undefined>;
}

function emptyRow(entryId: string): StandingRow {
  return {
    entryId,
    rank: 0,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    pf: 0,
    pa: 0,
    points: 0,
    buchholz: 0,
    byes: 0,
  };
}

/** Adds up results of the given matches for the given entries. */
function accumulate(ids: string[], matches: Match[], config: TournamentConfig): Map<string, StandingRow> {
  const rows = new Map(ids.map((id) => [id, emptyRow(id)]));
  const table = config.points;
  for (const match of matches) {
    if (match.bye) {
      const row = match.a ? rows.get(match.a) : undefined;
      // Only Swiss byes are worth points; a knockout bye is just a free pass.
      if (row && match.stage === "swiss") {
        row.points += table.win;
        row.byes++;
      }
      continue;
    }
    if (match.status !== "completed" || !match.a || !match.b) continue;
    const rowA = rows.get(match.a);
    const rowB = rows.get(match.b);
    if (!rowA || !rowB) continue;
    const e = evaluateMatch(match, config, false);
    if (!e.complete || e.error) continue;
    rowA.played++;
    rowB.played++;
    rowA.gf += e.aUnits;
    rowA.ga += e.bUnits;
    rowB.gf += e.bUnits;
    rowB.ga += e.aUnits;
    rowA.pf += e.aPts;
    rowA.pa += e.bPts;
    rowB.pf += e.bPts;
    rowB.pa += e.aPts;
    if (e.winner === "a") {
      rowA.won++;
      rowB.lost++;
      rowA.points += table.win;
      rowB.points += table.loss;
    } else if (e.winner === "b") {
      rowB.won++;
      rowA.lost++;
      rowB.points += table.win;
      rowA.points += table.loss;
    } else {
      rowA.drawn++;
      rowB.drawn++;
      rowA.points += table.draw;
      rowB.points += table.draw;
    }
  }
  for (const row of rows.values()) {
    row.gf = round2(row.gf);
    row.ga = round2(row.ga);
    row.gd = round2(row.gf - row.ga);
    row.points = round2(row.points);
  }
  return rows;
}

/**
 * League table for a set of entries.
 *
 * Order: points, then (`h2h`) head-to-head mini-table among the tied entries,
 * overall difference, scored, rally-point difference, wins, seed;
 * or (`buchholz`, Swiss) sum of opponents' scores, wins, difference, seed.
 */
export function computeStandings(
  ids: string[],
  matches: Match[],
  config: TournamentConfig,
  options: StandingsOptions = {},
): StandingRow[] {
  const rankBy = options.rankBy ?? "h2h";
  const seeds = options.seeds ?? {};
  const seedOf = (id: string) => seeds[id] ?? Number.MAX_SAFE_INTEGER;
  const rows = accumulate(ids, matches, config);

  if (rankBy === "buchholz") {
    for (const match of matches) {
      if (match.bye || match.status !== "completed" || !match.a || !match.b) continue;
      const rowA = rows.get(match.a);
      const rowB = rows.get(match.b);
      if (!rowA || !rowB) continue;
      rowA.buchholz += rowB.points;
      rowB.buchholz += rowA.points;
    }
    for (const row of rows.values()) row.buchholz = round2(row.buchholz);
  }

  const ordered = [...rows.values()].sort((x, y) => y.points - x.points);
  const result: StandingRow[] = [];
  let i = 0;
  while (i < ordered.length) {
    let j = i + 1;
    while (j < ordered.length && ordered[j].points === ordered[i].points) j++;
    const tied = ordered.slice(i, j);
    if (tied.length === 1) {
      result.push(tied[0]);
    } else if (rankBy === "buchholz") {
      tied.sort(
        (x, y) =>
          y.buchholz - x.buchholz ||
          y.won - x.won ||
          y.gd - x.gd ||
          seedOf(x.entryId) - seedOf(y.entryId) ||
          x.entryId.localeCompare(y.entryId),
      );
      result.push(...tied);
    } else {
      const tiedIds = new Set(tied.map((r) => r.entryId));
      const between = matches.filter((m) => m.a && m.b && tiedIds.has(m.a) && tiedIds.has(m.b));
      const mini = accumulate([...tiedIds], between, config);
      tied.sort((x, y) => {
        const mx = mini.get(x.entryId)!;
        const my = mini.get(y.entryId)!;
        return (
          my.points - mx.points ||
          my.gd - mx.gd ||
          my.gf - mx.gf ||
          y.gd - x.gd ||
          y.gf - x.gf ||
          y.pf - y.pa - (x.pf - x.pa) ||
          y.won - x.won ||
          seedOf(x.entryId) - seedOf(y.entryId) ||
          x.entryId.localeCompare(y.entryId)
        );
      });
      result.push(...tied);
    }
    i = j;
  }
  result.forEach((row, index) => (row.rank = index + 1));
  return result;
}
