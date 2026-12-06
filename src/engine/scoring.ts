import type {
  Evaluation,
  Match,
  Scoring,
  SetsRule,
  SimpleResult,
  TournamentConfig,
} from "./types.ts";

const INCOMPLETE: Evaluation = {
  complete: false,
  error: null,
  winner: null,
  aUnits: 0,
  bUnits: 0,
  aPts: 0,
  bPts: 0,
  needsTiebreak: false,
};

const invalid = (error: string): Evaluation => ({ ...INCOMPLETE, error });

const isScore = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 0;

/** Games needed to win a best-of-N set match. */
export function gamesToWin(rule: SetsRule): number {
  return Math.ceil(rule.bestOf / 2);
}

/** Is `winner`-`loser` a legal final score for one game? */
export function isValidGame(winner: number, loser: number, rule: SetsRule): boolean {
  if (winner <= loser || loser < 0) return false;
  if (!rule.strict) return winner >= 1;
  const { pointsToWin: p, winBy, cap } = rule;
  if (cap !== undefined && winner === cap) return loser === cap - 1 || loser <= p - winBy;
  if (winner === p) return loser <= p - winBy;
  if (winner > p) return (cap === undefined || winner < cap) && loser === winner - winBy;
  return false;
}

export function describeGameRule(rule: SetsRule): string {
  if (!rule.strict) return `highest score wins each game (usually first to ${rule.pointsToWin})`;
  const cap = rule.cap ? `, capped at ${rule.cap}` : "";
  return `first to ${rule.pointsToWin}, win by ${rule.winBy}${cap}`;
}

function evaluateSets(games: [number, number][] | undefined, rule: SetsRule): Evaluation {
  if (!games || games.length === 0) return INCOMPLETE;
  const needed = gamesToWin(rule);
  let aGames = 0;
  let bGames = 0;
  let aPts = 0;
  let bPts = 0;
  for (let i = 0; i < games.length; i++) {
    const [x, y] = games[i];
    if (!isScore(x) || !isScore(y)) return invalid(`Game ${i + 1}: enter whole numbers.`);
    if (aGames >= needed || bGames >= needed) {
      return invalid(`The match was already decided before game ${i + 1}.`);
    }
    if (x === y) return invalid(`Game ${i + 1} can't end level.`);
    if (!isValidGame(Math.max(x, y), Math.min(x, y), rule)) {
      return invalid(`Game ${i + 1}: ${x}-${y} isn't a valid finish (${describeGameRule(rule)}).`);
    }
    if (x > y) aGames++;
    else bGames++;
    aPts += x;
    bPts += y;
  }
  if (aGames < needed && bGames < needed) {
    return { ...INCOMPLETE, aUnits: aGames, bUnits: bGames, aPts, bPts };
  }
  return {
    complete: true,
    error: null,
    winner: aGames > bGames ? "a" : "b",
    aUnits: aGames,
    bUnits: bGames,
    aPts,
    bPts,
    needsTiebreak: false,
  };
}

function forfeitEvaluation(forfeit: "a" | "b", scoring: Scoring): Evaluation {
  const win = scoring.kind === "sets" && scoring.sets ? gamesToWin(scoring.sets) : scoring.kind === "score" ? 3 : 1;
  return {
    complete: true,
    error: null,
    winner: forfeit === "a" ? "b" : "a",
    aUnits: forfeit === "a" ? 0 : win,
    bUnits: forfeit === "a" ? win : 0,
    aPts: 0,
    bPts: 0,
    needsTiebreak: false,
  };
}

/** Evaluates a single game/match result (also used for each rubber and board). */
export function evaluateSimple(result: SimpleResult | null | undefined, scoring: Scoring): Evaluation {
  if (!result) return INCOMPLETE;
  if (result.forfeit) return forfeitEvaluation(result.forfeit, scoring);
  switch (scoring.kind) {
    case "score": {
      const { scoreA, scoreB } = result;
      if (scoreA === undefined && scoreB === undefined) return INCOMPLETE;
      if (!isScore(scoreA) || !isScore(scoreB)) return invalid("Enter both scores as whole numbers.");
      if (scoreA === scoreB && !scoring.allowDraw) {
        return invalid(`Scores can't be level (${scoring.unit}); record who won after overtime.`);
      }
      return {
        complete: true,
        error: null,
        winner: scoreA === scoreB ? "draw" : scoreA > scoreB ? "a" : "b",
        aUnits: scoreA,
        bUnits: scoreB,
        aPts: 0,
        bPts: 0,
        needsTiebreak: false,
      };
    }
    case "sets":
      if (!scoring.sets) return invalid("This sport has no set rules.");
      return evaluateSets(result.games, scoring.sets);
    case "outcome": {
      const o = result.outcome;
      if (!o) return INCOMPLETE;
      if (o === "draw" && !scoring.allowDraw) return invalid("Draws aren't allowed.");
      return {
        complete: true,
        error: null,
        winner: o,
        aUnits: o === "a" ? 1 : o === "draw" ? 0.5 : 0,
        bUnits: o === "b" ? 1 : o === "draw" ? 0.5 : 0,
        aPts: 0,
        bPts: 0,
        needsTiebreak: false,
      };
    }
  }
}

function evaluateTeamTie(match: Match, config: TournamentConfig): Evaluation {
  const rubbers = match.rubbers ?? [];
  if (rubbers.length === 0) return INCOMPLETE;
  let aUnits = 0;
  let bUnits = 0;
  let aPts = 0;
  let bPts = 0;
  let decided = 0;
  for (const rubber of rubbers) {
    const e = evaluateSimple(rubber.result, config.scoring);
    if (e.error) return invalid(`${rubber.label}: ${e.error}`);
    if (!e.complete) continue;
    decided++;
    aPts += e.aPts;
    bPts += e.bPts;
    if (config.teamTie.mode === "boards") {
      aUnits += e.aUnits;
      bUnits += e.bUnits;
    } else {
      if (e.winner === "a") aUnits++;
      else if (e.winner === "b") bUnits++;
    }
  }
  const total = rubbers.length;
  let winner: Evaluation["winner"] = null;
  if (config.teamTie.mode === "boards") {
    if (decided === total) winner = aUnits > bUnits ? "a" : bUnits > aUnits ? "b" : "draw";
  } else {
    const needed = Math.floor(total / 2) + 1;
    if (aUnits >= needed) winner = "a";
    else if (bUnits >= needed) winner = "b";
    else if (decided === total) winner = "draw";
  }
  return {
    complete: winner !== null,
    error: null,
    winner,
    aUnits,
    bUnits,
    aPts,
    bPts,
    needsTiebreak: false,
  };
}

/**
 * The single source of truth for "what happened in this match".
 * `knockout` matches can't end level: a draw needs a recorded tiebreak winner.
 */
export function evaluateMatch(match: Match, config: TournamentConfig, knockout: boolean): Evaluation {
  if (match.bye) {
    return { ...INCOMPLETE, complete: true, winner: match.a ? "a" : "b" };
  }
  const forfeit = match.result?.forfeit;
  if (forfeit) {
    let win: number;
    if (config.teamTie.mode === "rubbers") {
      win = Math.floor((match.rubbers?.length ?? config.teamTie.rubbers.length) / 2) + 1;
    } else if (config.teamTie.mode === "boards") {
      win = match.rubbers?.length ?? config.teamTie.boards;
    } else {
      win = forfeitEvaluation(forfeit, config.scoring).aUnits || forfeitEvaluation(forfeit, config.scoring).bUnits;
    }
    return {
      ...INCOMPLETE,
      complete: true,
      winner: forfeit === "a" ? "b" : "a",
      aUnits: forfeit === "a" ? 0 : win,
      bUnits: forfeit === "b" ? 0 : win,
    };
  }
  const base = config.teamTie.mode === "direct" ? evaluateSimple(match.result, config.scoring) : evaluateTeamTie(match, config);
  if (!base.complete || base.error) return base;
  if (base.winner === "draw" && knockout) {
    const tb = match.result?.tiebreakWinner;
    if (!tb) return { ...base, complete: false, needsTiebreak: true };
    return { ...base, winner: tb, needsTiebreak: true };
  }
  return base;
}

/** Human readable score such as "3-1" or "11-7, 9-11, 11-8" for lists and cards. */
export function summariseResult(match: Match, config: TournamentConfig): string {
  if (match.bye) return "Bye";
  const result = match.result;
  if (result?.forfeit) return "Walkover";
  if (config.teamTie.mode !== "direct") {
    const e = evaluateMatch(match, config, false);
    const a = Number.isInteger(e.aUnits) ? e.aUnits : e.aUnits.toString().replace(".5", "½");
    const b = Number.isInteger(e.bUnits) ? e.bUnits : e.bUnits.toString().replace(".5", "½");
    return `${a} - ${b}`;
  }
  if (!result) return "";
  switch (config.scoring.kind) {
    case "score":
      return `${result.scoreA ?? 0} - ${result.scoreB ?? 0}`;
    case "sets":
      return (result.games ?? []).map(([a, b]) => `${a}-${b}`).join(", ");
    case "outcome":
      return result.outcome === "a" ? "1 - 0" : result.outcome === "b" ? "0 - 1" : "½ - ½";
  }
}
