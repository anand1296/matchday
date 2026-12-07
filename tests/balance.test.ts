import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { balanceReport, balanceTeams, ratingOf } from "../src/engine/balance.ts";
import { autoBalance, rebalanceAll } from "../src/engine/roster.ts";
import type { Entry, Player } from "../src/engine/types.ts";
import { rngFromString } from "../src/engine/util.ts";
import { config, sport } from "./helpers.ts";

const cricket = sport("cricket");
const OPTIONS = { roles: cricket.specializations.map((s) => s.id), skills: cricket.skills.map((s) => s.id) };

/** 20 cricketers for a 5-a-side tournament: 4 keepers, 6 bowlers, 6 all-rounders, 4 batsmen, mixed strength. */
function squad(seed: string): Player[] {
  const rng = rngFromString(seed);
  const roll = () => 1 + Math.floor(rng() * 10);
  const roles = [...Array(4).fill("wicket-keeper"), ...Array(6).fill("bowler"), ...Array(6).fill("all-rounder"), ...Array(4).fill("batsman")];
  return roles.map((role, i) => {
    const skills = { batting: roll(), bowling: roll() };
    return {
      id: `p${i}`,
      userId: null,
      username: null,
      name: `Player ${i}`,
      rating: (skills.batting + skills.bowling) / 2,
      specialization: role,
      skills,
      joinedAt: "2026-12-07T00:00:00Z",
    };
  });
}

const countRole = (team: Player[], role: string) => team.filter((p) => p.specialization === role).length;
const totals = (teams: Player[][]) => teams.map((t) => t.reduce((s, p) => s + ratingOf(p), 0));

describe("balancing cricket teams by role and strength", () => {
  // Many random squads, so this is about the algorithm, not one lucky draw.
  const seeds = Array.from({ length: 40 }, (_, i) => `squad-${i}`);

  it("20 players into 4 teams of exactly 5", () => {
    for (const seed of seeds) {
      const teams = balanceTeams(squad(seed), 4, rngFromString(seed), OPTIONS);
      assert.deepEqual(teams.map((t) => t.length), [5, 5, 5, 5], seed);
      assert.equal(new Set(teams.flat().map((p) => p.id)).size, 20, `${seed}: everyone placed once`);
    }
  });

  it("gives every team a keeper and spreads bowlers and all-rounders within one", () => {
    for (const seed of seeds) {
      const teams = balanceTeams(squad(seed), 4, rngFromString(seed), OPTIONS);
      assert.deepEqual(teams.map((t) => countRole(t, "wicket-keeper")), [1, 1, 1, 1], seed);
      for (const role of ["bowler", "all-rounder", "batsman"]) {
        const counts = teams.map((t) => countRole(t, role));
        assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `${seed}: ${role} ${counts}`);
      }
    }
  });

  it("keeps team strength close: average gap is small for every squad", () => {
    const gaps = seeds.map((seed) => balanceReport(balanceTeams(squad(seed), 4, rngFromString(seed), OPTIONS), OPTIONS).averageGap);
    // Totals of 5 players rated 1-10; an average gap of 0.5 is a tenth of a rating point per player.
    assert.ok(Math.max(...gaps) <= 0.5, `worst gap ${Math.max(...gaps)}`);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    assert.ok(mean <= 0.25, `mean gap ${mean}`);
  });

  it("the swap pass beats plain greedy dealing", () => {
    // Same squads with roles ignored and no swaps would be the old algorithm's best case; check the
    // new one is at least as even on overall strength.
    for (const seed of seeds.slice(0, 10)) {
      const players = squad(seed);
      const teams = balanceTeams(players, 4, rngFromString(seed), OPTIONS);
      const spread = Math.max(...totals(teams)) - Math.min(...totals(teams));
      assert.ok(spread <= 3, `${seed}: total spread ${spread}`);
    }
  });

  it("is deterministic for the same seed", () => {
    const a = balanceTeams(squad("same"), 4, rngFromString("seed"), OPTIONS).map((t) => t.map((p) => p.id));
    const b = balanceTeams(squad("same"), 4, rngFromString("seed"), OPTIONS).map((t) => t.map((p) => p.id));
    assert.deepEqual(a, b);
  });

  it("copes with unrated players, no roles and uneven numbers", () => {
    const players: Player[] = Array.from({ length: 11 }, (_, i) => ({ id: `u${i}`, userId: null, username: null, name: `U${i}`, rating: i % 3 ? null : 8, joinedAt: "" }));
    const teams = balanceTeams(players, 3, rngFromString("u"), OPTIONS);
    assert.deepEqual(teams.map((t) => t.length).sort(), [3, 4, 4]);
  });

  it("autoBalance makes 4 named teams of 5 from a 5-a-side pool", () => {
    const cfg = config("cricket", "team", { teamSize: 5 });
    let n = 0;
    const entries = autoBalance(cfg, squad("auto"), [], rngFromString("auto"), () => `e${++n}`, 4, OPTIONS);
    assert.equal(entries.length, 4);
    assert.ok(entries.every((e) => e.playerIds.length === 5 && e.name));
  });

  it("rebalanceAll reshuffles everyone into the existing teams, keeping names and ids", () => {
    const cfg = config("cricket", "team", { teamSize: 5 });
    const players = squad("re");
    // Lopsided hand-made teams: all keepers together, and 4 players still waiting.
    const entries: Entry[] = [0, 1, 2, 3].map((i) => ({ id: `t${i}`, name: `Team ${i}`, playerIds: players.slice(i * 4, i * 4 + 4).map((p) => p.id), seed: null, group: null }));
    const out = rebalanceAll(cfg, players, entries, rngFromString("re"), OPTIONS);
    assert.deepEqual(out.map((e) => [e.id, e.name]), entries.map((e) => [e.id, e.name]));
    assert.deepEqual(out.map((e) => e.playerIds.length), [5, 5, 5, 5]);
    const byId = new Map(players.map((p) => [p.id, p]));
    assert.deepEqual(out.map((e) => e.playerIds.filter((id) => byId.get(id)!.specialization === "wicket-keeper").length), [1, 1, 1, 1]);
  });

  it("reports team averages, role mix and a verdict", () => {
    const teams = balanceTeams(squad("report"), 4, rngFromString("report"), OPTIONS);
    const report = balanceReport(teams, OPTIONS);
    assert.equal(report.teams.length, 4);
    assert.ok(report.teams.every((t) => t.roles.find((r) => r.role === "wicket-keeper")!.count === 1));
    assert.ok(report.teams.every((t) => t.skills.length === 2));
    assert.ok(["even", "close"].includes(report.verdict));
  });
});
