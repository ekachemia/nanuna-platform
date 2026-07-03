import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type postgres from 'postgres';
import { ensureCustodyTable } from './ensure-custody-table.js';

/**
 * Ensure public.custody_activity (us_nanuna_dashboard's table) + its RLS are
 * present before a dashboard test runs. custody_activity FKs custody_records, so
 * we first re-apply the real custody_records migration (self-healing against the
 * profiles archive ∥ check-in race that stands up a throwaway custody_records on
 * the SHARED dev DB), then apply 0020 idempotently. 0020's CREATE ... IF NOT
 * EXISTS + DROP POLICY IF EXISTS make it converge regardless of interleaving.
 */
export async function ensureCustodyActivityTable(sql: postgres.Sql): Promise<void> {
  await ensureCustodyTable(sql);
  const path = resolve(process.cwd(), '../../supabase/migrations/0020_custody_activity.sql');
  const ddl = await readFile(path, 'utf8');
  await sql.unsafe(ddl);
}
