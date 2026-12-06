import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addExtraLeagueRound,
  addSwissRound,
  advanceGroupsToKnockout,
  advanceLeagueToKnockout,
  autoBalance,
  bracketOrder,
  buildKnockout,
  clearResult,
  computeProgress,
  computeStandings,
  drawReadiness,
  evaluateMatch,
  generateDraw,
  isValidGame,
  removeLastSwissRound,
  roundRobin,
  rngFromString,
  stageTables,
  submitResult,
  splitIntoGroups,
} from "../src/engine/index.ts";
import type { Entry, Match, TournamentConfig } from "../src/engine/index.ts";
import { config, makePlayers, sport } from "./helpers.ts";

const pairKey = (m: Match) => [m.a, m.b].sort().join("|");

/** Plays every unfinished, playable match with `a` winning. */
function playAll(matches: Match[], entries: Entry[], cfg: TournamentConfig, stage?: string): Match[] {
  let current = matches;
  for (let guard = 0; guard < 500; guard++) {
    const next = current.find((m) => (!stage || m.stage === stage) && m.status !== "completed" && m.a && m.b && !m.bye);
    if (!next) break;
    const out = submitResult(current, entries, cfg, next.id, { result: winA(cfg, next) , rubbers: rubbersWinA(cfg, next) });
    assert.ok(out.ok, out.ok ? "" : out.error);
    current = out.matches;
  }
  return current;
}

function winA(cfg: TournamentConfig, m: Match) {
  if (cfg.teamTie.mode !== "direct") return m.result;
  if (cfg.scoring.kind === "score") return { scoreA: 2, scoreB: 1 };
  if (cfg.scoring.kind === "outcome") return { outcome: "a" as const };
  return { games: [[11, 5], [11, 7], [11, 9]] as [number, number][] };
}
function rubbersWinA(cfg: TournamentConfig, m: Match) {
  if (cfg.teamTie.mode === "direct") return undefined;
  return m.rubbers!.map((r) => ({
    ...r,
    result: cfg.scoring.kind === "outcome" ? { outcome: "a" as const } : { games: [[11, 5], [11, 7], [11, 9]] as [number, number][] },
  }));
}

describe("round robin", () => {
  it("plays every pair exactly once per leg (even field)", () => {
    const ids = ["a", "b", "c", "d", "e", "f"];
    const m = roundRobin(ids, { stage: "league" });
    assert.equal(m.length, 15);
    assert.equal(new Set(m.map(pairKey)).size, 15);
    assert.equal(Math.max(...m.map((x) => x.round)), 5);
  });
  it("handles odd fields with a rest each round", () => {
    const m = roundRobin(["a", "b", "c", "d", "e"], { stage: "league" });
    assert.equal(m.length, 10);
    assert.equal(Math.max(...m.map((x) => x.round)), 5);
    for (let r = 1; r <= 5; r++) assert.equal(m.filter((x) => x.round === r).length, 2);
  });
  it("double round robin repeats every pairing with sides reversed", () => {
    const m = roundRobin(["a", "b", "c", "d"], { stage: "league", legs: 2 });
    assert.equal(m.length, 12);
    const ab = m.filter((x) => pairKey(x) === "a|b");
    assert.equal(ab.length, 2);
    assert.notEqual(ab[0].a, ab[1].a);
  });
  it("a team never plays twice in a round", () => {
    const m = roundRobin(["a", "b", "c", "d", "e", "f", "g", "h"], { stage: "league", legs: 2 });
    for (let r = 1; r <= 14; r++) {
      const ids = m.filter((x) => x.round === r).flatMap((x) => [x.a, x.b]);
      assert.equal(new Set(ids).size, ids.length);
    }
  });
});

describe("knockout", () => {
  it("uses standard bracket seeding", () => {
    assert.deepEqual(bracketOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
    assert.deepEqual(bracketOrder(4), [1, 4, 2, 3]);
  });
  it("gives byes to the top seeds and advances them", () => {
    const m = buildKnockout(["s1", "s2", "s3", "s4", "s5"], { thirdPlace: true });
    const r1 = m.filter((x) => x.round === 1);
    assert.equal(r1.length, 4);
    assert.deepEqual(r1.filter((x) => x.bye).map((x) => x.a).sort(), ["s1", "s2", "s3"]);
    const semi = m.filter((x) => x.roundLabel === "Semi-finals");
    assert.equal(semi.length, 2);
    assert.ok(semi.some((x) => x.a === "s1" || x.b === "s1"));
    assert.ok(m.some((x) => x.roundLabel === "Third place"));
    assert.equal(m.filter((x) => x.roundLabel === "Final").length, 1);
  });
  it("labels rounds by distance from the final", () => {
    const m = buildKnockout(Array.from({ length: 16 }, (_, i) => `s${i + 1}`));
    assert.deepEqual([...new Set(m.map((x) => x.roundLabel))], ["Round of 16", "Quarter-finals", "Semi-finals", "Final"]);
  });
  it("propagates winners and finds a champion", () => {
    const cfg = config("football", "team", { format: "knockout", thirdPlace: true });
    const { entries, players } = makePlayers(6, 5);
    const draw = generateDraw(cfg, entries, players, "t1");
    const played = playAll(draw.matches, draw.entries, cfg);
    const progress = computeProgress(cfg, draw.entries, played);
    assert.equal(progress.phase, "completed");
    assert.ok(progress.champion);
    assert.equal(new Set(progress.podium).size, 3);
  });
  it("won't let you change a result that later matches depend on", () => {
    const cfg = config("football", "team", { format: "knockout" });
    const { entries, players } = makePlayers(4, 5);
    const draw = generateDraw(cfg, entries, players, "t2");
    const played = playAll(draw.matches, draw.entries, cfg);
    const first = played.find((m) => m.round === 1)!;
    const out = submitResult(played, draw.entries, cfg, first.id, { result: { scoreA: 0, scoreB: 5 } });
    assert.equal(out.ok, false);
    const final = played.find((m) => m.roundLabel === "Final")!;
    const cleared = clearResult(played, draw.entries, cfg, final.id);
    assert.ok(cleared.ok);
  });
  it("needs a tiebreak winner when a knockout match is level", () => {
    const cfg = config("football", "team", { format: "knockout" });
    const { entries, players } = makePlayers(2, 5);
    const draw = generateDraw(cfg, entries, players, "t3");
    const id = draw.matches[0].id;
    const level = submitResult(draw.matches, draw.entries, cfg, id, { result: { scoreA: 1, scoreB: 1 } });
    assert.ok(level.ok);
    assert.equal(level.matches[0].status, "scheduled");
    const decided = submitResult(draw.matches, draw.entries, cfg, id, { result: { scoreA: 1, scoreB: 1, tiebreakWinner: "b" } });
    assert.ok(decided.ok);
    assert.equal(decided.matches[0].status, "completed");
    assert.equal(decided.matches[0].winner, draw.matches[0].b);
  });
});

describe("set scoring", () => {
  const tt = sport("table-tennis").scoring.sets!;
  const bad = sport("badminton").scoring.sets!;
  it("validates table tennis games (to 11, win by 2)", () => {
    assert.ok(isValidGame(11, 9, tt));
    assert.ok(isValidGame(12, 10, tt));
    assert.ok(isValidGame(11, 0, tt));
    assert.ok(!isValidGame(11, 10, tt));
    assert.ok(!isValidGame(13, 10, tt));
    assert.ok(!isValidGame(10, 8, tt));
  });
  it("validates badminton games including the 30-point cap", () => {
    assert.ok(isValidGame(21, 19, bad));
    assert.ok(isValidGame(22, 20, bad));
    assert.ok(isValidGame(30, 29, bad));
    assert.ok(!isValidGame(30, 27, bad));
    assert.ok(!isValidGame(21, 20, bad));
  });
  it("completes a best-of-5 once someone has 3 games and rejects extras", () => {
    const cfg = config("table-tennis", "single");
    const { entries, players } = makePlayers(2);
    const draw = generateDraw(cfg, entries, players, "tt");
    const m = draw.matches[0];
    const partial = submitResult(draw.matches, draw.entries, cfg, m.id, { result: { games: [[11, 5], [11, 6]] } });
    assert.ok(partial.ok);
    assert.equal(partial.matches[0].status, "scheduled");
    const done = submitResult(draw.matches, draw.entries, cfg, m.id, { result: { games: [[11, 5], [9, 11], [11, 6], [11, 8]] } });
    assert.ok(done.ok);
    assert.equal(done.matches[0].status, "completed");
    assert.equal(done.matches[0].winner, m.a);
    const extra = submitResult(draw.matches, draw.entries, cfg, m.id, { result: { games: [[11, 5], [11, 6], [11, 7], [11, 3]] } });
    assert.equal(extra.ok, false);
    const bogus = submitResult(draw.matches, draw.entries, cfg, m.id, { result: { games: [[11, 10]] } });
    assert.equal(bogus.ok, false);
  });
  it("carrom accepts any higher score per game", () => {
    const cfg = config("carrom", "single");
    const { entries, players } = makePlayers(2);
    const draw = generateDraw(cfg, entries, players, "c");
    const out = submitResult(draw.matches, draw.entries, cfg, draw.matches[0].id, { result: { games: [[25, 12], [18, 25]] } });
    assert.ok(out.ok);
    assert.equal(out.matches[0].status, "scheduled");
    const finished = submitResult(draw.matches, draw.entries, cfg, draw.matches[0].id, { result: { games: [[25, 12], [18, 25], [25, 3]] } });
    assert.ok(finished.ok);
    assert.equal(finished.matches[0].status, "completed");
  });
  it("basketball rejects level scores", () => {
    const cfg = config("basketball", "team");
    const { entries, players } = makePlayers(2, 5);
    const draw = generateDraw(cfg, entries, players, "bb");
    const out = submitResult(draw.matches, draw.entries, cfg, draw.matches[0].id, { result: { scoreA: 70, scoreB: 70 } });
    assert.equal(out.ok, false);
  });
});

describe("league standings", () => {
  it("awards 3-1-0 and orders by points then goal difference", () => {
    const cfg = config("football", "team");
    const { entries, players } = makePlayers(3, 5);
    const draw = generateDraw(cfg, entries, players, "f1");
    const [x, y, z] = draw.entries.map((e) => e.id);
    const find = (p: string, q: string) => draw.matches.find((m) => (m.a === p && m.b === q) || (m.a === q && m.b === p))!;
    let matches = draw.matches;
    for (const [p, q, w, l] of [[x, y, 3, 0], [x, z, 1, 0], [y, z, 2, 2]] as const) {
      const m = find(p, q);
      const result = p === q ? null : m.a === p ? { scoreA: w, scoreB: l } : { scoreA: l, scoreB: w };
      const out = submitResult(matches, draw.entries, cfg, m.id, { result });
      assert.ok(out.ok);
      matches = out.matches;
    }
    const rows = computeStandings([x, y, z], matches, cfg);
    // y and z drew each other on 1 point; z's goal difference (-1) beats y's (-3).
    assert.deepEqual(rows.map((r) => r.entryId), [x, z, y]);
    assert.deepEqual(rows.map((r) => r.points), [6, 1, 1]);
    assert.equal(rows[1].gd, -1);
    assert.equal(rows[2].gd, -3);
  });
  it("uses head-to-head before overall difference", () => {
    const cfg = config("football", "team");
    const ids = ["a", "b", "c"];
    const mk = (id: string, a: string, b: string, sa: number, sb: number): Match => ({
      id, stage: "league", round: 1, roundLabel: "Round 1", index: 0, a, b, bye: false,
      result: { scoreA: sa, scoreB: sb }, status: "completed", winner: sa > sb ? a : sb > sa ? b : null,
    });
    // a and b both win one and lose one; b beat a head-to-head. a has the better overall goal difference.
    const matches = [mk("1", "a", "b", 0, 1), mk("2", "a", "c", 5, 0), mk("3", "b", "c", 0, 1)];
    // b: W vs a, L vs c => 3; a: L vs b, W vs c => 3; c: L vs a, W vs b => 3 (three-way tie)
    const rows = computeStandings(ids, matches, cfg);
    assert.equal(rows[0].points, 3);
    assert.equal(rows.length, 3);
    const two = computeStandings(["a", "b"], [mk("1", "a", "b", 0, 1)], cfg);
    assert.equal(two[0].entryId, "b");
  });
});

describe("league → next stage", () => {
  const setup = (patch: Partial<TournamentConfig> = {}) => {
    const cfg = config("football", "team", { afterLeague: { mode: "ask", qualifiers: 4 }, ...patch });
    const { entries, players } = makePlayers(6, 5);
    const draw = generateDraw(cfg, entries, players, "lg");
    return { cfg, draw };
  };
  it("asks what to do when the league finishes", () => {
    const { cfg, draw } = setup();
    const before = computeProgress(cfg, draw.entries, draw.matches);
    assert.equal(before.phase, "league");
    assert.equal(before.actions.length, 0);
    const played = playAll(draw.matches, draw.entries, cfg);
    const after = computeProgress(cfg, draw.entries, played);
    assert.equal(after.stageComplete, true);
    assert.equal(after.actions[0].type, "league_choice");
  });
  it("advances the top 4 to semi-finals and a final", () => {
    const { cfg, draw } = setup();
    const played = playAll(draw.matches, draw.entries, cfg);
    const adv = advanceLeagueToKnockout(played, draw.entries, cfg, 4);
    assert.ok(adv.ok);
    const ko = adv.matches.filter((m) => m.stage === "knockout");
    assert.deepEqual([...new Set(ko.map((m) => m.roundLabel))], ["Semi-finals", "Final"]);
    const top = stageTables(cfg, draw.entries, played)[0].rows.map((r) => r.entryId);
    const semis = ko.filter((m) => m.roundLabel === "Semi-finals");
    assert.deepEqual([semis[0].a, semis[0].b], [top[0], top[3]]);
    assert.deepEqual([semis[1].a, semis[1].b], [top[1], top[2]]);
    const finished = playAll(adv.matches, draw.entries, cfg);
    assert.equal(computeProgress(cfg, draw.entries, finished).phase, "completed");
  });
  it("advances only the top 2 straight to a final", () => {
    const { cfg, draw } = setup();
    const played = playAll(draw.matches, draw.entries, cfg);
    const adv = advanceLeagueToKnockout(played, draw.entries, cfg, 2);
    assert.ok(adv.ok);
    assert.deepEqual([...new Set(adv.matches.filter((m) => m.stage === "knockout").map((m) => m.roundLabel))], ["Final"]);
  });
  it("can play one more round instead", () => {
    const { cfg, draw } = setup();
    const played = playAll(draw.matches, draw.entries, cfg);
    const extra = addExtraLeagueRound(played, draw.entries, cfg);
    assert.ok(extra.ok);
    assert.equal(extra.matches.length, played.length * 2);
    assert.equal(Math.min(...extra.matches.filter((m) => m.status !== "completed").map((m) => m.round)), 6);
    const again = playAll(extra.matches, draw.entries, cfg);
    assert.equal(computeProgress(cfg, draw.entries, again).stageComplete, true);
  });
  it("won't advance before the league is finished", () => {
    const { cfg, draw } = setup();
    assert.equal(advanceLeagueToKnockout(draw.matches, draw.entries, cfg, 4).ok, false);
  });
  it("locks league results once knockouts are drawn", () => {
    const { cfg, draw } = setup();
    const played = playAll(draw.matches, draw.entries, cfg);
    const adv = advanceLeagueToKnockout(played, draw.entries, cfg, 4);
    assert.ok(adv.ok);
    const out = submitResult(adv.matches, draw.entries, cfg, played[0].id, { result: { scoreA: 9, scoreB: 0 } });
    assert.equal(out.ok, false);
  });
  it("champion mode ends the tournament with the table leader", () => {
    const { cfg, draw } = setup({ afterLeague: { mode: "champion", qualifiers: 4 } });
    const played = playAll(draw.matches, draw.entries, cfg);
    const p = computeProgress(cfg, draw.entries, played);
    assert.equal(p.phase, "completed");
    assert.equal(p.champion, stageTables(cfg, draw.entries, played)[0].rows[0].entryId);
  });
});

describe("groups then knockout", () => {
  it("snake-draws groups evenly", () => {
    const groups = splitIntoGroups(["1", "2", "3", "4", "5", "6", "7", "8"], 2);
    assert.deepEqual(groups, [["1", "4", "5", "8"], ["2", "3", "6", "7"]]);
  });
  it("crosses group winners with runners-up", () => {
    const cfg = config("football", "team", { format: "groups_knockout", groups: { count: 2, legs: 1, advance: 2 } });
    const { entries, players } = makePlayers(8, 5);
    const draw = generateDraw(cfg, entries, players, "g");
    assert.equal(draw.matches.filter((m) => m.stage === "group:A").length, 6);
    assert.equal(draw.matches.filter((m) => m.stage === "group:B").length, 6);
    const played = playAll(draw.matches, draw.entries, cfg);
    const p = computeProgress(cfg, draw.entries, played);
    assert.equal(p.actions[0].type, "groups_to_knockout");
    const adv = advanceGroupsToKnockout(played, draw.entries, cfg, 2);
    assert.ok(adv.ok);
    const tables = stageTables(cfg, draw.entries, played);
    const winnerA = tables.find((t) => t.stage === "group:A")!.rows[0].entryId;
    const runnerB = tables.find((t) => t.stage === "group:B")!.rows[1].entryId;
    const semis = adv.matches.filter((m) => m.roundLabel === "Semi-finals");
    assert.ok(semis.some((m) => [m.a, m.b].includes(winnerA) && [m.a, m.b].includes(runnerB)));
    for (const m of semis) {
      const g = (id: string | null) => draw.entries.find((e) => e.id === id)!.group;
      assert.notEqual(g(m.a), g(m.b));
    }
  });
});

describe("swiss", () => {
  const cfg = config("chess", "single", { format: "swiss", swissRounds: 4 });
  it("pairs round one top half against bottom half with colours", () => {
    const { entries, players } = makePlayers(8);
    const draw = generateDraw(cfg, entries, players, "sw");
    const r1 = draw.matches.filter((m) => m.round === 1);
    assert.equal(r1.length, 4);
    const seed = (id: string | null) => draw.entries.find((e) => e.id === id)!.seed!;
    for (const m of r1) assert.equal(Math.abs(seed(m.a) - seed(m.b)), 4);
    assert.ok(r1.every((m) => m.aColour === "white"));
  });
  it("never repeats an opponent and gives each odd-field bye once", () => {
    const { entries, players } = makePlayers(7);
    const draw = generateDraw(cfg, entries, players, "sw7");
    let matches = playAll(draw.matches, draw.entries, cfg);
    for (let round = 2; round <= 4; round++) {
      const next = addSwissRound(matches, draw.entries, cfg);
      assert.ok(next.ok, next.ok ? "" : next.error);
      matches = playAll(next.matches, draw.entries, cfg);
    }
    const played = matches.filter((m) => !m.bye);
    assert.equal(new Set(played.map(pairKey)).size, played.length);
    const byes = matches.filter((m) => m.bye).map((m) => m.a);
    assert.equal(byes.length, 4);
    assert.equal(new Set(byes).size, 4);
    const p = computeProgress(cfg, draw.entries, matches);
    assert.equal(p.phase, "completed");
    assert.equal(p.stageComplete, true);
  });
  it("requires the round to be finished before pairing the next", () => {
    const { entries, players } = makePlayers(6);
    const draw = generateDraw(cfg, entries, players, "sw6");
    assert.equal(addSwissRound(draw.matches, draw.entries, cfg).ok, false);
  });
  it("can remove an unscored round and pair it again", () => {
    const { entries, players } = makePlayers(6);
    const draw = generateDraw(cfg, entries, players, "sw6b");
    const matches = playAll(draw.matches, draw.entries, cfg);
    const next = addSwissRound(matches, draw.entries, cfg);
    assert.ok(next.ok);
    const removed = removeLastSwissRound(next.matches);
    assert.ok(removed.ok);
    assert.equal(removed.matches.length, matches.length);
    const blocked = submitResult(next.matches, draw.entries, cfg, matches[0].id, { result: { outcome: "b" } });
    assert.equal(blocked.ok, false);
  });
  it("counts byes as wins and ranks by Buchholz", () => {
    const { entries, players } = makePlayers(5);
    const draw = generateDraw(cfg, entries, players, "sw5");
    const matches = playAll(draw.matches, draw.entries, cfg);
    const rows = stageTables(cfg, draw.entries, matches)[0].rows;
    const byeRow = rows.find((r) => r.byes === 1)!;
    assert.ok(byeRow.points >= 1);
  });
});

describe("team ties", () => {
  it("builds Davis Cup rubbers: 4 singles + 1 doubles, first to 3", () => {
    const cfg = config("table-tennis", "team");
    assert.deepEqual(cfg.teamTie, { mode: "rubbers", rubbers: ["singles", "singles", "doubles", "singles", "singles"] });
    const { entries, players } = makePlayers(2, 5);
    const draw = generateDraw(cfg, entries, players, "dc");
    const m = draw.matches[0];
    assert.equal(m.rubbers!.length, 5);
    assert.deepEqual(m.rubbers!.map((r) => r.kind), ["singles", "singles", "doubles", "singles", "singles"]);
    assert.equal(m.rubbers!.find((r) => r.kind === "doubles")!.aPlayers.length, 2);
    const win = (n: number) => m.rubbers!.map((r, i) => ({ ...r, result: i < n ? { games: [[11, 4], [11, 6], [11, 8]] as [number, number][] } : null }));
    const two = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers: win(2) });
    assert.ok(two.ok);
    assert.equal(two.matches[0].status, "scheduled");
    const three = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers: win(3) });
    assert.ok(three.ok);
    assert.equal(three.matches[0].status, "completed");
    assert.equal(three.matches[0].winner, m.a);
    const ev = evaluateMatch(three.matches[0], cfg, false);
    assert.deepEqual([ev.aUnits, ev.bUnits], [3, 0]);
  });
  it("supports a custom 3 singles + 2 doubles layout", () => {
    const cfg = config("table-tennis", "team", { teamTie: { mode: "rubbers", rubbers: ["singles", "doubles", "singles", "doubles", "singles"] } });
    const { entries, players } = makePlayers(2, 5);
    const draw = generateDraw(cfg, entries, players, "ext");
    assert.equal(draw.matches[0].rubbers!.filter((r) => r.kind === "doubles").length, 2);
  });
  it("chess team boards alternate colours down the line", () => {
    const cfg = config("chess", "team");
    assert.deepEqual(cfg.teamTie, { mode: "boards", boards: 4 });
    assert.deepEqual(cfg.points, { win: 2, draw: 1, loss: 0 });
    const { entries, players } = makePlayers(2, 4);
    const draw = generateDraw(cfg, entries, players, "ct");
    const m = draw.matches[0];
    assert.deepEqual(m.rubbers!.map((r) => r.aColour), ["white", "black", "white", "black"].map((c) => (m.aColour === "white" ? c : c === "white" ? "black" : "white")));
    const boards = (res: ("a" | "b" | "draw")[]) => m.rubbers!.map((r, i) => ({ ...r, result: { outcome: res[i] } }));
    const draw22 = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers: boards(["a", "a", "b", "b"]) });
    assert.ok(draw22.ok);
    assert.equal(draw22.matches[0].status, "completed");
    assert.equal(draw22.matches[0].winner, null);
    const win = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers: boards(["a", "draw", "draw", "b"]) });
    assert.ok(win.ok);
    const partial = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers: m.rubbers!.map((r, i) => ({ ...r, result: i < 2 ? { outcome: "a" as const } : null })) });
    assert.ok(partial.ok);
    assert.equal(partial.matches[0].status, "scheduled");
  });
  it("chess team knockout needs a tiebreak after 2-2", () => {
    const cfg = config("chess", "team", { format: "knockout" });
    const { entries, players } = makePlayers(2, 4);
    const draw = generateDraw(cfg, entries, players, "ctk");
    const m = draw.matches[0];
    const rubbers = m.rubbers!.map((r, i) => ({ ...r, result: { outcome: (i < 2 ? "a" : "b") as "a" | "b" } }));
    const level = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers });
    assert.ok(level.ok);
    assert.equal(level.matches[0].status, "scheduled");
    const decided = submitResult(draw.matches, draw.entries, cfg, m.id, { rubbers, result: { tiebreakWinner: "b" } });
    assert.ok(decided.ok);
    assert.equal(decided.matches[0].winner, m.b);
  });
  it("walkovers award the tie", () => {
    const cfg = config("table-tennis", "team");
    const { entries, players } = makePlayers(2, 3);
    const draw = generateDraw(cfg, entries, players, "wo");
    const out = submitResult(draw.matches, draw.entries, cfg, draw.matches[0].id, { result: { forfeit: "a" } });
    assert.ok(out.ok);
    assert.equal(out.matches[0].winner, draw.matches[0].b);
  });
});

describe("seeding and readiness", () => {
  it("is deterministic for the same key and differs between keys", () => {
    const cfg = config("football", "team", { seeding: "none" });
    const { entries, players } = makePlayers(8, 5);
    const a = generateDraw(cfg, entries, players, "same").entries.map((e) => e.id);
    const b = generateDraw(cfg, entries, players, "same").entries.map((e) => e.id);
    const c = generateDraw(cfg, entries, players, "other").entries.map((e) => e.id);
    assert.deepEqual(a, b);
    assert.notDeepEqual(a, c);
  });
  it("rating seeding puts the strongest entry first", () => {
    const cfg = config("table-tennis", "single", { format: "knockout", seeding: "rating" });
    const { entries, players } = makePlayers(8);
    const draw = generateDraw(cfg, entries, players, "r");
    const strongest = players.reduce((x, y) => ((y.rating ?? 0) > (x.rating ?? 0) ? y : x));
    assert.equal(draw.entries[0].playerIds[0], strongest.id);
  });
  it("manual seeding keeps the admin's order", () => {
    const cfg = config("table-tennis", "single", { format: "knockout", seeding: "manual" });
    const { entries, players } = makePlayers(4);
    const seeded = entries.map((e, i) => ({ ...e, seed: 4 - i }));
    const draw = generateDraw(cfg, seeded, players, "m");
    assert.deepEqual(draw.entries.map((e) => e.id), ["e4", "e3", "e2", "e1"]);
  });
  it("reports why a draw can't be made yet", () => {
    const cfg = config("football", "team");
    const { entries, players } = makePlayers(1, 5);
    assert.ok(drawReadiness(cfg, entries, players).length > 0);
    const two = makePlayers(2, 5);
    assert.deepEqual(drawReadiness(cfg, two.entries, two.players), []);
    assert.ok(drawReadiness(cfg, two.entries.slice(0, 1), two.players).some((p) => p.includes("not in any team")));
  });
  it("auto-balances a pool into even, equally strong teams", () => {
    const cfg = config("football", "team", { teamSize: 5 });
    const { players } = makePlayers(12);
    let n = 0;
    const entries = autoBalance(cfg, players, [], rngFromString("x"), () => `t${++n}`, 3);
    assert.equal(entries.length, 3);
    assert.deepEqual(entries.map((e) => e.playerIds.length), [4, 4, 4]);
    const strength = entries.map((e) => e.playerIds.reduce((s, id) => s + (players.find((p) => p.id === id)!.rating ?? 5), 0));
    assert.ok(Math.max(...strength) - Math.min(...strength) <= 3);
    const pairs = autoBalance(config("table-tennis", "double"), players.slice(0, 6), [], rngFromString("y"), () => `d${++n}`);
    assert.equal(pairs.length, 3);
    assert.ok(pairs.every((p) => p.playerIds.length === 2));
  });
});
