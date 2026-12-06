import { createContext, useContext } from "react";
import type { Entry, Match, Player, SportDef } from "../../engine/types.ts";
import type { TournamentView } from "../../platform/types.ts";

export interface TournamentCtx {
  t: TournamentView;
  sport: SportDef;
  entries: Map<string, Entry>;
  players: Map<string, Player>;
  /** Registration is open: right status and the deadline hasn't passed. */
  registrationOpen: boolean;
  entryName: (id: string | null | undefined, fallback?: string) => string;
  playerName: (id: string) => string;
  /** Show a server response (or a fresh load) in the page. */
  setView: (view: TournamentView) => void;
  /** Save a full new set of matches (diffs against the current one). */
  saveMatches: (matches: Match[]) => Promise<boolean>;
  /** Mark the tournament completed (league leader is champion). */
  finish: () => Promise<void>;
}

const Ctx = createContext<TournamentCtx | null>(null);
export const TournamentProvider = Ctx.Provider;

export function useTournamentCtx(): TournamentCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTournamentCtx outside a tournament page");
  return ctx;
}
