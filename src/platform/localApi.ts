import { removePlayer } from "../engine/roster.ts";
import type { Entry, Match, Player, SportDef, TournamentDoc } from "../engine/types.ts";
import { BUILTIN_SPORTS } from "../catalog/index.ts";
import { shortId, slugify, uid } from "../lib/ids.ts";
import { normaliseRating, type SportRating } from "../lib/ratings.ts";
import {
  ApiError,
  type Api,
  type Bootstrap,
  type CreateTournamentInput,
  type CustomSportInput,
  type DrawInput,
  type JoinOptions,
  type MatchPatch,
  type PersonSummary,
  canCreateTournaments,
  type RosterInput,
  type SignUpInput,
  type TournamentSummary,
  type TournamentView,
  type UpdateTournamentInput,
  type User,
} from "./types.ts";
import { checkPassword, hashPassword } from "../lib/password.ts";
import { USERNAME_RE, normaliseUsername, passwordProblem, scheduleProblem, validateIdentity, validateSports, validateTournamentInput } from "./validate.ts";

interface Db {
  users: User[];
  /** Password hashes by user id. Kept apart from User so they never reach the UI. */
  passwords?: Record<string, string>;
  sessionUserId: string | null;
  sports: SportDef[];
  tournaments: TournamentDoc[];
}

const KEY = "matchday:local:v1";

/** The same rules as the Go API, running against localStorage so the app works without a server. */
/** A person's rating, role and skill ratings for one sport, from their profile. */
function profileFor(sport: SportDef, user: User): Pick<Player, "rating" | "specialization" | "skills"> {
  const mine = user.sports.find((s) => s.sportId === sport.id);
  if (!mine) return { rating: null, specialization: null, skills: null };
  const r = normaliseRating(sport, mine);
  return { rating: r.rating, specialization: r.specialization ?? null, skills: r.skills ?? null };
}

/** Checks a roster player's role and skills against the sport; the overall rating follows the skills. */
function checkProfile(sport: SportDef, p: Player): Player {
  if (p.specialization && !sport.specializations.some((s) => s.id === p.specialization)) {
    throw new ApiError(`${p.name} has a role ${sport.name} doesn't have.`, "invalid");
  }
  if (p.rating !== null && (p.rating < 1 || p.rating > 10)) throw new ApiError("Ratings are between 1 and 10.", "invalid");
  if (!p.skills || Object.keys(p.skills).length === 0) return { ...p, skills: null };
  if (!sport.skills.length) throw new ApiError(`${sport.name} has no separate skill ratings.`, "invalid");
  const values = sport.skills.map((s) => p.skills![s.id]);
  if (values.some((v) => !Number.isInteger(v) || v < 1 || v > 10) || Object.keys(p.skills).length !== sport.skills.length) {
    throw new ApiError(`${p.name}: rate each skill from 1 to 10.`, "invalid");
  }
  return { ...p, rating: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10 };
}

export function createLocalApi(storage: Pick<Storage, "getItem" | "setItem"> = localStorage, now: () => number = Date.now): Api {
  const read = (): Db => {
    try {
      const raw = storage.getItem(KEY);
      if (raw) {
        const db = JSON.parse(raw) as Db;
        // Data saved before roles existed: the first account becomes the superadmin.
        if (db.users.some((u) => !u.role)) {
          db.users = db.users.map((u, i) => (u.role ? u : { ...u, role: i === 0 ? "superadmin" : "user" }));
        }
        // Tournaments saved before schedules existed.
        db.tournaments = db.tournaments.map((t) => ({ ...t, startsAt: t.startsAt ?? null, endsAt: t.endsAt ?? null, venue: t.venue ?? "" }));
        return db;
      }
    } catch {
      /* fall through to an empty database */
    }
    return { users: [], sessionUserId: null, sports: [], tournaments: [] };
  };
  const write = (db: Db) => storage.setItem(KEY, JSON.stringify(db));
  const allSports = (db: Db): SportDef[] => [...BUILTIN_SPORTS, ...db.sports];
  const me = (db: Db): User | null => db.users.find((u) => u.id === db.sessionUserId) ?? null;
  const requireUser = (db: Db): User => {
    const user = me(db);
    if (!user) throw new ApiError("Please sign in first.", "signed_out", 401);
    return user;
  };
  const requireSuperadmin = (db: Db): User => {
    const user = requireUser(db);
    if (user.role !== "superadmin") throw new ApiError("Only the super admin can do that.", "forbidden", 403);
    return user;
  };
  const person = (u: User): PersonSummary => ({ id: u.id, name: u.name, username: u.username, role: u.role, createdAt: u.createdAt });
  const find = (db: Db, id: string): TournamentDoc => {
    const t = db.tournaments.find((x) => x.id === id);
    if (!t) throw new ApiError("Tournament not found.", "not_found", 404);
    return t;
  };
  const isAdmin = (t: TournamentDoc, user: User | null) => !!user && t.admins.some((a) => a.userId === user.id);
  const requireAdmin = (db: Db, t: TournamentDoc): User => {
    const user = requireUser(db);
    if (!isAdmin(t, user)) throw new ApiError("Only the organisers of this tournament can do that.", "forbidden", 403);
    return user;
  };
  const view = (db: Db, t: TournamentDoc): TournamentView => {
    const user = me(db);
    const owner = db.users.find((u) => u.id === t.ownerId);
    return {
      ...t,
      ownerName: owner?.name ?? "Organiser",
      viewer: {
        isAdmin: isAdmin(t, user),
        isOwner: !!user && t.ownerId === user.id,
        playerId: (user && t.players.find((p) => p.userId === user.id)?.id) || null,
      },
    };
  };
  const save = (db: Db, t: TournamentDoc): TournamentView => {
    const next = { ...t, revision: t.revision + 1 };
    db.tournaments = db.tournaments.map((x) => (x.id === t.id ? next : x));
    write(db);
    return view(db, next);
  };
  const registrationOpen = (t: TournamentDoc) =>
    t.status === "registration" && new Date(t.registrationDeadline).getTime() > now();

  const api: Api = {
    mode: "local",

    async bootstrap(): Promise<Bootstrap> {
      const db = read();
      return { user: me(db), customSports: db.sports };
    },

    async signUp(input: SignUpInput) {
      const db = read();
      const id = validateIdentity(input);
      if (db.users.some((u) => u.username === id.username)) {
        throw new ApiError("That username is taken. Try another.", "conflict", 409);
      }
      const weak = passwordProblem(input.password, id.username);
      if (weak) throw new ApiError(weak, "invalid", 400);
      const sports = validateSports(input.sports, allSports(db)).map((s) =>
        normaliseRating(allSports(db).find((x) => x.id === s.sportId)!, s),
      );
      // Demo mode has no site owner, so whoever creates the first account is the superadmin.
      const role = db.users.some((u) => u.role === "superadmin") ? "user" : "superadmin";
      const user: User = { id: uid("u"), role, ...id, createdAt: new Date(now()).toISOString(), sports };
      db.users.push(user);
      db.passwords = { ...db.passwords, [user.id]: await hashPassword(input.password) };
      db.sessionUserId = user.id;
      write(db);
      return user;
    },

    async signIn(username, password, dob) {
      const db = read();
      const bad = new ApiError("We couldn't sign you in with that username and password.", "invalid_login", 401);
      const user = db.users.find((u) => u.username === normaliseUsername(username));
      if (!user) throw bad;
      const hash = db.passwords?.[user.id];
      if (hash) {
        if (!(await checkPassword(password, hash))) throw bad;
      } else {
        // An account from before passwords: their date of birth, once, lets them set one.
        if (dob !== user.dob) {
          throw new ApiError(
            "We couldn't sign you in. If you joined before passwords existed, tick \"I don't have a password yet\" and add your date of birth.",
            "invalid_login",
            401,
          );
        }
        const weak = passwordProblem(password, user.username);
        if (weak) throw new ApiError(weak, "invalid", 400);
        db.passwords = { ...db.passwords, [user.id]: await hashPassword(password) };
      }
      db.sessionUserId = user.id;
      write(db);
      return user;
    },

    async changePassword(current, next) {
      const db = read();
      const user = requireUser(db);
      if (!(await checkPassword(current, db.passwords?.[user.id]))) {
        throw new ApiError("Your current password isn't right.", "invalid_login", 403);
      }
      const weak = passwordProblem(next, user.username);
      if (weak) throw new ApiError(weak, "invalid", 400);
      db.passwords = { ...db.passwords, [user.id]: await hashPassword(next) };
      write(db);
    },

    async signOut() {
      const db = read();
      db.sessionUserId = null;
      write(db);
    },

    async listPeople() {
      const db = read();
      const user = requireUser(db);
      if (user.role !== "superadmin") throw new ApiError("Only the super admin can do that.", "forbidden", 403);
      return db.users.map(person);
    },

    async setRole(userId, role) {
      const db = read();
      const user = requireUser(db);
      if (user.role !== "superadmin") throw new ApiError("Only the super admin can do that.", "forbidden", 403);
      if (role !== "user" && role !== "admin") throw new ApiError("Unknown role.", "invalid", 400);
      const target = db.users.find((u) => u.id === userId);
      if (!target) throw new ApiError("No such person.", "not_found", 404);
      if (target.role === "superadmin") throw new ApiError("The super admin's role can't be changed.", "invalid", 400);
      const updated = { ...target, role };
      db.users = db.users.map((u) => (u.id === userId ? updated : u));
      write(db);
      return person(updated);
    },

    async createPerson(input) {
      const db = read();
      requireSuperadmin(db);
      const id = validateIdentity({ ...input });
      if (db.users.some((u) => u.username === id.username)) throw new ApiError("That username is taken. Try another.", "conflict", 409);
      const weak = passwordProblem(input.password, id.username);
      if (weak) throw new ApiError(weak, "invalid", 400);
      const user: User = { id: uid("u"), role: "user", ...id, createdAt: new Date(now()).toISOString(), sports: [] };
      db.users.push(user);
      db.passwords = { ...db.passwords, [user.id]: await hashPassword(input.password) };
      write(db);
      return person(user);
    },

    async resetPassword(userId, password) {
      const db = read();
      requireSuperadmin(db);
      const target = db.users.find((u) => u.id === userId);
      if (!target) throw new ApiError("No such person.", "not_found", 404);
      const weak = passwordProblem(password, target.username);
      if (weak) throw new ApiError(weak, "invalid", 400);
      db.passwords = { ...db.passwords, [userId]: await hashPassword(password) };
      write(db);
    },

    async renamePerson(userId, username) {
      const db = read();
      requireSuperadmin(db);
      const name = normaliseUsername(username);
      if (!USERNAME_RE.test(name)) throw new ApiError("Usernames are 3-24 letters, numbers, dots, dashes or underscores.", "invalid", 400);
      const target = db.users.find((u) => u.id === userId);
      if (!target) throw new ApiError("No such person.", "not_found", 404);
      if (db.users.some((u) => u.username === name && u.id !== userId)) throw new ApiError("That username is taken. Try another.", "conflict", 409);
      const updated = { ...target, username: name };
      db.users = db.users.map((u) => (u.id === userId ? updated : u));
      db.tournaments = db.tournaments.map((t) => ({ ...t, players: t.players.map((p) => (p.userId === userId ? { ...p, username: name } : p)) }));
      write(db);
      return person(updated);
    },

    async deletePerson(userId) {
      const db = read();
      const me = requireSuperadmin(db);
      if (userId === me.id) throw new ApiError("The super admin's own account can't be deleted here.", "invalid", 400);
      const target = db.users.find((u) => u.id === userId);
      if (!target) throw new ApiError("No such person.", "not_found", 404);
      if (target.role === "superadmin") throw new ApiError("The super admin's account can't be deleted.", "invalid", 400);
      db.users = db.users.filter((u) => u.id !== userId);
      if (db.passwords) delete db.passwords[userId];
      db.tournaments = db.tournaments
        .filter((t) => t.ownerId !== userId)
        .map((t) => ({
          ...t,
          admins: t.admins.filter((a) => a.userId !== userId),
          players: t.players.map((p) => (p.userId === userId ? { ...p, userId: null, username: null } : p)),
        }));
      write(db);
    },

    async updateProfile(patch) {
      const db = read();
      const user = requireUser(db);
      const id = validateIdentity({
        name: patch.name ?? user.name,
        username: user.username,
        dob: user.dob,
        email: patch.email === undefined ? user.email : patch.email,
        phone: patch.phone === undefined ? user.phone : patch.phone,
      });
      const updated = { ...user, name: id.name, email: id.email, phone: id.phone };
      db.users = db.users.map((u) => (u.id === user.id ? updated : u));
      write(db);
      return updated;
    },

    async saveSports(sports: SportRating[]) {
      const db = read();
      const user = requireUser(db);
      const checked = validateSports(sports, allSports(db)).map((s) => normaliseRating(allSports(db).find((x) => x.id === s.sportId)!, s));
      const updated = { ...user, sports: checked };
      db.users = db.users.map((u) => (u.id === user.id ? updated : u));
      write(db);
      return updated;
    },

    async deleteAccount() {
      const db = read();
      const user = requireUser(db);
      db.users = db.users.filter((u) => u.id !== user.id);
      db.sessionUserId = null;
      // Their tournaments go too; in other tournaments they remain as a plain name.
      db.tournaments = db.tournaments
        .filter((t) => t.ownerId !== user.id)
        .map((t) => ({
          ...t,
          admins: t.admins.filter((a) => a.userId !== user.id),
          players: t.players.map((p) => (p.userId === user.id ? { ...p, userId: null, username: null } : p)),
        }));
      write(db);
    },

    async createSport(input: CustomSportInput) {
      const db = read();
      const user = requireUser(db);
      const name = input.name.trim();
      if (!name || name.length > 40) throw new ApiError("Give the game a name (up to 40 characters).", "invalid");
      const id = `custom-${slugify(name)}`;
      if (allSports(db).some((s) => s.id === id || s.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError("A game with that name already exists.", "conflict", 409);
      }
      if (input.participantKinds.length === 0) throw new ApiError("Choose who can play (singles, doubles or teams).", "invalid");
      if (input.formats.length === 0) throw new ApiError("Choose at least one tournament format.", "invalid");
      const sport: SportDef = { ...input, id, name, builtin: false, createdBy: user.id };
      db.sports.push(sport);
      write(db);
      return sport;
    },

    async deleteSport(id) {
      const db = read();
      const user = requireUser(db);
      const sport = db.sports.find((s) => s.id === id);
      if (!sport) throw new ApiError("Game not found.", "not_found", 404);
      if (sport.createdBy !== user.id) throw new ApiError("Only its creator can delete this game.", "forbidden", 403);
      if (db.tournaments.some((t) => t.sportId === id)) throw new ApiError("Tournaments use this game, so it can't be deleted.", "conflict", 409);
      db.sports = db.sports.filter((s) => s.id !== id);
      db.users = db.users.map((u) => ({ ...u, sports: u.sports.filter((s) => s.sportId !== id) }));
      write(db);
    },

    async listTournaments(): Promise<TournamentSummary[]> {
      const db = read();
      return db.tournaments
        .map((t) => ({
          id: t.id,
          name: t.name,
          sportId: t.sportId,
          status: t.status,
          kind: t.config.kind,
          format: t.config.format,
          participants: t.entries.length,
          registrationDeadline: t.registrationDeadline,
          startsAt: t.startsAt,
          endsAt: t.endsAt,
          venue: t.venue,
          ownerName: db.users.find((u) => u.id === t.ownerId)?.name ?? "Organiser",
          createdAt: t.createdAt,
        }))
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
    },

    async getTournament(id) {
      const db = read();
      return view(db, find(db, id));
    },

    async createTournament(input: CreateTournamentInput) {
      const db = read();
      const user = requireUser(db);
      if (!canCreateTournaments(user)) {
        throw new ApiError("Only admins can create tournaments. You can join and follow any tournament.", "forbidden", 403);
      }
      const sport = allSports(db).find((s) => s.id === input.sportId);
      const { name } = validateTournamentInput(input, sport, now());
      const t: TournamentDoc = {
        id: shortId(6),
        name,
        sportId: input.sportId,
        ownerId: user.id,
        admins: [{ userId: user.id, username: user.username }],
        status: "registration",
        config: input.config,
        registrationDeadline: input.registrationDeadline,
        maxEntries: input.maxEntries,
        description: input.description.trim().slice(0, 500),
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        venue: (input.venue ?? "").trim().slice(0, 120),
        createdAt: new Date(now()).toISOString(),
        revision: 1,
        players: [],
        entries: [],
        matches: [],
      };
      db.tournaments.push(t);
      write(db);
      return view(db, t);
    },

    async updateTournament(id, patch: UpdateTournamentInput) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      const next = { ...t };
      if (patch.name !== undefined) {
        const name = patch.name.trim();
        if (!name || name.length > 80) throw new ApiError("Give the tournament a name (up to 80 characters).", "invalid");
        next.name = name;
      }
      if (patch.description !== undefined) next.description = patch.description.trim().slice(0, 500);
      if (patch.registrationDeadline !== undefined) {
        if (Number.isNaN(new Date(patch.registrationDeadline).getTime())) throw new ApiError("Choose a valid deadline.", "invalid");
        next.registrationDeadline = patch.registrationDeadline;
      }
      if (patch.maxEntries !== undefined) {
        if (patch.maxEntries !== null && (!Number.isInteger(patch.maxEntries) || patch.maxEntries < 2 || patch.maxEntries > 256)) {
          throw new ApiError("The participant limit must be between 2 and 256.", "invalid");
        }
        next.maxEntries = patch.maxEntries;
      }
      if (patch.startsAt !== undefined) next.startsAt = patch.startsAt;
      if (patch.endsAt !== undefined) next.endsAt = patch.endsAt;
      if (patch.venue !== undefined) next.venue = patch.venue.trim().slice(0, 120);
      const schedule = scheduleProblem(next.startsAt, next.endsAt, next.registrationDeadline, next.status === "registration");
      if (schedule) throw new ApiError(schedule, "invalid");
      return save(db, next);
    },

    async deleteTournament(id) {
      const db = read();
      const t = find(db, id);
      const user = requireUser(db);
      if (t.ownerId !== user.id) throw new ApiError("Only the creator can delete a tournament.", "forbidden", 403);
      db.tournaments = db.tournaments.filter((x) => x.id !== id);
      write(db);
    },

    async addAdmin(id, username) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      const target = db.users.find((u) => u.username === normaliseUsername(username));
      if (!target) throw new ApiError("No one has that username yet.", "not_found", 404);
      if (t.admins.some((a) => a.userId === target.id)) return view(db, t);
      return save(db, { ...t, admins: [...t.admins, { userId: target.id, username: target.username }] });
    },

    async removeAdmin(id, userId) {
      const db = read();
      const t = find(db, id);
      const user = requireAdmin(db, t);
      if (userId === t.ownerId) throw new ApiError("The creator always stays an organiser.", "invalid");
      if (userId !== user.id && t.ownerId !== user.id) throw new ApiError("Only the creator can remove other organisers.", "forbidden", 403);
      return save(db, { ...t, admins: t.admins.filter((a) => a.userId !== userId) });
    },

    async join(id, options: JoinOptions) {
      const db = read();
      const t = find(db, id);
      const user = requireUser(db);
      if (!registrationOpen(t)) throw new ApiError("Registration is closed for this tournament.", "closed", 409);
      if (t.players.some((p) => p.userId === user.id)) throw new ApiError("You've already joined.", "conflict", 409);
      const sport = allSports(db).find((s) => s.id === t.sportId)!;
      const player: Player = {
        id: uid("p"),
        userId: user.id,
        username: user.username,
        name: user.name,
        ...profileFor(sport, user),
        joinedAt: new Date(now()).toISOString(),
      };
      const full = () => {
        if (t.maxEntries !== null && t.entries.length >= t.maxEntries) throw new ApiError("This tournament is full.", "full", 409);
      };
      let entries: Entry[] = t.entries;
      if (t.config.kind === "single") {
        full();
        entries = [...entries, { id: uid("e"), name: user.name, playerIds: [player.id], seed: null, group: null }];
      } else if (options.entryId) {
        const target = entries.find((e) => e.id === options.entryId);
        if (!target) throw new ApiError("That team doesn't exist.", "not_found", 404);
        const cap = t.config.kind === "double" ? 2 : t.config.teamSize;
        if (target.playerIds.length >= cap) throw new ApiError(`${target.name} is full.`, "full", 409);
        entries = entries.map((e) => (e.id === target.id ? { ...e, playerIds: [...e.playerIds, player.id], name: t.config.kind === "double" ? `${e.name} / ${player.name}` : e.name } : e));
      } else if (options.newEntryName?.trim()) {
        full();
        const name = options.newEntryName.trim().slice(0, 40);
        if (entries.some((e) => e.name.toLowerCase() === name.toLowerCase())) throw new ApiError("That name is already taken.", "conflict", 409);
        entries = [...entries, { id: uid("e"), name, playerIds: [player.id], seed: null, group: null }];
      }
      return save(db, { ...t, players: [...t.players, player], entries });
    },

    async withdraw(id) {
      const db = read();
      const t = find(db, id);
      const user = requireUser(db);
      const player = t.players.find((p) => p.userId === user.id);
      if (!player) throw new ApiError("You haven't joined this tournament.", "not_found", 404);
      if (!registrationOpen(t)) throw new ApiError("Registration has closed. Ask an organiser to remove you.", "closed", 409);
      const next = removePlayer(t.config, t.players, t.entries, player.id);
      return save(db, { ...t, ...next });
    },

    async saveRoster(id, roster: RosterInput) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      if (t.status !== "registration") throw new ApiError("The draw has been made; the roster is locked.", "locked", 409);
      const playerIds = new Set(roster.players.map((p) => p.id));
      if (playerIds.size !== roster.players.length) throw new ApiError("Duplicate player ids.", "invalid");
      const sport = allSports(db).find((s) => s.id === t.sportId)!;
      const existing = new Map(t.players.map((p) => [p.id, p]));
      // Guests belong to the organiser; accounts keep their own identity (as on the server).
      const players = roster.players.map((p) => {
        const old = existing.get(p.id);
        return checkProfile(sport, { ...p, userId: old?.userId ?? null, username: old?.username ?? null });
      });
      const placed = new Set<string>();
      for (const e of roster.entries) {
        for (const pid of e.playerIds) {
          if (!playerIds.has(pid)) throw new ApiError(`${e.name} refers to an unknown player.`, "invalid");
          if (placed.has(pid)) throw new ApiError("A player can only be in one team.", "invalid");
          placed.add(pid);
        }
      }
      return save(db, { ...t, players, entries: roster.entries });
    },

    async listCandidates(id, query) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      const q = query.trim().replace(/^@/, "").toLowerCase();
      if (q.length > 40) throw new ApiError("Search for up to 40 characters.", "invalid");
      const sport = allSports(db).find((s) => s.id === t.sportId)!;
      const inIt = new Set(t.players.map((p) => p.userId).filter(Boolean));
      return db.users
        .filter((u) => !inIt.has(u.id) && (u.username.includes(q) || u.name.toLowerCase().includes(q)))
        .sort((a, b) => Number(b.username.startsWith(q)) - Number(a.username.startsWith(q)) || a.name.localeCompare(b.name))
        .slice(0, 20)
        .map((u) => {
          const profile = profileFor(sport, u);
          return { id: u.id, name: u.name, username: u.username, rating: profile.rating, specialization: profile.specialization ?? null, skills: profile.skills ?? null };
        });
    },

    async addPlayers(id, userIds) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      if (t.status !== "registration") throw new ApiError("The draw has been made; the roster is locked.", "locked", 409);
      if (userIds.length === 0 || userIds.length > 100) throw new ApiError("Choose between 1 and 100 people.", "invalid");
      const sport = allSports(db).find((s) => s.id === t.sportId)!;
      const already = new Set(t.players.map((p) => p.userId).filter(Boolean));
      const players = [...t.players];
      const entries = [...t.entries];
      for (const userId of userIds) {
        if (already.has(userId)) continue;
        already.add(userId);
        const u = db.users.find((x) => x.id === userId);
        if (!u) throw new ApiError("One of those people no longer has an account.", "not_found", 404);
        const player: Player = { id: uid("p"), userId: u.id, username: u.username, name: u.name, ...profileFor(sport, u), joinedAt: new Date(now()).toISOString() };
        players.push(player);
        if (t.config.kind === "single") entries.push({ id: uid("e"), name: u.name, playerIds: [player.id], seed: null, group: null });
      }
      if (t.maxEntries !== null && entries.length > t.maxEntries) {
        throw new ApiError(`Only ${Math.max(0, t.maxEntries - t.entries.length)} more can join this tournament.`, "full", 409);
      }
      return save(db, { ...t, players, entries });
    },

    async startDraw(id, draw: DrawInput) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      if (t.status !== "registration") throw new ApiError("The draw has already been made.", "locked", 409);
      if (draw.entries.length < 2 || draw.matches.length === 0) throw new ApiError("At least 2 participants are needed.", "invalid");
      return save(db, { ...t, status: "live", entries: draw.entries, matches: draw.matches, config: draw.config ?? t.config });
    },

    async saveMatches(id, patch: MatchPatch) {
      const db = read();
      const t = find(db, id);
      requireAdmin(db, t);
      if (t.status === "registration") throw new ApiError("Make the draw first.", "locked", 409);
      if (patch.baseRevision !== t.revision) {
        throw new ApiError("Someone else updated this tournament. Reloaded the latest, please try again.", "conflict", 409);
      }
      const removed = new Set(patch.remove);
      const upserts = new Map<string, Match>(patch.upsert.map((m) => [m.id, m]));
      const existing = new Set(t.matches.map((m) => m.id));
      const matches = [
        ...t.matches.filter((m) => !removed.has(m.id)).map((m) => upserts.get(m.id) ?? m),
        ...patch.upsert.filter((m) => !existing.has(m.id)),
      ];
      return save(db, { ...t, matches, status: patch.status ?? t.status });
    },
  };
  return api;
}
