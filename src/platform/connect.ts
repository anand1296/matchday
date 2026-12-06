import { createHttpApi } from "./httpApi.ts";
import { createLocalApi } from "./localApi.ts";
import type { Api } from "./types.ts";

const ATTEMPTS = 3;
const TIMEOUT_MS = 8000;
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const onLocalHost = () => ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

/**
 * Chooses the backend once at boot.
 *  - The Go API answers its health check: server mode.
 *  - There is plainly no API here (a static host, `vite preview`, the dev server): demo mode in the browser.
 *  - There should be a server but it isn't answering (cold start, outage, a protected preview URL): retry,
 *    then fail loudly. Quietly switching to demo mode there would save people's data in one browser only.
 */
export async function connect(): Promise<Api> {
  let noServer = false;
  for (let attempt = 0; attempt < ATTEMPTS && !noServer; attempt++) {
    if (attempt > 0) await wait(1000 * attempt);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch("/api/health", { signal: controller.signal, headers: { Accept: "application/json" } });
      const json = (response.headers.get("content-type") ?? "").includes("application/json");
      if (response.ok && json) {
        const body = (await response.json()) as { ok?: boolean; app?: string };
        if (body.ok && body.app === "matchday") return createHttpApi();
      }
      if (response.status === 404 || (response.ok && !json)) noServer = true;
    } catch {
      /* timeout or network error: try again */
    } finally {
      clearTimeout(timer);
    }
  }
  if (noServer || onLocalHost()) return createLocalApi();
  throw new Error("Couldn't reach the Matchday server.");
}
