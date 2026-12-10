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
  /** Simulates an account saved before passwords existed. */
  const forgetPassword = (userId: string) => {
    const db = JSON.parse(storage.getItem("matchday:local:v1")!);
    delete db.passwords[userId];
    storage.setItem("matchday:local:v1", JSON.stringify(db));
  };
  return { storage, clock, make, forgetPassword };
}

const deadline = (clock: { now: number }, hours: number) => new Date(clock.now + hours * 3600_000).toISOString();

const PW = "correct horse battery";

async function rejects(p: Promise<unknown>, code?: string) {
  await assert.rejects(p, (e: unknown) => e instanceof ApiError && (!code || e.code === code));
}

describe("accounts", () => {
  let api: Api;
  beforeEach(() => {
    api = world().make();
  });
  it("signs up with name, username and date of birth only", async () => {
    const user = await api.signUp({ name: "Asha", username: "Asha_K", dob: "1995-03-04", password: PW, sports: [] });
    assert.equal(user.username, "asha_k");
    assert.equal(user.email, null);
    assert.equal((await api.bootstrap()).user?.id, user.id);
  });
  it("signs in with username and date of birth, not with a wrong date", async () => {
    await api.signUp({ name: "Asha", username: "asha", dob: "1995-03-04", password: PW, sports: [] });
    await api.signOut();
    await rejects(api.signIn("asha", "not the password"), "invalid_login");
    await rejects(api.signIn("nobody", PW), "invalid_login");
    await rejects(api.signIn("asha", "1995-03-04"), "invalid_login");
    const user = await api.signIn("@Asha", PW);
    assert.equal(user.name, "Asha");
  });
  it("rejects duplicate usernames and bad dates", async () => {
    await api.signUp({ name: "A", username: "asha", dob: "1995-03-04", password: PW, sports: [] });
    await rejects(api.signUp({ name: "B", username: "ASHA", dob: "1990-01-01", password: PW, sports: [] }), "conflict");
    await rejects(api.signUp({ name: "B", username: "bob", dob: "2999-01-01", password: PW, sports: [] }), "invalid");
    await rejects(api.signUp({ name: "B", username: "bob", dob: "1990-02-31", password: PW, sports: [] }), "invalid");
    await rejects(api.signUp({ name: "", username: "bob", dob: "1990-02-01", password: PW, sports: [] }), "invalid");
  });
  it("stores per-sport ratings, with cricket specialisation and per-skill ratings", async () => {
    const user = await api.signUp({
      name: "Ravi",
      username: "ravi",
      dob: "1990-01-01", password: PW,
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
    await rejects(api.signUp({ name: "R", username: "ravi", dob: "1990-01-01", password: PW, sports: [{ sportId: "cricket", rating: 5 }] }), "invalid");
    await rejects(api.signUp({ name: "R", username: "ravi", dob: "1990-01-01", password: PW, sports: [{ sportId: "chess", rating: 11 }] }), "invalid");
  });
  it("creates custom games for anyone signed in, with their own rating", async () => {
    await rejects(api.createSport({ ...sport("football"), name: "Kabaddi" }), "signed_out");
    const user = await api.signUp({ name: "A", username: "asha", dob: "1995-03-04", password: PW, sports: [] });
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
    const as = async (api: Api, username: string) => void (await api.signIn(username, PW));
    await admin.signUp({ name: "Admin", username: "admin", dob: "1990-01-01", password: PW, sports: [] });
    await asha.signUp({ name: "Asha", username: "asha", dob: "1990-01-01", password: PW, sports: [{ sportId: "table-tennis", rating: 8 }] });
    await ravi.signUp({ name: "Ravi", username: "ravi", dob: "1990-01-01", password: PW, sports: [] });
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
    await latecomer.signIn("ravi", PW);
    await rejects(latecomer.join(id, {}), "closed");
  });

  it("caps participants", async () => {
    const { w, admin, as, id } = await setup();
    for (const n of ["user1", "user2", "user3", "user4", "user5"]) {
      const a = w.make();
      await a.signUp({ name: n, username: n, dob: "1990-01-01", password: PW, sports: [] });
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
    await admin.signUp({ name: "Admin", username: "admin", dob: "1990-01-01", password: PW, sports: [] });
    const tt = sport("table-tennis");
    const t = await admin.createTournament({
      name: "Teams", sportId: "table-tennis", description: "",
      config: { ...defaultConfigFor(tt, "team"), teamSize: 2 }, registrationDeadline: deadline(w.clock, 5), maxEntries: null,
    });
    const users = [] as Api[];
    for (const n of ["play1", "play2", "play3", "play4"]) {
      const a = w.make();
      await a.signUp({ name: n, username: n, dob: "1990-01-01", password: PW, sports: [] });
      users.push(a);
    }
    const names = ["play1", "play2", "play3", "play4"];
    const as = async (i: number) => void (await users[i].signIn(names[i], PW));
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

describe("passwords", () => {
  it("needs a password of at least 8 characters, not the username", async () => {
    const api = world().make();
    await rejects(api.signUp({ name: "A", username: "asha", dob: "1995-03-04", password: "short", sports: [] }), "invalid");
    await rejects(api.signUp({ name: "A", username: "asha_k1", dob: "1995-03-04", password: "ASHA_K1", sports: [] }), "invalid");
  });

  it("date of birth is not a way in once a password exists", async () => {
    const w = world();
    await w.make().signUp({ name: "A", username: "asha", dob: "1995-03-04", password: PW, sports: [] });
    const other = w.make();
    await rejects(other.signIn("asha", "wrong password", "1995-03-04"), "invalid_login");
    await other.signIn("asha", PW);
  });

  it("changing a password needs the current one and replaces it", async () => {
    const w = world();
    const api = w.make();
    await api.signUp({ name: "A", username: "asha", dob: "1995-03-04", password: PW, sports: [] });
    await rejects(api.changePassword("nope nope nope", "a brand new one"), "invalid_login");
    await rejects(api.changePassword(PW, "tiny"), "invalid");
    await api.changePassword(PW, "a brand new one");
    await rejects(w.make().signIn("asha", PW), "invalid_login");
    await w.make().signIn("asha", "a brand new one");
  });

  it("an account from before passwords sets one with its date of birth, once", async () => {
    const w = world();
    const first = w.make();
    const user = await first.signUp({ name: "Old", username: "oldtimer", dob: "1990-01-01", password: PW, sports: [] });
    w.forgetPassword(user.id);
    const api = w.make();
    await rejects(api.signIn("oldtimer", PW), "invalid_login");
    await rejects(api.signIn("oldtimer", PW, "1990-01-02"), "invalid_login");
    await rejects(api.signIn("oldtimer", "tiny", "1990-01-01"), "invalid");
    await api.signIn("oldtimer", "my new password", "1990-01-01");
    await rejects(w.make().signIn("oldtimer", "1990-01-01", "1990-01-01"), "invalid_login");
    await w.make().signIn("oldtimer", "my new password");
  });
});

describe("super admin tools", () => {
  const setup = async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", password: PW, sports: [] });
    const pat = w.make();
    const patUser = await pat.signUp({ name: "Pat", username: "patty", dob: "1990-01-01", password: PW, sports: [] });
    await boss.signIn("boss1", PW);
    return { w, boss, pat, patUser };
  };

  it("adds a person who can sign in with the password they were given", async () => {
    const { w, boss } = await setup();
    const added = await boss.createPerson({ name: "Zed", username: "Zed_1", dob: "1991-02-03", password: "temp password" });
    assert.equal(added.username, "zed_1");
    assert.equal(added.role, "user");
    await w.make().signIn("zed_1", "temp password");
    await boss.signIn("boss1", PW); // the demo shares one browser session, so switch back
    await rejects(boss.createPerson({ name: "Dup", username: "zed_1", dob: "1991-02-03", password: "temp password" }), "conflict");
    await rejects(boss.createPerson({ name: "Weak", username: "weak1", dob: "1991-02-03", password: "x" }), "invalid");
  });

  it("resets anyone's password, including their own", async () => {
    const { w, boss, patUser } = await setup();
    await boss.resetPassword(patUser.id, "reset by boss");
    await rejects(w.make().signIn("patty", PW), "invalid_login");
    await w.make().signIn("patty", "reset by boss");
    await boss.signIn("boss1", PW);
    const me = (await boss.bootstrap()).user!;
    await boss.resetPassword(me.id, "my own new one");
    await w.make().signIn("boss1", "my own new one");
  });

  it("renames anyone, refusing taken names", async () => {
    const { w, boss, patUser } = await setup();
    await rejects(boss.renamePerson(patUser.id, "boss1"), "conflict");
    await rejects(boss.renamePerson(patUser.id, "x"), "invalid");
    const renamed = await boss.renamePerson(patUser.id, "@Pat_New");
    assert.equal(renamed.username, "pat_new");
    await w.make().signIn("pat_new", PW);
    await rejects(w.make().signIn("patty", PW), "invalid_login");
  });

  it("deletes players but never the super admin; others can do none of this", async () => {
    const { boss, pat, patUser } = await setup();
    await pat.signIn("patty", PW);
    await rejects(pat.resetPassword(patUser.id, "hijack attempt"), "forbidden");
    await rejects(pat.createPerson({ name: "Q", username: "qqq", dob: "1990-01-01", password: PW }), "forbidden");
    await rejects(pat.deletePerson(patUser.id), "forbidden");
    await boss.signIn("boss1", PW);
    const me = (await boss.bootstrap()).user!;
    await rejects(boss.deletePerson(me.id), "invalid");
    await boss.deletePerson(patUser.id);
    assert.equal((await boss.listPeople()).some((p) => p.id === patUser.id), false);
    await rejects(boss.deletePerson(patUser.id), "not_found");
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
    const boss = await w.make().signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", password: PW, sports: [] });
    const other = await w.make().signUp({ name: "Other", username: "other", dob: "1990-01-01", password: PW, sports: [] });
    assert.equal(boss.role, "superadmin");
    assert.equal(other.role, "user");
  });

  it("lets only admins create; players get 403 but can still read and join", async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", password: PW, sports: [] });
    const t = await boss.createTournament(input(w.clock));
    const player = w.make();
    await player.signUp({ name: "Pat", username: "patty", dob: "1990-01-01", password: PW, sports: [] });
    await rejects(player.createTournament(input(w.clock)), "forbidden");
    assert.equal((await player.listTournaments()).length, 1);
    const joined = await player.join(t.id, {});
    assert.ok(joined.viewer.playerId);
  });

  it("lets the superadmin grant and revoke admin, and nobody else", async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", password: PW, sports: [] });
    const pat = w.make();
    const patUser = await pat.signUp({ name: "Pat", username: "patty", dob: "1990-01-01", password: PW, sports: [] });
    await rejects(pat.listPeople(), "forbidden");
    await rejects(pat.setRole(patUser.id, "admin"), "forbidden");

    await boss.signIn("boss1", PW);
    assert.equal((await boss.listPeople()).length, 2);
    assert.equal((await boss.setRole(patUser.id, "admin")).role, "admin");
    await pat.signIn("patty", PW);
    const made = await pat.createTournament(input(w.clock));
    assert.ok(made.viewer.isOwner);
    // An admin can't hand out admin rights.
    await rejects(pat.setRole(patUser.id, "user"), "forbidden");

    await boss.signIn("boss1", PW);
    assert.equal((await boss.setRole(patUser.id, "user")).role, "user");
    await pat.signIn("patty", PW);
    await rejects(pat.createTournament(input(w.clock)), "forbidden");
  });

  it("never lets the superadmin's own role be changed", async () => {
    const w = world();
    const boss = w.make();
    const me = await boss.signUp({ name: "Boss", username: "boss1", dob: "1990-01-01", password: PW, sports: [] });
    await rejects(boss.setRole(me.id, "user"), "invalid");
  });
});

describe("organisers add registered players", () => {
  const setup = async () => {
    const w = world();
    const boss = w.make();
    await boss.signUp({ name: "Boss", username: "boss", dob: "1990-01-01", password: PW, sports: [] });
    const others = w.make();
    await others.signUp({ name: "Rohit Keeper", username: "rohit_k", dob: "1990-01-01", password: PW, sports: [{ sportId: "cricket", rating: 0, specialization: "wicket-keeper", skills: { batting: 8, bowling: 3 } }] });
    await others.signUp({ name: "Bumrah Fan", username: "bowls_fast", dob: "1990-01-01", password: PW, sports: [{ sportId: "cricket", rating: 0, specialization: "bowler", skills: { batting: 3, bowling: 9 } }] });
    await others.signUp({ name: "Casual Carl", username: "carl", dob: "1990-01-01", password: PW, sports: [] });
    await boss.signIn("boss", PW);
    const cricket = sport("cricket");
    const created = await boss.createTournament({
      name: "Box Cricket",
      sportId: "cricket",
      description: "",
      config: { ...defaultConfigFor(cricket, "team"), teamSize: 5 },
      registrationDeadline: deadline(w.clock, 24),
      maxEntries: null,
    });
    const people = await boss.listPeople();
    const idOf = (username: string) => people.find((p) => p.username === username)!.id;
    return { w, boss, others, id: created.id, idOf };
  };

  it("allows a 5-a-side cricket tournament", async () => {
    const { boss, id } = await setup();
    assert.equal((await boss.getTournament(id)).config.teamSize, 5);
  });

  it("searches people by name or username, usernames that start with the query first", async () => {
    const { boss, id } = await setup();
    assert.deepEqual((await boss.listCandidates(id, "")).map((c) => c.username).sort(), ["boss", "bowls_fast", "carl", "rohit_k"]);
    assert.deepEqual((await boss.listCandidates(id, "@ro")).map((c) => c.username), ["rohit_k"]);
    assert.deepEqual((await boss.listCandidates(id, "fan")).map((c) => c.username), ["bowls_fast"]);
    const keeper = (await boss.listCandidates(id, "rohit"))[0];
    assert.equal(keeper.specialization, "wicket-keeper");
    assert.deepEqual(keeper.skills, { batting: 8, bowling: 3 });
    assert.equal(keeper.rating, 5.5);
    assert.equal((await boss.listCandidates(id, "carl"))[0].rating, null);
  });

  it("adds them linked to their accounts with role and ratings, skipping anyone already in", async () => {
    const { boss, id, idOf } = await setup();
    const view = await boss.addPlayers(id, [idOf("rohit_k"), idOf("bowls_fast"), idOf("rohit_k")]);
    assert.equal(view.players.length, 2);
    const rohit = view.players.find((p) => p.username === "rohit_k")!;
    assert.equal(rohit.userId, idOf("rohit_k"));
    assert.equal(rohit.specialization, "wicket-keeper");
    assert.equal(rohit.rating, 5.5);
    assert.equal(view.entries.length, 0, "team tournaments: added players wait in the pool to be balanced");
    const again = await boss.addPlayers(id, [idOf("rohit_k"), idOf("carl")]);
    assert.equal(again.players.length, 3);
    assert.deepEqual((await boss.listCandidates(id, "")).map((c) => c.username), ["boss"], "people already in aren't offered again");
  });

  it("is for organisers only, and only before the draw", async () => {
    const { boss, others, id, idOf } = await setup();
    await others.signIn("carl", PW);
    await rejects(others.listCandidates(id, ""), "forbidden");
    await rejects(others.addPlayers(id, [idOf("carl")]), "forbidden");
    await boss.signIn("boss", PW);
    await rejects(boss.addPlayers(id, []), "invalid");
    await rejects(boss.addPlayers(id, ["u_nobody"]), "not_found");
  });

  it("checks guests' roles and skills, and works the rating out from the skills", async () => {
    const { boss, id } = await setup();
    const guest = (patch: object) => ({ id: "g1", userId: null, username: null, name: "Guest", rating: null, joinedAt: new Date().toISOString(), ...patch });
    await rejects(boss.saveRoster(id, { players: [guest({ specialization: "goalkeeper" })], entries: [] }), "invalid");
    await rejects(boss.saveRoster(id, { players: [guest({ skills: { batting: 7 } })], entries: [] }), "invalid");
    await rejects(boss.saveRoster(id, { players: [guest({ skills: { batting: 7, bowling: 11 } })], entries: [] }), "invalid");
    const view = await boss.saveRoster(id, { players: [guest({ specialization: "all-rounder", skills: { batting: 7, bowling: 6 } })], entries: [] });
    assert.equal(view.players[0].rating, 6.5);
  });

  it("doesn't let a roster edit attach someone's account to a guest", async () => {
    const { boss, id, idOf } = await setup();
    const view = await boss.saveRoster(id, { players: [{ id: "g1", userId: idOf("carl"), username: "carl", name: "Fake Carl", rating: null, joinedAt: new Date().toISOString() }], entries: [] });
    assert.equal(view.players[0].userId, null);
  });
});

describe("when and where a tournament is played", () => {
  const setup = async () => {
    const w = world();
    const api = w.make();
    await api.signUp({ name: "Boss", username: "boss", dob: "1990-01-01", password: PW, sports: [] });
    const tt = sport("table-tennis");
    const base = { name: "Friday TT", sportId: "table-tennis", description: "", config: defaultConfigFor(tt, "double"), registrationDeadline: deadline(w.clock, 24), maxEntries: null };
    return { w, api, base };
  };

  it("saves start, end and venue, and shows them in the list", async () => {
    const { w, api, base } = await setup();
    const t = await api.createTournament({ ...base, startsAt: deadline(w.clock, 28), endsAt: deadline(w.clock, 29), venue: " Club hall " });
    assert.equal(t.startsAt, deadline(w.clock, 28));
    assert.equal(t.venue, "Club hall");
    const [summary] = await api.listTournaments();
    assert.equal(summary.startsAt, deadline(w.clock, 28));
    assert.equal(summary.venue, "Club hall");
  });

  it("is optional", async () => {
    const { api, base } = await setup();
    const t = await api.createTournament(base);
    assert.equal(t.startsAt, null);
    assert.equal(t.endsAt, null);
    assert.equal(t.venue, "");
  });

  it("refuses a start before registration closes, or an end before the start", async () => {
    const { w, api, base } = await setup();
    await rejects(api.createTournament({ ...base, startsAt: deadline(w.clock, 12) }), "invalid");
    await rejects(api.createTournament({ ...base, startsAt: deadline(w.clock, 30), endsAt: deadline(w.clock, 29) }), "invalid");
    await rejects(api.createTournament({ ...base, endsAt: deadline(w.clock, 29) }), "invalid");
  });

  it("can be changed or cleared later", async () => {
    const { w, api, base } = await setup();
    const t = await api.createTournament({ ...base, startsAt: deadline(w.clock, 28), venue: "Club hall" });
    const moved = await api.updateTournament(t.id, { startsAt: deadline(w.clock, 30), endsAt: deadline(w.clock, 31) });
    assert.equal(moved.endsAt, deadline(w.clock, 31));
    assert.equal(moved.venue, "Club hall", "fields left out stay as they were");
    await rejects(api.updateTournament(t.id, { registrationDeadline: deadline(w.clock, 32) }), "invalid");
    const cleared = await api.updateTournament(t.id, { startsAt: null, endsAt: null, venue: "" });
    assert.equal(cleared.startsAt, null);
    assert.equal(cleared.venue, "");
  });
});
