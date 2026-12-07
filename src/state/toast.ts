import { createStore, useStore } from "./store.ts";

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
}

const store = createStore<Toast[]>([]);
let counter = 0;
/** At most this many at once: a burst (adding many players) shouldn't bury the page. */
export const MAX_TOASTS = 3;

export function toast(kind: Toast["kind"], text: string): void {
  const id = ++counter;
  store.set((list) => {
    // The same message again just moves to the end instead of stacking up.
    const next = [...list.filter((t) => t.text !== text), { id, kind, text }];
    // Drop the oldest, but keep errors over successes when trimming.
    while (next.length > MAX_TOASTS) {
      const oldestInfo = next.findIndex((t) => t.kind !== "error");
      next.splice(oldestInfo >= 0 && oldestInfo < next.length - 1 ? oldestInfo : 0, 1);
    }
    return next;
  });
  setTimeout(() => dismiss(id), kind === "error" ? 6000 : 3500);
}

export const toastError = (error: unknown) => toast("error", error instanceof Error ? error.message : "Something went wrong.");

export function dismiss(id: number): void {
  store.set((list) => list.filter((t) => t.id !== id));
}

export const useToasts = () => useStore(store, (s) => s);

/** The toasts showing now (for tests). */
export const peekToasts = () => store.get();
