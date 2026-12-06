import { createStore, useStore } from "./store.ts";

export interface Toast {
  id: number;
  kind: "success" | "error" | "info";
  text: string;
}

const store = createStore<Toast[]>([]);
let counter = 0;

export function toast(kind: Toast["kind"], text: string): void {
  const id = ++counter;
  store.set((list) => [...list, { id, kind, text }]);
  setTimeout(() => dismiss(id), kind === "error" ? 6000 : 3500);
}

export const toastError = (error: unknown) => toast("error", error instanceof Error ? error.message : "Something went wrong.");

export function dismiss(id: number): void {
  store.set((list) => list.filter((t) => t.id !== id));
}

export const useToasts = () => useStore(store, (s) => s);
