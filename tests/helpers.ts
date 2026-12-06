import { readFileSync } from "node:fs";
import { defaultConfigFor } from "../src/engine/config.ts";
import type { Entry, ParticipantKind, Player, SportDef, TournamentConfig } from "../src/engine/types.ts";

export const SPORTS: SportDef[] = JSON.parse(
  readFileSync(new URL("../catalog/sports.json", import.meta.url), "utf8"),
);

export function sport(id: string): SportDef {
  const found = SPORTS.find((s) => s.id === id);
  if (!found) throw new Error(`no sport ${id}`);
  return found;
}

export function config(id: string, kind: ParticipantKind, patch: Partial<TournamentConfig> = {}): TournamentConfig {
  return { ...defaultConfigFor(sport(id), kind), ...patch };
}

export function makePlayers(n: number, perEntry = 1): { players: Player[]; entries: Entry[] } {
  const players: Player[] = Array.from({ length: n * perEntry }, (_, i) => ({
    id: `p${i + 1}`,
    userId: null,
    username: null,
    name: `Player ${i + 1}`,
    rating: (i % 10) + 1,
    joinedAt: "2026-01-01T00:00:00Z",
  }));
  const entries: Entry[] = Array.from({ length: n }, (_, e) => ({
    id: `e${e + 1}`,
    name: `Entry ${e + 1}`,
    playerIds: players.slice(e * perEntry, (e + 1) * perEntry).map((p) => p.id),
    seed: null,
    group: null,
  }));
  return { players, entries };
}
