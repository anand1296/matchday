import { buildGroupStage, qualifiersFromGroups } from "./groups.ts";
import { buildKnockout, dependentsOf, propagate } from "./knockout.ts";
import { ensureLineups } from "./lineups.ts";
import { loserOf, matchesInStage, stagesOf, stageTitle } from "./matches.ts";
import { roundRobin } from "./roundRobin.ts";
import { evaluateMatch } from "./scoring.ts";
import { assignSeeds } from "./seeding.ts";
import { computeStandings } from "./standings.ts";
import { effectiveSwissRounds, pairSwissRound } from "./swiss.ts";
import type {
  Entry,
  Match,
  MatchResult,
  Player,
  Rubber,
  StandingRow,
  TournamentConfig,
} from "./types.ts";
import { rngFromString } from "./util.ts";

/* ------------------------------------------------------------------ helpers */

/** Players one entry may hold under this configuration. */
export function maxPlayersPerEntry(config: TournamentConfig): number {
  if (config.kind === "single") return 1;
  if (config.kind === "double") return 2;
  return config.teamSize;
}

export function minPlayersPerEntry(config: TournamentConfig): number {
  if (config.kind === "single") return 1;
  if (config.kind === "double") return 2;
  if (config.teamTie.mode === "boards") return config.teamTie.boards;
  if (config.teamTie.mode === "rubbers") return Math.min(config.teamSize, config.teamTie.rubbers.includes("doubles") ? 2 : 1);
  return Math.min(config.teamSize, 2);
}

export function usesColours(config: TournamentConfig): boolean {
  return config.scoring.kind === "outcome";
}

/** Plugs knockout slots, lineups and colours after any change to the matches. */
export function finalize(matches: Match[], entries: Entry[], config: TournamentConfig): Match[] {
  return ensureLineups(propagate(matches), entries, config);
}

const seedMap = (entries: Entry[]) => Object.fromEntries(entries.map((e) => [e.id, e.seed]));
const orderedIds = (entries: Entry[]) =>
  [...entries].sort((x, y) => (x.seed ?? 1e9) - (y.seed ?? 1e9)).map((e) => e.id);

/* ---------------------------------------------------------------- readiness */

export function drawReadiness(config: TournamentConfig, entries: Entry[], players: Player[]): string[] {
  const problems: string[] = [];
  if (entries.length < 2) problems.push("At least 2 participants are needed to draw a tournament.");
  const placed = new Set(entries.flatMap((e) => e.playerIds));
  const loose = players.filter((p) => !placed.has(p.id));
  if (loose.length) {
    const label = config.kind === "double" ? "pairs" : "teams";
    problems.push(`${loose.length} player${loose.length > 1 ? "s are" : " is"} not in any ${config.kind === "team" ? "team" : "pair"} yet. Use auto-balance or move them into ${label}.`);
  }
  const min = minPlayersPerEntry(config);
  const max = maxPlayersPerEntry(config);
  for (const e of entries) {
    if (e.playerIds.length < min) problems.push(`${e.name} needs at least ${min} player${min > 1 ? "s" : ""}.`);
    if (e.playerIds.length > max) problems.push(`${e.name} has more than ${max} players.`);
  }
  if (config.format === "groups_knockout") {
    if (entries.length < config.groups.count * 2) problems.push(`Groups need at least 2 participants each (${config.groups.count * 2} total).`);
    if (config.groups.advance < 1) problems.push("Choose how many advance from each group.");
  }
  if (config.format === "swiss" && entries.length < 3) problems.push("A Swiss event needs at least 3 participants.");
  return problems;
}

/* --------------------------------------------------------------------- draw */

export function generateDraw(
  config: TournamentConfig,
  entries: Entry[],
  players: Player[],
  seedKey: string,
): { entries: Entry[]; matches: Match[] } {
  const rng = rngFromString(seedKey);
  let seeded = assignSeeds(entries, players, config.seeding, rng);
  const ids = seeded.map((e) => e.id);
  let matches: Match[] = [];
  switch (config.format) {
    case "league":
      matches = roundRobin(ids, { legs: config.legs, stage: "league" });
      break;
    case "knockout":
      matches = buildKnockout(ids, { thirdPlace: config.thirdPlace });
      break;
    case "swiss":
      matches = pairSwissRound({ ids, matches: [], round: 1, config, colours: usesColours(config) });
      break;
    case "groups_knockout": {
      const stage = buildGroupStage(ids, config.groups.count, config.groups.legs);
      matches = stage.matches;
      const groupOf = new Map(stage.groups.flatMap((g) => g.ids.map((id) => [id, g.label] as const)));
      seeded = seeded.map((e) => ({ ...e, group: groupOf.get(e.id) ?? null }));
      break;
    }
  }
  return { entries: seeded, matches: finalize(matches, seeded, config) };
}

/* ------------------------------------------------------------------- result */

export type Outcome = { ok: true; matches: Match[]; changed: Match[] } | { ok: false; error: string };

export interface ResultInput {
  result?: MatchResult | null;
  rubbers?: Rubber[];
}

function diff(before: Match[], after: Match[]): Match[] {
  const old = new Map(before.map((m) => [m.id, JSON.stringify(m)]));
  return after.filter((m) => old.get(m.id) !== JSON.stringify(m));
}

/** Can the result of this match still be changed? */
export function editBlocker(match: Match, matches: Match[]): string | null {
  if (match.bye) return "Byes can't be scored.";
  if (!match.a || !match.b) return "Both sides must be known before scoring.";
  const done = dependentsOf(match.id, matches).find((m) => m.status === "completed");
  if (done) return "A later match already depends on this result. Clear it first.";
  if (match.stage === "swiss" && matches.some((m) => m.stage === "swiss" && m.round > match.round)) {
    return "The next round is already paired. Remove it to change this round.";
  }
  const hasKnockout = matches.some((m) => m.stage === "knockout");
  if (hasKnockout && match.stage !== "knockout") return "The knockout stage has been drawn; league results are locked.";
  return null;
}

export function submitResult(
  matches: Match[],
  entries: Entry[],
  config: TournamentConfig,
  matchId: string,
  input: ResultInput,
): Outcome {
  const match = matches.find((m) => m.id === matchId);
  if (!match) return { ok: false, error: "Match not found." };
  const blocker = editBlocker(match, matches);
  if (blocker) return { ok: false, error: blocker };

  const candidate: Match = {
    ...match,
    result: input.result === undefined ? match.result : input.result,
    rubbers: input.rubbers ?? match.rubbers,
  };
  const knockout = match.stage === "knockout";
  const e = evaluateMatch(candidate, config, knockout);
  if (e.error) return { ok: false, error: e.error };
  const winnerId = e.winner === "a" ? candidate.a : e.winner === "b" ? candidate.b : null;
  const updated: Match = { ...candidate, status: e.complete ? "completed" : "scheduled", winner: e.complete ? winnerId : null };
  const next = finalize(
    matches.map((m) => (m.id === matchId ? updated : m)),
    entries,
    config,
  );
  return { ok: true, matches: next, changed: diff(matches, next) };
}

/** Clears a result and sends the match back to "scheduled". */
export function clearResult(matches: Match[], entries: Entry[], config: TournamentConfig, matchId: string): Outcome {
  const match = matches.find((m) => m.id === matchId);
  if (!match) return { ok: false, error: "Match not found." };
  const blocker = editBlocker(match, matches);
  if (blocker) return { ok: false, error: blocker };
  const rubbers = match.rubbers?.map((r) => ({ ...r, result: null }));
  const reset: Match = { ...match, result: null, rubbers, status: "scheduled", winner: null };
  const next = finalize(matches.map((m) => (m.id === matchId ? reset : m)), entries, config);
  return { ok: true, matches: next, changed: diff(matches, next) };
}

/* ------------------------------------------------------------------ tables */

export interface StageTable {
  stage: string;
  title: string;
  rows: StandingRow[];
}

export function stageTables(config: TournamentConfig, entries: Entry[], matches: Match[]): StageTable[] {
  const seeds = seedMap(entries);
  return stagesOf(matches)
    .filter((s) => s !== "knockout")
    .map((stage) => {
      const stageMatches = matchesInStage(matches, stage);
      const ids = stage.startsWith("group:")
        ? orderedIds(entries.filter((e) => e.group === stage.slice(6)))
        : orderedIds(entries);
      return {
        stage,
        title: stageTitle(stage),
        rows: computeStandings(ids, stageMatches, config, {
          rankBy: stage === "swiss" ? "buchholz" : "h2h",
          seeds,
        }),
      };
    });
}

/* ----------------------------------------------------------------- progress */

export type NextAction =
  | { type: "swiss_round"; round: number }
  | { type: "league_choice"; maxQualifiers: number; suggested: "champion" | "extra_round" | "knockout"; qualifiers: number }
  | { type: "groups_to_knockout"; advance: number; maxAdvance: number };

export interface Progress {
  phase: "registration" | "league" | "groups" | "swiss" | "knockout" | "completed";
  label: string;
  /** The current stage has finished and the admin must pick what comes next. */
  stageComplete: boolean;
  actions: NextAction[];
  champion: string | null;
  podium: (string | null)[];
}

const allDone = (matches: Match[]) => matches.length > 0 && matches.every((m) => m.status === "completed");

export function computeProgress(config: TournamentConfig, entries: Entry[], matches: Match[]): Progress {
  const base: Progress = { phase: "registration", label: "Registration open", stageComplete: false, actions: [], champion: null, podium: [] };
  if (matches.length === 0) return base;
  const ko = matchesInStage(matches, "knockout");
  if (ko.length) {
    const maxRound = Math.max(...ko.map((m) => m.round));
    const final = ko.find((m) => m.round === maxRound && m.roundLabel === "Final") ?? ko.find((m) => m.round === maxRound && m.index === 0)!;
    const third = ko.find((m) => m.roundLabel === "Third place");
    if (final.status === "completed" && (!third || third.status === "completed")) {
      return { ...base, phase: "completed", label: "Completed", stageComplete: true, champion: final.winner, podium: [final.winner, loserOf(final), third?.winner ?? null] };
    }
    const open = ko.find((m) => m.status !== "completed" && !m.bye);
    return { ...base, phase: "knockout", label: open ? open.roundLabel : "Knockout" };
  }
  const tables = stageTables(config, entries, matches);
  const champion = (t: StageTable | undefined) => t?.rows[0]?.entryId ?? null;

  if (config.format === "league") {
    const league = matchesInStage(matches, "league");
    if (!allDone(league)) {
      const round = league.find((m) => m.status !== "completed")?.round ?? 1;
      return { ...base, phase: "league", label: `League · round ${round}` };
    }
    const top = tables[0]?.rows ?? [];
    const mode = config.afterLeague.mode;
    if (mode === "champion") {
      return { ...base, phase: "completed", label: "Completed", stageComplete: true, champion: champion(tables[0]), podium: top.slice(0, 3).map((r) => r.entryId) };
    }
    return {
      ...base,
      phase: "league",
      label: "League complete",
      stageComplete: true,
      champion: null,
      actions: [{ type: "league_choice", maxQualifiers: top.length, suggested: mode === "ask" ? "knockout" : mode, qualifiers: Math.min(config.afterLeague.qualifiers, top.length) }],
    };
  }

  if (config.format === "groups_knockout") {
    const groupMatches = matches.filter((m) => m.stage.startsWith("group:"));
    if (!allDone(groupMatches)) return { ...base, phase: "groups", label: "Group stage" };
    const maxAdvance = Math.min(...tables.map((t) => t.rows.length));
    return {
      ...base,
      phase: "groups",
      label: "Group stage complete",
      stageComplete: true,
      actions: [{ type: "groups_to_knockout", advance: Math.min(config.groups.advance, maxAdvance), maxAdvance }],
    };
  }

  if (config.format === "swiss") {
    const swiss = matchesInStage(matches, "swiss");
    const last = Math.max(...swiss.map((m) => m.round));
    const total = effectiveSwissRounds(config, entries.length);
    const current = swiss.filter((m) => m.round === last);
    if (!allDone(current)) return { ...base, phase: "swiss", label: `Round ${last} of ${total}` };
    if (last < total) {
      return { ...base, phase: "swiss", label: `Round ${last} complete`, stageComplete: true, actions: [{ type: "swiss_round", round: last + 1 }] };
    }
    const top = tables[0]?.rows ?? [];
    return { ...base, phase: "completed", label: "Completed", stageComplete: true, champion: champion(tables[0]), podium: top.slice(0, 3).map((r) => r.entryId) };
  }
  return base;
}

/* ------------------------------------------------------------ stage changes */

export type Advance = { ok: true; matches: Match[] } | { ok: false; error: string };

export function addSwissRound(matches: Match[], entries: Entry[], config: TournamentConfig): Advance {
  const swiss = matchesInStage(matches, "swiss");
  const last = Math.max(0, ...swiss.map((m) => m.round));
  if (!allDone(swiss.filter((m) => m.round === last))) return { ok: false, error: "Finish every game in the current round first." };
  if (last >= effectiveSwissRounds(config, entries.length)) return { ok: false, error: "All Swiss rounds have been played." };
  const created = pairSwissRound({ ids: orderedIds(entries), matches: swiss, round: last + 1, config, colours: usesColours(config) });
  return { ok: true, matches: finalize([...matches, ...created], entries, config) };
}

/** Removes the newest Swiss round so it can be paired again (only if nothing is scored in it). */
export function removeLastSwissRound(matches: Match[]): Advance {
  const swiss = matchesInStage(matches, "swiss");
  const last = Math.max(0, ...swiss.map((m) => m.round));
  if (last <= 1) return { ok: false, error: "Round 1 comes from the draw and can't be removed." };
  const round = swiss.filter((m) => m.round === last);
  if (round.some((m) => !m.bye && (m.status === "completed" || m.result))) {
    return { ok: false, error: "Clear the results of that round first." };
  }
  return { ok: true, matches: matches.filter((m) => !(m.stage === "swiss" && m.round === last)) };
}

export function leagueStandings(config: TournamentConfig, entries: Entry[], matches: Match[]): StandingRow[] {
  return stageTables(config, entries, matches).find((t) => t.stage === "league")?.rows ?? [];
}

export function addExtraLeagueRound(
  matches: Match[],
  entries: Entry[],
  config: TournamentConfig,
  topN?: number,
): Advance {
  const league = matchesInStage(matches, "league");
  if (!allDone(league)) return { ok: false, error: "Finish the league round first." };
  const rows = leagueStandings(config, entries, matches);
  const take = Math.min(topN ?? rows.length, rows.length);
  if (take < 2) return { ok: false, error: "An extra round needs at least 2 participants." };
  const startRound = Math.max(...league.map((m) => m.round)) + 1;
  const ids = rows.slice(0, take).map((r) => r.entryId);
  const created = roundRobin(ids, { legs: 1, stage: "league", startRound });
  return { ok: true, matches: finalize([...matches, ...created], entries, config) };
}

export function advanceLeagueToKnockout(
  matches: Match[],
  entries: Entry[],
  config: TournamentConfig,
  qualifiers: number,
): Advance {
  const league = matchesInStage(matches, "league");
  if (!allDone(league)) return { ok: false, error: "Finish the league round first." };
  const rows = leagueStandings(config, entries, matches);
  if (qualifiers < 2 || qualifiers > rows.length) return { ok: false, error: `Choose between 2 and ${rows.length} qualifiers.` };
  const seeded = rows.slice(0, qualifiers).map((r) => r.entryId);
  const ko = buildKnockout(seeded, { thirdPlace: config.thirdPlace });
  return { ok: true, matches: finalize([...matches, ...ko], entries, config) };
}

export function advanceGroupsToKnockout(
  matches: Match[],
  entries: Entry[],
  config: TournamentConfig,
  advance: number,
): Advance {
  const groupMatches = matches.filter((m) => m.stage.startsWith("group:"));
  if (!allDone(groupMatches)) return { ok: false, error: "Finish every group match first." };
  const tables = stageTables(config, entries, matches).filter((t) => t.stage.startsWith("group:"));
  const maxAdvance = Math.min(...tables.map((t) => t.rows.length));
  if (advance < 1 || advance > maxAdvance) return { ok: false, error: `Choose between 1 and ${maxAdvance} per group.` };
  const seeded = qualifiersFromGroups(
    tables.map((t) => ({ label: t.stage.slice(6), rows: t.rows })),
    advance,
  );
  if (seeded.length < 2) return { ok: false, error: "At least 2 qualifiers are needed." };
  const ko = buildKnockout(seeded, { thirdPlace: config.thirdPlace });
  return { ok: true, matches: finalize([...matches, ...ko], entries, config) };
}
