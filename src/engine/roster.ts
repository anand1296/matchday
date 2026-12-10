import { balancePairs, balanceTeams, type BalanceOptions } from "./balance.ts";
import { maxPlayersPerEntry } from "./lifecycle.ts";
import type { Entry, Player, TournamentConfig } from "./types.ts";
import type { Rng } from "./util.ts";

const TEAM_NAMES = [
  "Falcons", "Strikers", "Comets", "Titans", "Vipers", "Rockets", "Wolves", "Mavericks",
  "Phoenix", "Blazers", "Thunder", "Hawks", "Pirates", "Ninjas", "Dragons", "Sharks",
];

export function pairName(players: Player[]): string {
  return players.map((p) => p.name).join(" / ");
}

export function entryFor(config: TournamentConfig, id: string, players: Player[], name?: string): Entry {
  return {
    id,
    name: name?.trim() || (config.kind === "team" ? "New team" : pairName(players)),
    playerIds: players.map((p) => p.id),
    seed: null,
    group: null,
  };
}

/** Players who are registered but not in any entry yet (the "pool"). */
export function unassignedPlayers(players: Player[], entries: Entry[]): Player[] {
  const placed = new Set(entries.flatMap((e) => e.playerIds));
  return players.filter((p) => !placed.has(p.id));
}

export function entryCapacityLeft(config: TournamentConfig, entry: Entry): number {
  return maxPlayersPerEntry(config) - entry.playerIds.length;
}

/** Removes a player everywhere; entries left empty disappear (and singles/pairs follow their player). */
export function removePlayer(config: TournamentConfig, players: Player[], entries: Entry[], playerId: string) {
  const nextPlayers = players.filter((p) => p.id !== playerId);
  const byId = new Map(nextPlayers.map((p) => [p.id, p]));
  const nextEntries = entries
    .map((e) => ({ ...e, playerIds: e.playerIds.filter((id) => id !== playerId) }))
    .filter((e) => e.playerIds.length > 0)
    .map((e) => (config.kind === "team" ? e : { ...e, name: pairName(e.playerIds.map((id) => byId.get(id)!).filter(Boolean)) }));
  return { players: nextPlayers, entries: nextEntries };
}

/** Moves a player into another entry (or out, with `null`). Respects capacity. */
export function movePlayer(
  config: TournamentConfig,
  entries: Entry[],
  playerId: string,
  toEntryId: string | null,
): { entries: Entry[]; error: string | null } {
  const target = toEntryId ? entries.find((e) => e.id === toEntryId) : null;
  if (toEntryId && !target) return { entries, error: "That team doesn't exist." };
  if (target && !target.playerIds.includes(playerId) && entryCapacityLeft(config, target) <= 0) {
    return { entries, error: `${target.name} is full (${maxPlayersPerEntry(config)} players).` };
  }
  const next = entries
    .map((e) => ({ ...e, playerIds: e.playerIds.filter((id) => id !== playerId) }))
    .map((e) => (e.id === toEntryId ? { ...e, playerIds: [...e.playerIds, playerId] } : e))
    .filter((e) => e.playerIds.length > 0 || e.id === toEntryId);
  return { entries: next, error: null };
}

/**
 * Builds entries for everyone not placed yet:
 *  - singles: one entry per player
 *  - doubles: balanced pairs (strongest with weakest)
 *  - teams:   `teamCount` balanced teams (Team Balancer's algorithm)
 */
export function autoBalance(
  config: TournamentConfig,
  players: Player[],
  entries: Entry[],
  rng: Rng,
  nextId: () => string,
  teamCount?: number,
  options: BalanceOptions = {},
): Entry[] {
  const pool = unassignedPlayers(players, entries);
  if (pool.length === 0) return entries;
  if (config.kind === "single") {
    return [...entries, ...pool.map((p) => entryFor(config, nextId(), [p]))];
  }
  if (config.kind === "double") {
    return [...entries, ...balancePairs(pool, rng).map((pair) => entryFor(config, nextId(), pair))];
  }
  const size = Math.max(2, config.teamSize);
  const count = Math.max(1, teamCount ?? Math.ceil(pool.length / size));
  const used = new Set(entries.map((e) => e.name));
  let n = 0;
  const teams = balanceTeams(pool, count, rng, options).filter((t) => t.length > 0);
  return [
    ...entries,
    ...teams.map((team) => {
      let name = TEAM_NAMES[n % TEAM_NAMES.length];
      n++;
      while (used.has(name)) name = `${name} ${n++}`;
      used.add(name);
      return entryFor(config, nextId(), team, name);
    }),
  ];
}

/**
 * Re-balances everyone (placed or waiting) across the existing teams, keeping their names, ids and
 * seeds. For a team tournament whose teams were built by hand or need a fresh, fairer split.
 */
export function rebalanceAll(config: TournamentConfig, players: Player[], entries: Entry[], rng: Rng, options: BalanceOptions = {}): Entry[] {
  if (config.kind !== "team" || entries.length === 0) return entries;
  const teams = balanceTeams(players, entries.length, rng, options);
  return entries.map((e, i) => ({ ...e, playerIds: (teams[i] ?? []).map((p) => p.id) }));
}

/**
 * Puts a waiting player with a partner, in one step:
 *  - another waiting player: a new pair/team of the two
 *  - an existing pair/team with space: moves them in
 *  - null: a new team on their own (teams only)
 */
export function placeWith(
  config: TournamentConfig,
  players: Player[],
  entries: Entry[],
  playerId: string,
  target: { playerId: string } | { entryId: string } | null,
  nextId: () => string,
  name: (members: Player[]) => string,
): { entries: Entry[]; error: string | null } {
  const byId = new Map(players.map((p) => [p.id, p]));
  const placed = new Set(entries.flatMap((e) => e.playerIds));
  if (!byId.has(playerId)) return { entries, error: "That player isn't in this tournament." };
  if (target && "entryId" in target) return movePlayer(config, entries, playerId, target.entryId);
  const members = target ? [playerId, target.playerId] : [playerId];
  for (const id of members) {
    if (!byId.has(id)) return { entries, error: "That player isn't in this tournament." };
    if (placed.has(id)) return { entries, error: `${byId.get(id)!.name} is already in a ${config.kind === "double" ? "pair" : "team"}.` };
  }
  if (members.length === 2 && members[0] === members[1]) return { entries, error: "Pick someone else." };
  if (members.length > maxPlayersPerEntry(config)) return { entries, error: "That's more players than a team can have." };
  const people = members.map((id) => byId.get(id)!);
  return { entries: [...entries, entryFor(config, nextId(), people, name(people))], error: null };
}
