import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type postgres from 'postgres';

/**
 * Ensure public.release_attempts (us_child_release SEC-1 lockout) is present before
 * a release-lockout test runs. The table is owned by
 * supabase/migrations/0023_release_attempts.sql; the migration is idempotent
 * (CREATE TABLE/INDEX IF NOT EXISTS), so re-applying it here makes the release
 * lockout suite self-healing on the shared dev DB regardless of interleaving with
 * sibling agents. Same pattern as ensure-release-tokens-table.ts.
 */
export async function ensureReleaseAttemptsTable(sql: postgres.Sql): Promise<void> {
  const path = resolve(process.cwd(), '../../supabase/migrations/0023_release_attempts.sql');
  const ddl = await readFile(path, 'utf8');
  await sql.unsafe(ddl);
}
