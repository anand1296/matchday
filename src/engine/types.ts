/**
 * Matchday engine types.
 *
 * Everything in `src/engine` is pure TypeScript: no React, no DOM, no network.
 * It runs identically in the browser (local mode), in Node tests and, through the
 * data it produces, in the Go API (which only persists and authorises).
 */

export type ParticipantKind = "single" | "double" | "team";
export type FormatKind = "league" | "knockout" | "swiss" | "groups_knockout";
export type ScoringKind = "score" | "sets" | "outcome";
export type TeamMode = "direct" | "rubbers" | "boards";
export type RubberKind = "singles" | "doubles";
export type Side = "a" | "b";
export type Colour = "white" | "black";
export type Seeding = "none" | "rating" | "manual";

/* ------------------------------------------------------------------ sports */

export interface SetsRule {
  bestOf: number;
  pointsToWin: number;
  winBy: number;
  /** Hard cap, e.g. badminton 30 (30-29 wins). */
  cap?: number;
  /** When false, any game with a higher score wins (carrom: games end by boards or points). */
  strict: boolean;
}

export interface Scoring {
  kind: ScoringKind;
  /** A level score is a valid league result (football, chess) or not (basketball). */
  allowDraw: boolean;
  /** Label for the scored unit: goals, points, games, runs. */
  unit: string;
  sets?: SetsRule;
}

export interface PointsTable {
  win: number;
  draw: number;
  loss: number;
}

export interface SkillDef {
  id: string;
  name: string;
}

export interface SpecializationDef {
  id: string;
  name: string;
  description: string;
  primarySkills: string[];
}

export interface RuleSection {
  title: string;
  items: string[];
}

export interface TeamPreset {
  id: string;
  name: string;
  description: string;
  rubbers: RubberKind[];
}

export interface SportDef {
  id: string;
  name: string;
  emoji: string;
  tagline: string;
  description: string;
  /** Built-in sports ship with Matchday; custom sports are created by users. */
  builtin?: boolean;
  createdBy?: string | null;
  participantKinds: ParticipantKind[];
  teamSize: { min: number; max: number; default: number };
  teamMode: TeamMode;
  boards?: number;
  formats: FormatKind[];
  scoring: Scoring;
  points: PointsTable;
  /** Points table for team ties when it differs from the individual one (chess match points). */
  teamPoints?: PointsTable;
  knockoutTiebreak: string;
  ratingLabel: string;
  skills: SkillDef[];
  specializations: SpecializationDef[];
  teamPresets?: TeamPreset[];
  rules: RuleSection[];
}

/* ------------------------------------------------------------- tournaments */

export type TeamTie =
  | { mode: "direct" }
  | { mode: "rubbers"; rubbers: RubberKind[] }
  | { mode: "boards"; boards: number };

export interface AfterLeague {
  /** What happens when a single-group league finishes. */
  mode: "champion" | "extra_round" | "knockout" | "ask";
  /** Teams that go through when `mode` is knockout. */
  qualifiers: number;
}

export interface TournamentConfig {
  kind: ParticipantKind;
  /** Largest roster allowed in one team (and 2 for doubles, 1 for singles). */
  teamSize: number;
  teamTie: TeamTie;
  format: FormatKind;
  /** Times each entry meets every other one in a single-group league (1-4). */
  legs: number;
  groups: { count: number; legs: number; advance: number };
  afterLeague: AfterLeague;
  thirdPlace: boolean;
  swissRounds: number;
  seeding: Seeding;
  scoring: Scoring;
  points: PointsTable;
}

export interface Player {
  id: string;
  userId: string | null;
  username: string | null;
  name: string;
  rating: number | null;
  /** Role for sports that have them (cricket: batsman, bowler, all-rounder, wicket-keeper). */
  specialization?: string | null;
  /** Per-skill ratings for sports that have them (cricket: batting, bowling), 1-10. */
  skills?: Record<string, number> | null;
  joinedAt: string;
}

export interface Entry {
  id: string;
  name: string;
  playerIds: string[];
  seed: number | null;
  group: string | null;
}

/* ----------------------------------------------------------------- matches */

export interface SimpleResult {
  scoreA?: number;
  scoreB?: number;
  /** Game scores for set-based sports, one [a, b] pair per game. */
  games?: [number, number][];
  outcome?: Side | "draw";
  /** The side that did not turn up: the other side is awarded the win. */
  forfeit?: Side;
}

export interface MatchResult extends SimpleResult {
  /** Winner of a deciding tiebreak (penalties, overtime, Armageddon, super over). */
  tiebreakWinner?: Side;
}

export interface Rubber {
  id: string;
  label: string;
  kind: RubberKind | "board";
  aPlayers: string[];
  bPlayers: string[];
  /** Colour of side A on this board (chess). */
  aColour?: Colour;
  result: SimpleResult | null;
}

export type MatchStatus = "scheduled" | "completed";

export interface Match {
  id: string;
  stage: string;
  round: number;
  roundLabel: string;
  index: number;
  a: string | null;
  b: string | null;
  /** Knockout dependencies such as "W:ko-r1-m0" or "L:ko-r2-m0". */
  aFrom?: string | null;
  bFrom?: string | null;
  bye: boolean;
  /** Colour of side A on board one (chess). */
  aColour?: Colour;
  rubbers?: Rubber[];
  result: MatchResult | null;
  status: MatchStatus;
  /** Winning entry id, or null for a draw / not decided. */
  winner: string | null;
}

export interface Evaluation {
  complete: boolean;
  error: string | null;
  winner: Side | "draw" | null;
  aUnits: number;
  bUnits: number;
  /** Secondary tiebreak points: total rally points in set-based sports. */
  aPts: number;
  bPts: number;
  needsTiebreak: boolean;
}

/* --------------------------------------------------------------- standings */

export interface StandingRow {
  entryId: string;
  rank: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  pf: number;
  pa: number;
  points: number;
  buchholz: number;
  byes: number;
}

export type RankBy = "h2h" | "buchholz";

/** The data a tournament page needs, as stored by either API implementation. */
export interface TournamentDoc {
  id: string;
  name: string;
  sportId: string;
  ownerId: string;
  admins: { userId: string; username: string }[];
  status: "registration" | "live" | "completed";
  config: TournamentConfig;
  registrationDeadline: string;
  maxEntries: number | null;
  description: string;
  /** When play starts and ends (ISO, UTC); either may be unset. */
  startsAt: string | null;
  endsAt: string | null;
  /** Where it's played, free text. */
  venue: string;
  createdAt: string;
  revision: number;
  players: Player[];
  entries: Entry[];
  matches: Match[];
}
