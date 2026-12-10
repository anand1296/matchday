/** Where a tournament is in its life, from the organiser's and from a player's point of view. */
import { computeProgress, drawReadiness } from "../../engine/lifecycle.ts";
import { unassignedPlayers } from "../../engine/roster.ts";
import type { Entry, Match, Player } from "../../engine/types.ts";
import type { TournamentView } from "../../platform/types.ts";

export type StepId = "invite" | "group" | "draw" | "play" | "share";

export interface Step {
  id: StepId;
  title: string;
  state: "done" | "current" | "todo";
  detail: string;
}

const unitOf = (kind: TournamentView["config"]["kind"]) => (kind === "double" ? "pair" : kind === "team" ? "team" : "player");
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Matches that are actually played (not byes). */
const playable = (matches: Match[]) => matches.filter((m) => !m.bye);

/**
 * The organiser's checklist: invite, (pair or team up), draw, play, share. Exactly one step is
 * "current" until the tournament is over.
 */
export function organiserSteps(t: TournamentView): Step[] {
  const kind = t.config.kind;
  const unit = unitOf(kind);
  const pool = unassignedPlayers(t.players, t.entries);
  const drawn = t.status !== "registration";
  const finished = t.status === "completed";
  const problems = drawReadiness(t.config, t.entries, t.players);
  const games = playable(t.matches);
  const played = games.filter((m) => m.status === "completed").length;

  const steps: Omit<Step, "state">[] = [
    {
      id: "invite",
      title: "Invite players",
      detail: t.players.length === 0 ? "Nobody has joined yet. Share the link, or add people yourself on the Players tab." : `${plural(t.players.length, "player")} so far.`,
    },
  ];
  if (kind !== "single") {
    steps.push({
      id: "group",
      title: kind === "double" ? "Make the pairs" : "Make the teams",
      detail: pool.length
        ? `${plural(pool.length, "player")} ${pool.length === 1 ? "is" : "are"} waiting for a ${unit}. Auto-pair them, or pair by hand on the Players tab.`
        : t.entries.length
          ? `${plural(t.entries.length, unit)} ready.`
          : `Players who join without a ${unit} wait here for you to place them.`,
    });
  }
  steps.push({
    id: "draw",
    title: "Close registration and draw",
    detail: drawn ? "Done. The fixtures are out." : problems.length ? problems[0] : "Ready when you are. Drawing closes registration and makes the fixtures.",
  });
  steps.push({
    id: "play",
    title: "Enter results",
    detail: drawn ? `${played} of ${games.length} matches played.` : "Score each match as it finishes; standings update by themselves.",
  });
  steps.push({ id: "share", title: "Share the results", detail: finished ? "It's over. Send everyone the final standings." : "When the last match is in." });

  const done = (id: StepId): boolean => {
    if (finished) return id !== "share";
    if (drawn) return id === "invite" || id === "group" || id === "draw";
    if (id === "invite") return t.players.length >= 2;
    if (id === "group") return pool.length === 0 && t.entries.length >= 1;
    return false;
  };
  const current = steps.findIndex((s) => !done(s.id));
  return steps.map((s, i) => ({ ...s, state: done(s.id) ? "done" : i === current ? "current" : "todo" }));
}

export type MyStatus =
  | { kind: "out" }
  | { kind: "solo"; entry: Entry }
  | { kind: "waiting" }
  | { kind: "needsPartner"; entry: Entry; spaces: number }
  | { kind: "grouped"; entry: Entry; partners: Player[] };

/** Where the signed-in viewer stands: not in, waiting to be placed, in a pair/team that needs more, or set. */
export function myStatus(t: TournamentView): MyStatus {
  const me = t.viewer.playerId;
  if (!me) return { kind: "out" };
  const entry = t.entries.find((e) => e.playerIds.includes(me));
  if (!entry) return { kind: "waiting" };
  if (t.config.kind === "single") return { kind: "solo", entry };
  const partners = entry.playerIds.filter((id) => id !== me).map((id) => t.players.find((p) => p.id === id)!).filter(Boolean);
  const size = t.config.kind === "double" ? 2 : t.config.teamSize;
  // Teams can play short-handed, so only an empty partner list counts as "needs a partner" there.
  const spaces = size - entry.playerIds.length;
  if (t.config.kind === "double" ? spaces > 0 : partners.length === 0) return { kind: "needsPartner", entry, spaces };
  return { kind: "grouped", entry, partners };
}

export interface MyMatches {
  entryId: string;
  /** The next match to play (both sides known), if any. */
  next: Match | null;
  /** A match whose opponent depends on other results. */
  pending: Match | null;
  won: number;
  lost: number;
  drawn: number;
  /** Everything of theirs is played and nothing else is scheduled for them. */
  finished: boolean;
}

/** The viewer's matches after the draw: what's next and how it's gone. */
export function myMatches(t: TournamentView): MyMatches | null {
  const me = t.viewer.playerId;
  if (!me || t.status === "registration") return null;
  const entry = t.entries.find((e) => e.playerIds.includes(me));
  if (!entry) return null;
  const mine = playable(t.matches).filter((m) => m.a === entry.id || m.b === entry.id);
  const done = mine.filter((m) => m.status === "completed");
  const open = mine.filter((m) => m.status !== "completed");
  const order = (x: Match, y: Match) => x.round - y.round || x.index - y.index;
  const next = open.filter((m) => m.a && m.b).sort(order)[0] ?? null;
  const pending = next ? null : (open.sort(order)[0] ?? null);
  const progress = computeProgress(t.config, t.entries, t.matches);
  return {
    entryId: entry.id,
    next,
    pending,
    won: done.filter((m) => m.winner === entry.id).length,
    lost: done.filter((m) => m.winner && m.winner !== entry.id).length,
    drawn: done.filter((m) => !m.winner).length,
    finished: !next && !pending && (t.status === "completed" || progress.stageComplete || done.length > 0),
  };
}
