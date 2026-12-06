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

export interface User {
  id: string;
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
}

export interface UpdateTournamentInput {
  name?: string;
  description?: string;
  registrationDeadline?: string;
  maxEntries?: number | null;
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
  signIn(username: string, dob: string): Promise<User>;
  signOut(): Promise<void>;
  updateProfile(patch: { name?: string; email?: string | null; phone?: string | null }): Promise<User>;
  saveSports(sports: SportRating[]): Promise<User>;
  deleteAccount(): Promise<void>;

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
  startDraw(id: string, draw: DrawInput): Promise<TournamentView>;
  saveMatches(id: string, patch: MatchPatch): Promise<TournamentView>;
}
