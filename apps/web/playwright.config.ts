import { defineConfig } from "@playwright/test";
import { LOCALE_STORAGE_STATE } from "./tests/e2e/global-setup";

/**
 * Playwright e2e config for the Nanuna web app.
 * Boots `next dev` on :3000 and runs the smoke specs against it.
 *
 * globalSetup seeds a `nanuna_locale=en` cookie (storageState) so the suite runs
 * against the ENGLISH catalog. Without it, DEFAULT_LOCALE ('ka', Georgian) would
 * render every screen in Georgian and the English-text assertions would fail.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://localhost:3000",
    storageState: LOCALE_STORAGE_STATE,
  },
  webServer: {
    command: "pnpm dev",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
