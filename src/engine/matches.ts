import type { Match } from "./types.ts";

type NewMatch = Pick<Match, "id" | "stage" | "round" | "index"> & Partial<Match>;

/** Creates a scheduled match with sensible defaults. */
export function newMatch(p: NewMatch): Match {
  return {
    roundLabel: `Round ${p.round}`,
    a: null,
    b: null,
    aFrom: null,
    bFrom: null,
    bye: false,
    result: null,
    status: "scheduled",
    winner: null,
    ...p,
  };
}

export function loserOf(match: Match): string | null {
  if (match.status !== "completed" || match.bye || !match.winner) return null;
  return match.winner === match.a ? match.b : match.a;
}

export function isKnockoutStage(stage: string): boolean {
  return stage === "knockout";
}

export function matchesInStage(matches: Match[], stage: string): Match[] {
  return matches.filter((m) => m.stage === stage);
}

/** Stage names in display order: groups/league/swiss first, knockout last. */
export function stagesOf(matches: Match[]): string[] {
  const seen: string[] = [];
  for (const m of matches) if (!seen.includes(m.stage)) seen.push(m.stage);
  const rank = (s: string) => (s === "knockout" ? 2 : s.startsWith("group:") ? 0 : 1);
  return seen.sort((x, y) => rank(x) - rank(y) || x.localeCompare(y));
}

export function stageTitle(stage: string): string {
  if (stage === "league") return "League";
  if (stage === "swiss") return "Swiss";
  if (stage === "knockout") return "Knockout";
  if (stage.startsWith("group:")) return `Group ${stage.slice(6)}`;
  return stage;
}
