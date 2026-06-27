import { defineConfig } from "@playwright/test";

/**
 * Playwright e2e config for the Nanuna web app.
 * Boots `next dev` on :3000 and runs the smoke specs against it.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  use: {
    baseURL: "http://localhost:3000",
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
