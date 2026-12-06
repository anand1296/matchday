import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { defaultConfigFor } from "../src/engine/config.ts";
import { generateDraw, submitResult } from "../src/engine/index.ts";
import { BUILTIN_SPORTS } from "../src/catalog/index.ts";
import { createLocalApi } from "../src/platform/localApi.ts";
import { ApiError, type Api } from "../src/platform/types.ts";

const sport = (id: string) => BUILTIN_SPORTS.find((s) => s.id === id)!;

function memory() {
  const data = new Map<string, string>();
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
}

/** Two "browsers" sharing one database, each with its own signed-in user. */
function world() {
  const storage = memory();
  const clock = { now: Date.parse("2026-12-06T10:00:00Z") };
  const make = () => createLocalApi(storage, () => clock.now);
  return { storage, clock, make };
}

const deadline = (clock: { now: number }, hours: number) => new Date(clock.now + hours * 3600_000).toISOString();

async function rejects(p: Promise<unknown>, code?: string) {
  await assert.rejects(p, (e: unknown) => e instanceof ApiError && (!code || e.code === code));
}

describe("accounts", () => {
  let api: Api;
  beforeEach(() => {
    api = world().make();
  });
  it("signs up with name, username and date of birth only", async () => {
    const user = await api.signUp({ name: "Asha", username: "Asha_K", dob: "1995-03-04", sports: [] });
    assert.equal(user.username, "asha_k");
    assert.equal(user.email, null);
    assert.equal((await api.bootstrap()).user?.id, user.id);
  });
  it("signs in with username and date of birth, not with a wrong date", async () => {
    await api.signUp({ name: "Asha", username: "asha", dob: "1995-03-04", sports: [] });
    await api.signOut();
    await rejects(api.signIn("asha", "1995-03-05"), "invalid_login");
    const user = await api.signIn("@Asha", "1995-03-04");
    assert.equal(user.name, "Asha");
  });
  it("rejects duplicate usernames and bad dates", async () => {
    await api.signUp({ name: "A", username: "asha", dob: "1995-03-04", sports: [] });
    await rejects(api.signUp({ name: "B", username: "ASHA", dob: "1990-01-01", sports: [] }), "conflict");
    await rejects(api.signUp({ name: "B", username: "bob", dob: "2999-01-01", sports: [] }), "invalid");
    await rejects(api.signUp({ name: "B", username: "bob", dob: "1990-02-31", sports: [] }), "invalid");
    await rejects(api.signUp({ name: "", username: "bob", dob: "1990-02-01", sports: [] }), "invalid");
  });
  it("stores per-sport ratings, with cricket specialisation and per-skill ratings", async () => {
    const user = await api.signUp({
      name: "Ravi",
      username: "ravi",
      dob: "1990-01-01",
      email: "ravi@example.com",
      sports: [
        { sportId: "chess", rating: 7 },
        { sportId: "cricket", rating: 0, specialization: "bowler", skills: { batting: 4, bowling: 8 } },
      ],
    });
    assert.equal(user.sports.find((s) => s.sportId === "chess")!.rating, 7);
    const cricket = user.sports.find((s) => s.sportId === "cricket")!;
    assert.equal(cricket.rating, 6);
    assert.equal(cricket.specialization, "bowler");
  });
  it("requires both cricket skills and a specialisation", async () => {
    await rejects(api.signUp({ name: "R", username: "ravi", dob: "1990-01-01", sports: [{ sportId: "cricket", rating: 5 }] }), "invalid");
    await rejects(api.signUp({ name: "R", username: "ravi", dob: "1990-01-01", sports: [{ sportId: "chess", rating: 11 }] }), "invalid");
  });
  it("creates custom games for anyone signed in, with their own rating", async () => {
    await rejects(api.createSport({ ...sport("football"), name: "Kabaddi" }), "signed_out");
    const user = await api.signUp({ name: "A", username: "asha", dob: "1995-03-04", sports: [] });
    const kabaddi = await api.createSport({ ...sport("football"), name: "Kabaddi", id: "ignored", emoji: "🤼" });
    assert.equal(kabaddi.id, "custom-kabaddi");
    assert.equal(kabaddi.createdBy, user.id);
    const updated = await api.saveSports([{ sportId: "custom-kabaddi", rating: 6 }]);
    assert.equal(updated.sports[0].rating, 6);
    await rejects(api.createSport({ ...sport("football"), name: "kabaddi" }), "conflict");
  });
});

describe("tournament permissions and registration", () => {
  const setup = async () => {
    const w = world();
    const admin = w.make();
    const asha = w.make();
    const ravi = w.make();
    // each api object shares storage, so sign in as whoever acts
    const as = async (api: Api, username: string) => void (await api.signIn(username, "1990-01-01"));
    await admin.signUp({ name: "Admin", username: "admin", dob: "1990-01-01", sports: [] });
    await asha.signUp({ name: "Asha", username: "asha", dob: "1990-01-01", sports: [{ sportId: "table-tennis", rating: 8 }] });
    await ravi.signUp({ name: "Ravi", username: "ravi", dob: "1990-01-01", sports: [] });
    const tt = sport("table-tennis");
    await as(admin, "admin");
    const created = await admin.createTournament({
      name: "Office Cup",
      sportId: "table-tennis",
      description: "",
      config: { ...defaultConfigFor(tt, "single"), format: "knockout" },
      registrationDeadline: deadline(w.clock, 24),
      maxEntries: 4,
    });
    return { w, admin, asha, ravi, as, id: created.id };
  };

  it("lets the creator administer, and players only view", async () => {
    const { admin, asha, as, id } = await setup();
    const t = await admin.getTournament(id);
    assert.equal(t.viewer.isAdmin, true);
    await as(asha, "asha");
    const seen = await asha.getTournament(id);
    assert.equal(seen.viewer.isAdmin, false);
    await rejects(asha.saveRoster(id, { players: [], entries: [] }), "forbidden");
    await rejects(asha.startDraw(id, { entries: [], matches: [] }), "forbidden");
    await rejects(asha.saveMatches(id, { upsert: [], remove: [], baseRevision: 1 }), "forbidden");
    await rejects(asha.updateTournament(id, { name: "Hacked" }), "forbidden");
    await rejects(asha.deleteTournament(id), "forbidden");
  });

  it("lets players join and withdraw before the deadline, not after", async () => {
    const { w, asha, as, id } = await setup();
    await as(asha, "asha");
    const joined = await asha.join(id, {});
    assert.equal(joined.players.length, 1);
    assert.equal(joined.entries.length, 1);
    assert.equal(joined.players[0].rating, 8);
    assert.ok(joined.viewer.playerId);
    await rejects(asha.join(id, {}), "conflict");
    const left = await asha.withdraw(id);
    assert.equal(left.players.length, 0);
    assert.equal(left.entries.length, 0);
    await asha.join(id, {});
    w.clock.now += 25 * 3600_000;
    await rejects(asha.withdraw(id), "closed");
    const latecomer = w.make();
    await latecomer.signIn("ravi", "1990-01-01");
    await rejects(latecomer.join(id, {}), "closed");
  });

  it("caps participants", async () => {
    const { w, admin, as, id } = await setup();
    for (const n of ["user1", "user2", "user3", "user4", "user5"]) {
      const a = w.make();
      await a.signUp({ name: n, username: n, dob: "1990-01-01", sports: [] });
      if (n === "user5") await rejects(a.join(id, {}), "full");
      else await a.join(id, {});
    }
    await as(admin, "admin");
    assert.equal((await admin.getTournament(id)).entries.length, 4);
  });

  it("runs the draw and scoring through the admin only, with conflict detection", async () => {
    const { w, admin, asha, ravi, as, id } = await setup();
    await as(asha, "asha");
    await asha.join(id, {});
    await as(ravi, "ravi");
    await ravi.join(id, {});
    await as(admin, "admin");
    const reg = await admin.getTournament(id);
    const draw = generateDraw(reg.config, reg.entries, reg.players, id);
    const live = await admin.startDraw(id, { entries: draw.entries, matches: draw.matches });
    assert.equal(live.status, "live");
    await rejects(admin.startDraw(id, { entries: draw.entries, matches: draw.matches }), "locked");
    await rejects(admin.saveRoster(id, { players: [], entries: [] }), "locked");
    const out = submitResult(live.matches, live.entries, live.config, live.matches[0].id, { result: { games: [[11, 5], [11, 6], [11, 7]] } });
    assert.ok(out.ok);
    await rejects(admin.saveMatches(id, { upsert: out.changed, remove: [], baseRevision: live.revision - 1 }), "conflict");
    const saved = await admin.saveMatches(id, { upsert: out.changed, remove: [], baseRevision: live.revision, status: "completed" });
    assert.equal(saved.matches[0].status, "completed");
    assert.equal(saved.status, "completed");
    await as(asha, "asha");
    await rejects(asha.saveMatches(id, { upsert: out.changed, remove: [], baseRevision: saved.revision }), "forbidden");
    void w;
  });

  it("supports co-admins added by username", async () => {
    const { admin, asha, as, id } = await setup();
    await as(admin, "admin");
    await rejects(admin.addAdmin(id, "nobody"), "not_found");
    const t = await admin.addAdmin(id, "asha");
    assert.equal(t.admins.length, 2);
    await as(asha, "asha");
    assert.equal((await asha.getTournament(id)).viewer.isAdmin, true);
    await as(admin, "admin");
    await rejects(admin.removeAdmin(id, t.ownerId), "invalid");
  });

  it("validates tournament input", async () => {
    const { w, admin } = await setup();
    const tt = sport("table-tennis");
    const base = { name: "X", sportId: "table-tennis", description: "", config: defaultConfigFor(tt, "single"), registrationDeadline: deadline(w.clock, 1), maxEntries: null };
    await rejects(admin.createTournament({ ...base, registrationDeadline: deadline(w.clock, -1) }), "invalid");
    await rejects(admin.createTournament({ ...base, name: " " }), "invalid");
    await rejects(admin.createTournament({ ...base, config: { ...base.config, kind: "double", format: "swiss" } , sportId: "football" }), "invalid");
  });

  it("team tournaments: join a team, start a team, or wait in the pool", async () => {
    const w = world();
    const admin = w.make();
    await admin.signUp({ name: "Admin", username: "admin", dob: "1990-01-01", sports: [] });
    const tt = sport("table-tennis");
    const t = await admin.createTournament({
      name: "Teams", sportId: "table-tennis", description: "",
      config: { ...defaultConfigFor(tt, "team"), teamSize: 2 }, registrationDeadline: deadline(w.clock, 5), maxEntries: null,
    });
    const users = [] as Api[];
    for (const n of ["play1", "play2", "play3", "play4"]) {
      const a = w.make();
      await a.signUp({ name: n, username: n, dob: "1990-01-01", sports: [] });
      users.push(a);
    }
    const names = ["play1", "play2", "play3", "play4"];
    const as = async (i: number) => void (await users[i].signIn(names[i], "1990-01-01"));
    await as(0);
    await users[0].join(t.id, { newEntryName: "Smashers" });
    await as(1);
    await users[1].join(t.id, { entryId: (await users[1].getTournament(t.id)).entries[0].id });
    await as(2);
    await rejects(users[2].join(t.id, { entryId: (await users[2].getTournament(t.id)).entries[0].id }), "full");
    await users[2].join(t.id, {});
    await as(3);
    const view = await users[3].getTournament(t.id);
    assert.equal(view.entries.length, 1);
    assert.equal(view.entries[0].playerIds.length, 2);
    assert.equal(view.players.length, 3);
    await rejects(users[3].join(t.id, { newEntryName: "smashers" }), "conflict");
  });
});

describe("roles: who may create tournaments", () => {
  const input = (clock: { now: number }) => ({
    name: "Cup",
    sportId: "chess",
    description: "",
    config: defaultConfigFor(sport("chess"), "single"),
    registrationDeadline: deadline(clock, 24),
    maxEntries: null,
  });

  it("makes the first account the superadmin and everyone after a plain user", async () => {
    const w = world();
    const boss = await w.make().signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", sports: [] });
    const other = await w.make().signUp({ name: "Other", username: "other", dob: "1990-01-01", sports: [] });
    assert.equal(boss.role, "superadmin");
    assert.equal(other.role, "user");
  });

  it("lets only admins create; players get 403 but can still read and join", async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", sports: [] });
    const t = await boss.createTournament(input(w.clock));
    const player = w.make();
    await player.signUp({ name: "Pat", username: "patty", dob: "1990-01-01", sports: [] });
    await rejects(player.createTournament(input(w.clock)), "forbidden");
    assert.equal((await player.listTournaments()).length, 1);
    const joined = await player.join(t.id, {});
    assert.ok(joined.viewer.playerId);
  });

  it("lets the superadmin grant and revoke admin, and nobody else", async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", sports: [] });
    const pat = w.make();
    const patUser = await pat.signUp({ name: "Pat", username: "patty", dob: "1990-01-01", sports: [] });
    await rejects(pat.listPeople(), "forbidden");
    await rejects(pat.setRole(patUser.id, "admin"), "forbidden");

    await boss.signIn("boss1", "1990-01-01");
    assert.equal((await boss.listPeople()).length, 2);
    assert.equal((await boss.setRole(patUser.id, "admin")).role, "admin");
    await pat.signIn("patty", "1990-01-01");
    const made = await pat.createTournament(input(w.clock));
    assert.ok(made.viewer.isOwner);
    // An admin can't hand out admin rights.
    await rejects(pat.setRole(patUser.id, "user"), "forbidden");

    await boss.signIn("boss1", "1990-01-01");
    assert.equal((await boss.setRole(patUser.id, "user")).role, "user");
    await pat.signIn("patty", "1990-01-01");
    await rejects(pat.createTournament(input(w.clock)), "forbidden");
  });

  it("never lets the superadmin's own role be changed", async () => {
    const w = world();
    const boss = w.make();
    const me = await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", sports: [] });
    await rejects(boss.setRole(me.id, "user"), "invalid");
  });
});
