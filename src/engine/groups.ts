import { bracketOrder } from "./knockout.ts";
import { roundRobin } from "./roundRobin.ts";
import type { Match, StandingRow } from "./types.ts";
import { groupLabel, nextPowerOfTwo } from "./util.ts";

/** Snake-draws seeded ids into groups: A B C C B A A B C ... so groups are evenly strong. */
export function splitIntoGroups(seededIds: string[], count: number): string[][] {
  const groups: string[][] = Array.from({ length: count }, () => []);
  seededIds.forEach((id, i) => {
    const row = Math.floor(i / count);
    const col = row % 2 === 0 ? i % count : count - 1 - (i % count);
    groups[col].push(id);
  });
  return groups;
}

export function buildGroupStage(
  seededIds: string[],
  count: number,
  legs: number,
): { groups: { label: string; ids: string[] }[]; matches: Match[] } {
  const groups = splitIntoGroups(seededIds, count).map((ids, i) => ({ label: groupLabel(i), ids }));
  const matches = groups.flatMap((g) => roundRobin(g.ids, { legs, stage: `group:${g.label}` }));
  return { groups, matches };
}

/**
 * Entries that go through, in seeding order for the knockout bracket:
 * all group winners first, then all runners-up, and so on.
 * Same-group clashes in round one are swapped away where possible.
 */
export function qualifiersFromGroups(
  tables: { label: string; rows: StandingRow[] }[],
  advance: number,
): string[] {
  const seeded: string[] = [];
  const groupOf = new Map<string, string>();
  for (let position = 0; position < advance; position++) {
    for (const t of tables) {
      const row = t.rows[position];
      if (row) {
        seeded.push(row.entryId);
        groupOf.set(row.entryId, t.label);
      }
    }
  }
  return separateGroupMates(seeded, groupOf);
}

function separateGroupMates(seeded: string[], groupOf: Map<string, string>): string[] {
  const n = seeded.length;
  const size = nextPowerOfTwo(n);
  const order = bracketOrder(size);
  const out = [...seeded];
  const slot = (seed: number) => (seed <= n ? seed - 1 : -1);
  const pairs = Array.from({ length: size / 2 }, (_, i) => [slot(order[2 * i]), slot(order[2 * i + 1])] as const);
  const clash = (x: number, y: number) => x >= 0 && y >= 0 && groupOf.get(out[x]) === groupOf.get(out[y]);
  for (let i = 0; i < pairs.length; i++) {
    const [ai, bi] = pairs[i];
    if (!clash(ai, bi)) continue;
    for (let j = 0; j < pairs.length; j++) {
      if (j === i) continue;
      const [aj, bj] = pairs[j];
      if (bj < 0 || aj < 0) continue;
      const swap = () => ([out[bi], out[bj]] = [out[bj], out[bi]]);
      swap();
      if (!clash(ai, bi) && !clash(aj, bj)) break;
      swap();
    }
  }
  return out;
}
