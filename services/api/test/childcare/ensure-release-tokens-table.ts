import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type postgres from 'postgres';

/**
 * Ensure public.custody_release_tokens (us_child_release) is present before a
 * release test runs. The table is owned by supabase/migrations/0016_custody_
 * release_tokens.sql; the migration is idempotent (CREATE TABLE/INDEX IF NOT
 * EXISTS), so re-applying it here makes the childcare release suite self-healing on
 * the shared dev DB regardless of interleaving with sibling agents.
 */
export async function ensureReleaseTokensTable(sql: postgres.Sql): Promise<void> {
  const path = resolve(process.cwd(), '../../supabase/migrations/0016_custody_release_tokens.sql');
  const ddl = await readFile(path, 'utf8');
  await sql.unsafe(ddl);
}
