import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./test/setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    include: ['src/**/*.{test,spec}.ts', 'test/**/*.{test,spec}.ts'],
    // The integration suite shares ONE live Supabase session-mode pooler capped
    // at 15 connections. Run ONE test file at a time, each in its own fork that
    // exits (releasing all DB pools) before the next starts, so connections never
    // accumulate across files (EMAXCONNSESSION). Within a file, the concurrency
    // tests still fan out REAL parallel transactions over that file's own pool
    // (DB_POOL_MAX), so EDGE-5 remains a genuine race, not a serial mock.
    pool: 'forks',
    poolOptions: { forks: { maxForks: 1, minForks: 1 } },
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      reportsDirectory: './coverage',
    },
  },
});
