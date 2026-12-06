import { use } from "react";
import { createStore, useStore } from "./store.ts";

/**
 * Tiny data cache for React 19's `use()`: components read a promise, Suspense shows
 * the fallback, and mutations "prime" fresh data instead of refetching.
 */
const cache = new Map<string, Promise<unknown>>();
const version = createStore(0);

export function useResource<T>(key: string, load: () => Promise<T>): T {
  useStore(version, (v) => v); // re-render after invalidate/prime
  let promise = cache.get(key) as Promise<T> | undefined;
  if (!promise) {
    promise = load();
    cache.set(key, promise);
  }
  return use(promise);
}

/** Replaces cached data with a value we already have (e.g. a mutation's response). */
export function prime<T>(key: string, value: T): void {
  // Marking the promise as already fulfilled lets `use()` read it synchronously, so
  // a mutation updates the page in place instead of flashing the Suspense fallback
  // (which also remounted open dialogs and lost their state).
  const resolved = Promise.resolve(value) as Promise<T> & { status?: string; value?: T };
  resolved.status = "fulfilled";
  resolved.value = value;
  cache.set(key, resolved);
  version.set((v) => v + 1);
}

/** Forgets cached data so the next render refetches. */
export function invalidate(prefix = ""): void {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
  version.set((v) => v + 1);
}

/** Like `invalidate`, but silent: safe to call while rendering (e.g. "load fresh on mount"). */
export function forget(prefix: string): void {
  for (const key of [...cache.keys()]) if (key.startsWith(prefix)) cache.delete(key);
}
