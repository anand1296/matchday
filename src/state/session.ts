import { BUILTIN_SPORTS } from "../catalog/index.ts";
import type { SportDef } from "../engine/types.ts";
import type { SportRating } from "../lib/ratings.ts";
import { connect } from "../platform/connect.ts";
import type { Api, SignUpInput, User } from "../platform/types.ts";
import { createStore, useStore } from "./store.ts";

interface Session {
  ready: boolean;
  api: Api | null;
  mode: "local" | "server" | null;
  user: User | null;
  customSports: SportDef[];
  /** Set when the server could not be reached at start-up. */
  bootError: string | null;
}

const store = createStore<Session>({ ready: false, api: null, mode: null, user: null, customSports: [], bootError: null });

export async function bootSession(): Promise<void> {
  store.set((s) => ({ ...s, bootError: null }));
  try {
    const api = await connect();
    const { user, customSports } = await api.bootstrap();
    store.set({ ready: true, api, mode: api.mode, user, customSports, bootError: null });
  } catch (error) {
    console.error("Matchday failed to start", error);
    store.set((s) => ({ ...s, bootError: error instanceof Error ? error.message : "Couldn't start Matchday." }));
  }
}

export const useBootError = () => useStore(store, (s) => s.bootError);

export function getApi(): Api {
  const api = store.get().api;
  if (!api) throw new Error("The app hasn't finished starting.");
  return api;
}

export const useUser = () => useStore(store, (s) => s.user);
export const useReady = () => useStore(store, (s) => s.ready);
export const useMode = () => useStore(store, (s) => s.mode);
const useCustom = () => useStore(store, (s) => s.customSports);

/** Built-in plus custom sports. */
export function useSports(): SportDef[] {
  const custom = useCustom();
  return [...BUILTIN_SPORTS, ...custom];
}

export function useSport(id: string | undefined): SportDef | undefined {
  const sports = useSports();
  return sports.find((s) => s.id === id);
}

export const session = {
  /** Reloads the signed-in user (after the super admin renames their own account, say). */
  async refresh() {
    const { user } = await getApi().bootstrap();
    store.set((s) => ({ ...s, user }));
  },
  async signUp(input: SignUpInput) {
    const user = await getApi().signUp(input);
    store.set((s) => ({ ...s, user }));
    return user;
  },
  async signIn(username: string, password: string, dob?: string) {
    const user = await getApi().signIn(username, password, dob);
    store.set((s) => ({ ...s, user }));
    return user;
  },
  async signOut() {
    await getApi().signOut();
    store.set((s) => ({ ...s, user: null }));
  },
  async updateProfile(patch: Parameters<Api["updateProfile"]>[0]) {
    const user = await getApi().updateProfile(patch);
    store.set((s) => ({ ...s, user }));
  },
  async saveSports(sports: SportRating[]) {
    const user = await getApi().saveSports(sports);
    store.set((s) => ({ ...s, user }));
  },
  async deleteAccount() {
    await getApi().deleteAccount();
    store.set((s) => ({ ...s, user: null }));
  },
  async createSport(input: Parameters<Api["createSport"]>[0]) {
    const sport = await getApi().createSport(input);
    store.set((s) => ({ ...s, customSports: [...s.customSports, sport] }));
    return sport;
  },
  async deleteSport(id: string) {
    await getApi().deleteSport(id);
    store.set((s) => ({
      ...s,
      customSports: s.customSports.filter((x) => x.id !== id),
      user: s.user ? { ...s.user, sports: s.user.sports.filter((r) => r.sportId !== id) } : s.user,
    }));
  },
};
