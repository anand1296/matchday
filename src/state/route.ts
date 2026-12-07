import { createStore, useStore } from "./store.ts";

/**
 * Path-based routing on the History API: clean URLs like /t/abc123/fixtures.
 * The host serves index.html for any non-API path (vercel.json rewrite, Go staticSite, vite preview),
 * so a refresh or a shared deep link opens the right page.
 */
export interface Route {
  path: string;
  segments: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const path = window.location.pathname.replace(/\/+$/, "") || "/";
  return { path, segments: path.split("/").filter(Boolean), query: new URLSearchParams(window.location.search) };
}

// Links shared before clean URLs (matchday…/#/t/abc) keep working: turn them into the real path.
if (window.location.hash.startsWith("#/")) {
  window.history.replaceState(null, "", window.location.hash.slice(1));
}

const store = createStore<Route>(parse());

function sync(scrollToTop: boolean) {
  store.set(parse());
  if (scrollToTop) window.scrollTo({ top: 0 });
}

// Back / forward: the browser restores the scroll position itself.
window.addEventListener("popstate", () => sync(false));

export function useRoute(): Route {
  return useStore(store, (r) => r);
}

/** Go to an in-app path such as "/t/abc?x=1". `replace` swaps the current history entry instead of adding one. */
export function navigate(path: string, { replace = false }: { replace?: boolean } = {}): void {
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (path === current) return;
  window.history[replace ? "replaceState" : "pushState"](null, "", path);
  sync(true);
}

/** The href for an in-app link. Plain anchors with it are handled client-side by the listener below. */
export function href(path: string): string {
  return path;
}

// Make ordinary <a href="/..."> links navigate without a full page load, while leaving alone
// new-tab / modified clicks, downloads, other origins, the API, and same-page #anchors.
document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = (event.target as Element | null)?.closest?.("a");
  if (!anchor || !anchor.hasAttribute("href") || anchor.hasAttribute("download")) return;
  if (anchor.target && anchor.target !== "_self") return;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
  if (url.hash && url.pathname === window.location.pathname && url.search === window.location.search) return;
  event.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});
