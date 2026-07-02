import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type postgres from 'postgres';

/**
 * Ensure public.custody_records (this story's real table) is present before a
 * childcare test runs. us_child_checkin_assign owns the table via
 * supabase/migrations/0013_custody.sql, but sibling tests (the profiles archive ∥
 * check-in race) stand up a THROWAWAY custody_records and DROP it in their
 * afterAll — on the SHARED dev DB that can race across parallel agents and delete
 * the real table mid-run. This re-applies the real migration idempotently so the
 * childcare suite is self-healing regardless of interleaving. The migration's
 * step-1b drops any non-conforming stub first, so it always converges to the real
 * shape.
 */
export async function ensureCustodyTable(sql: postgres.Sql): Promise<void> {
  const path = resolve(process.cwd(), '../../supabase/migrations/0013_custody.sql');
  const ddl = await readFile(path, 'utf8');
  await sql.unsafe(ddl);
}
