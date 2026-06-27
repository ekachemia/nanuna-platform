import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Keep Playwright e2e specs out of the Vitest run (they use @playwright/test).
    include: ["tests/unit/**/*.{test,spec}.ts"],
  },
});
