import sportsJson from "../../catalog/sports.json" with { type: "json" };
import type { SportDef } from "../engine/types.ts";

/** The sports that ship with Matchday. The Go backend embeds the same JSON file to seed its database. */
export const BUILTIN_SPORTS: SportDef[] = (sportsJson as unknown as SportDef[]).map((s) => ({ ...s, builtin: true }));

export function findSport(sports: SportDef[], id: string): SportDef | undefined {
  return sports.find((s) => s.id === id);
}
