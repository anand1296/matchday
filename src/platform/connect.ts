import { createHttpApi } from "./httpApi.ts";
import { createLocalApi } from "./localApi.ts";
import type { Api } from "./types.ts";

/**
 * Chooses the backend once at boot: if the Go API answers its health check we use
 * it (server mode), otherwise everything runs in the browser (local mode).
 */
export async function connect(): Promise<Api> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const response = await fetch("/api/health", { signal: controller.signal, headers: { Accept: "application/json" } });
    clearTimeout(timer);
    if (response.ok && (response.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await response.json()) as { ok?: boolean; app?: string };
      if (body.ok && body.app === "matchday") return createHttpApi();
    }
  } catch {
    /* no server: local mode */
  }
  return createLocalApi();
}
