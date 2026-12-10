import type {
  Entry,
  Match,
  ParticipantKind,
  Player,
  SportDef,
  TournamentConfig,
  TournamentDoc,
} from "../engine/types.ts";
import type { SportRating } from "../lib/ratings.ts";

/** `superadmin` runs the site and grants `admin`; admins (and the superadmin) create tournaments; everyone else views and joins. */
export type Role = "user" | "admin" | "superadmin";

export const canCreateTournaments = (user: { role: Role } | null | undefined): boolean => user?.role === "admin" || user?.role === "superadmin";

/** A registered person an organiser can add to a tournament, with their ratings for its sport. */
export interface Candidate {
  id: string;
  name: string;
  username: string;
  rating: number | null;
  specialization: string | null;
  skills: Record<string, number> | null;
}

export interface PersonSummary {
  id: string;
  name: string;
  username: string;
  role: Role;
  createdAt: string;
}

export interface User {
  id: string;
  role: Role;
  name: string;
  username: string;
  /** YYYY-MM-DD */
  dob: string;
  email: string | null;
  phone: string | null;
  createdAt: string;
  sports: SportRating[];
}

export interface SignUpInput {
  name: string;
  username: string;
  dob: string;
  password: string;
  email?: string;
  phone?: string;
  sports: SportRating[];
}

export type TournamentStatus = TournamentDoc["status"];

export interface TournamentSummary {
  id: string;
  name: string;
  sportId: string;
  status: TournamentStatus;
  kind: ParticipantKind;
  format: TournamentConfig["format"];
  participants: number;
  registrationDeadline: string;
  startsAt: string | null;
  endsAt: string | null;
  venue: string;
  ownerName: string;
  createdAt: string;
}

export interface TournamentView extends TournamentDoc {
  ownerName: string;
  viewer: {
    isAdmin: boolean;
    isOwner: boolean;
    /** The viewer's own player id in this tournament, when they have joined. */
    playerId: string | null;
  };
}

export interface CreateTournamentInput {
  name: string;
  sportId: string;
  description: string;
  config: TournamentConfig;
  registrationDeadline: string;
  maxEntries: number | null;
  startsAt?: string | null;
  endsAt?: string | null;
  venue?: string;
}

export interface UpdateTournamentInput {
  name?: string;
  description?: string;
  registrationDeadline?: string;
  maxEntries?: number | null;
  /** null clears it; leave out to keep it. */
  startsAt?: string | null;
  endsAt?: string | null;
  venue?: string;
}

export interface JoinOptions {
  /** Join an existing pair/team. */
  entryId?: string;
  /** Start a new team/pair with this name. */
  newEntryName?: string;
}

export interface RosterInput {
  players: Player[];
  entries: Entry[];
}

export interface DrawInput {
  entries: Entry[];
  matches: Match[];
  config?: TournamentConfig;
}

export interface MatchPatch {
  upsert: Match[];
  remove: string[];
  status?: "live" | "completed";
  /** Revision the client saw; a mismatch means someone else saved first. */
  baseRevision: number;
}

export type CustomSportInput = Omit<SportDef, "builtin" | "createdBy">;

export interface Bootstrap {
  user: User | null;
  customSports: SportDef[];
}

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = "error", status = 400) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface Api {
  mode: "local" | "server";
  bootstrap(): Promise<Bootstrap>;
  signUp(input: SignUpInput): Promise<User>;
  /**
   * Sign in with a password. Accounts created before passwords existed pass their date of birth once,
   * which proves it is them while they choose a password.
   */
  signIn(username: string, password: string, dob?: string): Promise<User>;
  changePassword(current: string, next: string): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(patch: { name?: string; email?: string | null; phone?: string | null }): Promise<User>;
  saveSports(sports: SportRating[]): Promise<User>;
  deleteAccount(): Promise<void>;

  /** Superadmin only: everyone with an account, and who may create tournaments. */
  listPeople(): Promise<PersonSummary[]>;
  setRole(userId: string, role: "user" | "admin"): Promise<PersonSummary>;
  /** Super admin: add a person's account. */
  createPerson(input: { name: string; username: string; dob: string; password: string }): Promise<PersonSummary>;
  /** Super admin: set a new password for anyone (including themselves); signs that person out elsewhere. */
  resetPassword(userId: string, password: string): Promise<void>;
  /** Super admin: change anyone's username. */
  renamePerson(userId: string, username: string): Promise<PersonSummary>;
  /** Super admin: delete a person's account (and the tournaments they own). Not the super admin's own. */
  deletePerson(userId: string): Promise<void>;

  createSport(input: CustomSportInput): Promise<SportDef>;
  deleteSport(id: string): Promise<void>;

  listTournaments(): Promise<TournamentSummary[]>;
  getTournament(id: string): Promise<TournamentView>;
  createTournament(input: CreateTournamentInput): Promise<TournamentView>;
  updateTournament(id: string, patch: UpdateTournamentInput): Promise<TournamentView>;
  deleteTournament(id: string): Promise<void>;
  addAdmin(id: string, username: string): Promise<TournamentView>;
  removeAdmin(id: string, userId: string): Promise<TournamentView>;

  join(id: string, options: JoinOptions): Promise<TournamentView>;
  withdraw(id: string): Promise<TournamentView>;
  saveRoster(id: string, roster: RosterInput): Promise<TournamentView>;
  /** Organisers: registered people matching `query` who aren't in the tournament yet (up to 20). */
  listCandidates(id: string, query: string): Promise<Candidate[]>;
  /** Organisers, before the draw: add registered people, linked to their accounts and profile ratings. */
  addPlayers(id: string, userIds: string[]): Promise<TournamentView>;
  startDraw(id: string, draw: DrawInput): Promise<TournamentView>;
  saveMatches(id: string, patch: MatchPatch): Promise<TournamentView>;
}
