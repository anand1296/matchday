import { describeGameRule } from "./scoring.ts";
import type { FormatKind, ParticipantKind, Scoring, SportDef, TeamTie, TournamentConfig } from "./types.ts";

/** A sensible starting configuration for a sport and participant kind. */
export function defaultConfigFor(sport: SportDef, kind: ParticipantKind): TournamentConfig {
  const teamSize = kind === "single" ? 1 : kind === "double" ? 2 : sport.teamSize.default;
  let teamTie: TeamTie = { mode: "direct" };
  if (kind === "team") {
    if (sport.teamMode === "rubbers") {
      const preset = sport.teamPresets?.[0];
      teamTie = { mode: "rubbers", rubbers: preset?.rubbers ?? ["singles", "singles", "doubles"] };
    } else if (sport.teamMode === "boards") {
      teamTie = { mode: "boards", boards: sport.boards ?? 4 };
    }
  }
  const points = kind === "team" && sport.teamPoints ? sport.teamPoints : sport.points;
  const format: FormatKind = sport.formats[0];
  return {
    kind,
    teamSize,
    teamTie,
    format,
    legs: 1,
    groups: { count: 2, legs: 1, advance: 2 },
    afterLeague: { mode: "ask", qualifiers: 4 },
    thirdPlace: false,
    swissRounds: 0,
    seeding: "rating",
    scoring: sport.scoring,
    points: { ...points },
  };
}

/** Problems that would make the configuration unplayable (empty list = fine). */
export function configProblems(config: TournamentConfig, sport: SportDef): string[] {
  const problems: string[] = [];
  if (!sport.participantKinds.includes(config.kind)) problems.push(`${sport.name} can't be played as ${config.kind}.`);
  if (!sport.formats.includes(config.format)) problems.push(`${sport.name} doesn't support that format.`);
  if (config.kind === "team") {
    if (config.teamSize < 2 || config.teamSize > sport.teamSize.max) problems.push(`Team size must be between 2 and ${sport.teamSize.max}.`);
    if (config.teamTie.mode === "rubbers") {
      const n = config.teamTie.rubbers.length;
      if (n < 1 || n > 5) problems.push("A team tie needs between 1 and 5 rubbers.");
      if (config.teamTie.rubbers.includes("doubles") && config.teamSize < 2) problems.push("Doubles rubbers need teams of at least 2.");
    }
  }
  if (config.legs < 1 || config.legs > 4) problems.push("Legs must be between 1 and 4.");
  if (config.format === "groups_knockout" && (config.groups.count < 2 || config.groups.count > 8)) problems.push("Use between 2 and 8 groups.");
  if (config.points.win < config.points.draw) problems.push("A win should be worth at least as much as a draw.");
  return problems;
}

export function describeFormat(config: TournamentConfig): string {
  switch (config.format) {
    case "league":
      return config.legs === 1 ? "League (everyone plays everyone once)" : `League (${config.legs} rounds, everyone meets ${config.legs}×)`;
    case "knockout":
      return "Knockout (single elimination)";
    case "swiss":
      return config.swissRounds ? `Swiss (${config.swissRounds} rounds)` : "Swiss";
    case "groups_knockout":
      return `${config.groups.count} groups, then knockout`;
  }
}

export function describeTeamTie(config: TournamentConfig): string {
  const tie = config.teamTie;
  if (tie.mode === "rubbers") {
    const s = tie.rubbers.filter((r) => r === "singles").length;
    const d = tie.rubbers.length - s;
    return `${s} singles + ${d} doubles (first to ${Math.floor(tie.rubbers.length / 2) + 1})`;
  }
  if (tie.mode === "boards") return `${tie.boards} boards, colours alternate`;
  return "";
}

export function describeScoring(scoring: Scoring): string {
  switch (scoring.kind) {
    case "score":
      return `Higher ${scoring.unit} total wins${scoring.allowDraw ? "; draws allowed in leagues" : "; no draws"}`;
    case "sets":
      return scoring.sets ? `Best of ${scoring.sets.bestOf} games, ${describeGameRule(scoring.sets)}` : "Games";
    case "outcome":
      return "Win, draw or loss (1, ½, 0)";
  }
}

export const FORMAT_INFO: Record<FormatKind, { name: string; emoji: string; blurb: string }> = {
  league: { name: "League", emoji: "📋", blurb: "Everyone plays everyone. Table decides the winner, with an optional knockout or extra round after." },
  knockout: { name: "Knockout", emoji: "🪜", blurb: "Lose and you're out. Seeded brackets with byes, semi-finals, final and optional third-place match." },
  swiss: { name: "Swiss", emoji: "🔀", blurb: "A fixed number of rounds; each round pairs players on similar scores. Nobody is eliminated." },
  groups_knockout: { name: "Groups + knockout", emoji: "🏟️", blurb: "Group leagues first, then the best from each group meet in a knockout bracket." },
};
