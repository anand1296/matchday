import { createStore, useStore } from "./store.ts";

/** Hash routing like Whetstone: static hosting works anywhere and links are shareable. */
export interface Route {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, "") || "/";
  const [pathPart, queryPart = ""] = raw.split("?");
  const path = pathPart.startsWith("/") ? pathPart : `/${pathPart}`;
  return { path, segments: path.split("/").filter(Boolean), query: new URLSearchParams(queryPart) };
}

const store = createStore<Route>(parse());
let cached = store.get();

window.addEventListener("hashchange", () => {
  cached = parse();
  store.set(cached);
  window.scrollTo({ top: 0 });
});

export function useRoute(): Route {
  return useStore(store, (r) => r);
}

export function navigate(path: string): void {
  window.location.hash = path;
}

export function href(path: string): string {
  return `#${path}`;
}
