import { defineConfig } from "vitest/config";

export default defineConfig({
  // React 17+ automatic JSX runtime so component specs need no explicit React import.
  esbuild: {
    jsx: "automatic",
    jsxImportSource: "react",
  },
  test: {
    // Default env is node (the existing pure-function suite). React component
    // specs opt into jsdom per-file via a `// @vitest-environment jsdom` docblock.
    environment: "node",
    // Keep Playwright e2e specs out of the Vitest run (they use @playwright/test).
    // .tsx is included for the React component specs (locale context, switcher).
    include: ["tests/unit/**/*.{test,spec}.{ts,tsx}"],
  },
});
