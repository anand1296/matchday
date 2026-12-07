import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: ".",
  testMatch: "record.spec.ts",
  outputDir: "../../test-results/demo-runs",
  timeout: 300_000,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:4173", launchOptions: { executablePath: process.env.CHROMIUM_PATH } },
  webServer: { command: "npx vite preview --host 127.0.0.1 --port 4173 --strictPort", cwd: "../..", url: "http://127.0.0.1:4173", reuseExistingServer: true },
});
