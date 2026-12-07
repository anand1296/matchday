import type { SportDef } from "../engine/types.ts";
import type { SportRating } from "../lib/ratings.ts";
import {
  ApiError,
  type Api,
  type Bootstrap,
  type Candidate,
  type CustomSportInput,
  type PersonSummary,
  type TournamentSummary,
  type TournamentView,
  type User,
} from "./types.ts";

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      credentials: "same-origin",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        // Cross-site forms can't set custom headers, so the server can require this one on writes.
        "X-Matchday": "1",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Can't reach the server. Check your connection and try again.", "network", 0);
  }
  if (response.status === 204) return undefined as T;
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    /* non-JSON error page */
  }
  if (!response.ok) {
    const err = (payload as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.message ?? "Something went wrong.", err?.code ?? "error", response.status);
  }
  return payload as T;
}

/** The Go + Postgres backend. Same contract as the local API, see docs/SPEC.md. */
export function createHttpApi(): Api {
  const t = (id: string) => `/tournaments/${encodeURIComponent(id)}`;
  return {
    mode: "server",
    bootstrap: () => call<Bootstrap>("GET", "/bootstrap"),
    signUp: (input) => call<User>("POST", "/auth/signup", input),
    signIn: (username, password, dob) => call<User>("POST", "/auth/login", { username, password, dob }),
    changePassword: (current, next) => call<void>("PUT", "/me/password", { current, new: next }),
    signOut: () => call<void>("POST", "/auth/logout"),
    updateProfile: (patch) => call<User>("PATCH", "/me", patch),
    saveSports: (sports: SportRating[]) => call<User>("PUT", "/me/sports", { sports }),
    deleteAccount: () => call<void>("DELETE", "/me"),
    listPeople: () => call<PersonSummary[]>("GET", "/people"),
    createPerson: (input) => call<PersonSummary>("POST", "/people", input),
    resetPassword: (userId, password) => call<void>("PUT", `/people/${encodeURIComponent(userId)}/password`, { password }),
    renamePerson: (userId, username) => call<PersonSummary>("PUT", `/people/${encodeURIComponent(userId)}/username`, { username }),
    deletePerson: (userId) => call<void>("DELETE", `/people/${encodeURIComponent(userId)}`),
    setRole: (userId, role) => call<PersonSummary>("PUT", `/people/${encodeURIComponent(userId)}/role`, { role }),
    createSport: (input: CustomSportInput) => call<SportDef>("POST", "/sports", input),
    deleteSport: (id) => call<void>("DELETE", `/sports/${encodeURIComponent(id)}`),
    listTournaments: () => call<TournamentSummary[]>("GET", "/tournaments"),
    getTournament: (id) => call<TournamentView>("GET", t(id)),
    createTournament: (input) => call<TournamentView>("POST", "/tournaments", input),
    updateTournament: (id, patch) => call<TournamentView>("PATCH", t(id), patch),
    deleteTournament: (id) => call<void>("DELETE", t(id)),
    addAdmin: (id, username) => call<TournamentView>("POST", `${t(id)}/admins`, { username }),
    removeAdmin: (id, userId) => call<TournamentView>("DELETE", `${t(id)}/admins/${encodeURIComponent(userId)}`),
    join: (id, options) => call<TournamentView>("POST", `${t(id)}/join`, options),
    withdraw: (id) => call<TournamentView>("DELETE", `${t(id)}/join`),
    saveRoster: (id, roster) => call<TournamentView>("PUT", `${t(id)}/roster`, roster),
    listCandidates: (id, query) => call<Candidate[]>("GET", `${t(id)}/candidates?q=${encodeURIComponent(query)}`),
    addPlayers: (id, userIds) => call<TournamentView>("POST", `${t(id)}/players`, { userIds }),
    startDraw: (id, draw) => call<TournamentView>("POST", `${t(id)}/draw`, draw),
    saveMatches: (id, patch) => call<TournamentView>("PATCH", `${t(id)}/matches`, patch),
  };
}
