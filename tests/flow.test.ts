import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateDraw, submitResult } from "../src/engine/lifecycle.ts";
import { autoBalance, placeWith } from "../src/engine/roster.ts";
import type { Entry, Player, TournamentConfig } from "../src/engine/types.ts";
import { rngFromString } from "../src/engine/util.ts";
import { myMatches, myStatus, organiserSteps } from "../src/features/tournaments/flow.ts";
import type { TournamentView } from "../src/platform/types.ts";
import { config } from "./helpers.ts";

const person = (id: string, name = id.toUpperCase()): Player => ({ id, userId: null, username: null, name, rating: null, joinedAt: "2026-12-10T00:00:00Z" });

function view(cfg: TournamentConfig, players: Player[], entries: Entry[], patch: Partial<TournamentView> = {}): TournamentView {
  return {
    id: "t1", name: "Friday TT", sportId: "table-tennis", ownerId: "u0", admins: [], status: "registration", config: cfg,
    registrationDeadline: "2026-12-11T06:30:00Z", maxEntries: null, description: "", startsAt: null, endsAt: null, venue: "",
    createdAt: "2026-12-10T00:00:00Z", revision: 1, players, entries, matches: [], ownerName: "Anand",
    viewer: { isAdmin: true, isOwner: true, playerId: null },
    ...patch,
  };
}

let n = 0;
const nextId = () => `e${++n}`;
const pairName = (ps: Player[]) => ps.map((p) => p.name).join(" / ");

describe("pairing by hand", () => {
  const doubles = config("table-tennis", "double");
  const players = ["a", "b", "c"].map((id) => person(id));

  it("pairs two waiting players in one step", () => {
    const out = placeWith(doubles, players, [], "a", { playerId: "b" }, nextId, pairName);
    assert.equal(out.error, null);
    assert.equal(out.entries.length, 1);
    assert.deepEqual(out.entries[0].playerIds, ["a", "b"]);
    assert.equal(out.entries[0].name, "A / B");
  });

  it("puts a waiting player into a pair with space", () => {
    const one: Entry[] = [{ id: "p1", name: "A's pair", playerIds: ["a"], seed: null, group: null }];
    const out = placeWith(doubles, players, one, "b", { entryId: "p1" }, nextId, pairName);
    assert.deepEqual(out.entries[0].playerIds, ["a", "b"]);
  });

  it("refuses someone already placed, themselves, or a full pair", () => {
    const full: Entry[] = [{ id: "p1", name: "AB", playerIds: ["a", "b"], seed: null, group: null }];
    assert.ok(placeWith(doubles, players, full, "c", { playerId: "a" }, nextId, pairName).error);
    assert.ok(placeWith(doubles, players, [], "a", { playerId: "a" }, nextId, pairName).error);
    assert.ok(placeWith(doubles, players, full, "c", { entryId: "p1" }, nextId, pairName).error);
  });

  it("starts a new team for one player", () => {
    const teams = config("football", "team", { teamSize: 5 });
    const out = placeWith(teams, players, [], "a", null, nextId, () => "Team 1");
    assert.deepEqual(out.entries.map((e) => [e.name, e.playerIds]), [["Team 1", ["a"]]]);
  });
});

describe("the organiser's next steps", () => {
  const doubles = config("table-tennis", "double");
  const ids = (t: TournamentView) => organiserSteps(t).map((s) => `${s.id}:${s.state}`);

  it("starts with inviting people", () => {
    assert.deepEqual(ids(view(doubles, [], [])), ["invite:current", "group:todo", "draw:todo", "play:todo", "share:todo"]);
  });

  it("moves to pairing once people are waiting", () => {
    const t = view(doubles, [person("a"), person("b")], []);
    const steps = organiserSteps(t);
    assert.deepEqual(ids(t), ["invite:done", "group:current", "draw:todo", "play:todo", "share:todo"]);
    assert.match(steps[1].detail, /2 players are waiting for a pair/);
  });

  it("then to the draw, saying what's missing", () => {
    const players = [person("a"), person("b")];
    const one = autoBalance(doubles, players, [], rngFromString("x"), nextId);
    const t = view(doubles, players, one);
    // Everyone is paired, but a league needs two pairs: the draw step says so.
    assert.deepEqual(ids(t), ["invite:done", "group:done", "draw:current", "play:todo", "share:todo"]);
    assert.doesNotMatch(organiserSteps(t)[2].detail, /Ready/);
    const four = [...players, person("c"), person("d")];
    const two = autoBalance(doubles, four, [], rngFromString("x"), nextId);
    const ready = view(doubles, four, two);
    assert.deepEqual(ids(ready), ["invite:done", "group:done", "draw:current", "play:todo", "share:todo"]);
    assert.match(organiserSteps(ready)[2].detail, /Ready when you are/);
  });

  it("singles skip pairing; after the draw it's about results, then sharing", () => {
    const singles = config("table-tennis", "single");
    const players = ["a", "b", "c", "d"].map((id) => person(id));
    const entries = players.map((p) => ({ id: `s-${p.id}`, name: p.name, playerIds: [p.id], seed: null, group: null }));
    assert.deepEqual(ids(view(singles, players, entries)), ["invite:done", "draw:current", "play:todo", "share:todo"]);
    const drawn = generateDraw(singles, entries, players, "seed");
    const live = view(singles, players, drawn.entries, { status: "live", matches: drawn.matches });
    assert.deepEqual(ids(live), ["invite:done", "draw:done", "play:current", "share:todo"]);
    assert.match(organiserSteps(live)[2].detail, /^0 of 6 matches played/);
    const over = view(singles, players, drawn.entries, { status: "completed", matches: drawn.matches });
    assert.deepEqual(ids(over), ["invite:done", "draw:done", "play:done", "share:current"]);
  });
});

describe("a player's view", () => {
  const doubles = config("table-tennis", "double");
  const players = ["a", "b", "c", "d"].map((id) => person(id));

  it("knows if they're out, waiting, short of a partner or set", () => {
    assert.equal(myStatus(view(doubles, players, [])).kind, "out");
    const me = { viewer: { isAdmin: false, isOwner: false, playerId: "a" } };
    assert.equal(myStatus(view(doubles, players, [], me)).kind, "waiting");
    const half: Entry[] = [{ id: "p1", name: "A's pair", playerIds: ["a"], seed: null, group: null }];
    const short = myStatus(view(doubles, players, half, me));
    assert.equal(short.kind, "needsPartner");
    const full: Entry[] = [{ id: "p1", name: "A / B", playerIds: ["a", "b"], seed: null, group: null }];
    const set = myStatus(view(doubles, players, full, me));
    assert.ok(set.kind === "grouped" && set.partners[0].name === "B");
  });

  it("shows their next match and record after the draw", () => {
    const singles = config("table-tennis", "single");
    const entries = players.map((p) => ({ id: `s-${p.id}`, name: p.name, playerIds: [p.id], seed: null, group: null }));
    const drawn = generateDraw(singles, entries, players, "seed");
    const me = { viewer: { isAdmin: false, isOwner: false, playerId: "a" } };
    const before = myMatches(view(singles, players, drawn.entries, { ...me, status: "live", matches: drawn.matches }))!;
    assert.ok(before.next, "has a next match");
    assert.deepEqual([before.won, before.lost], [0, 0]);
    // Play it: A wins 3-0.
    const aSide = before.next!.a === "s-a";
    const games: [number, number][] = [[11, 3], [11, 4], [11, 5]];
    const played = submitResult(drawn.matches, drawn.entries, singles, before.next!.id, { result: { games: aSide ? games : games.map(([x, y]) => [y, x] as [number, number]) } });
    assert.ok(played.ok, played.ok ? "" : played.error);
    const after = myMatches(view(singles, players, drawn.entries, { ...me, status: "live", matches: played.ok ? played.matches : [] }))!;
    assert.equal(after.won, 1);
    assert.notEqual(after.next?.id, before.next!.id);
    assert.equal(myMatches(view(singles, players, drawn.entries, { status: "live", matches: played.ok ? played.matches : [] })), null, "not playing: nothing to show");
  });
});
