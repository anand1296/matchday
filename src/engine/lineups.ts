import type { Colour, Entry, Match, Rubber, TournamentConfig } from "./types.ts";

const opposite = (c: Colour): Colour => (c === "white" ? "black" : "white");

/** Default colour for side A when nothing else decided it: alternates by round and table. */
export function defaultColour(match: Match): Colour {
  return (match.round + match.index) % 2 === 0 ? "white" : "black";
}

/** Board i (0-based) colour for side A: boards alternate White/Black down the line. */
export function boardColour(aColourOnBoardOne: Colour, board: number): Colour {
  return board % 2 === 0 ? aColourOnBoardOne : opposite(aColourOnBoardOne);
}

function lineupFor(players: string[], kind: "singles" | "doubles", ordinal: number): string[] {
  if (players.length === 0) return [];
  if (kind === "singles") return [players[ordinal % players.length]];
  const start = Math.max(0, players.length - 2 * (ordinal + 1));
  const pair = players.slice(start, start + 2);
  return pair.length === 2 ? pair : players.slice(-2);
}

export function buildRubbers(match: Match, a: Entry, b: Entry, config: TournamentConfig): Rubber[] {
  const tie = config.teamTie;
  if (tie.mode === "boards") {
    const aColour = match.aColour ?? defaultColour(match);
    return Array.from({ length: tie.boards }, (_, i) => ({
      id: `${match.id}-b${i + 1}`,
      label: `Board ${i + 1}`,
      kind: "board" as const,
      aPlayers: a.playerIds[i] ? [a.playerIds[i]] : [],
      bPlayers: b.playerIds[i] ? [b.playerIds[i]] : [],
      aColour: boardColour(aColour, i),
      result: null,
    }));
  }
  if (tie.mode === "rubbers") {
    let singles = 0;
    let doubles = 0;
    return tie.rubbers.map((kind, i) => {
      const ordinal = kind === "singles" ? singles++ : doubles++;
      return {
        id: `${match.id}-r${i + 1}`,
        label: kind === "singles" ? `Singles ${ordinal + 1}` : `Doubles ${ordinal + 1}`,
        kind,
        aPlayers: lineupFor(a.playerIds, kind, ordinal),
        bPlayers: lineupFor(b.playerIds, kind, ordinal),
        result: null,
      };
    });
  }
  return [];
}

/**
 * Adds what a match needs once both sides are known: the colour of side A for
 * chess-style scoring, and the rubbers/boards of a team tie.
 */
export function ensureLineups(matches: Match[], entries: Entry[], config: TournamentConfig): Match[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return matches.map((m) => {
    if (m.bye || !m.a || !m.b) return m;
    let next = m;
    if (config.scoring.kind === "outcome" && !next.aColour) {
      next = { ...next, aColour: defaultColour(next) };
    }
    if (config.teamTie.mode !== "direct" && !next.rubbers?.length) {
      const a = byId.get(m.a);
      const b = byId.get(m.b);
      if (a && b) next = { ...next, rubbers: buildRubbers(next, a, b, config) };
    }
    return next;
  });
}
