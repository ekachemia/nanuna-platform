// Apply a SQL migration file to the live dev Supabase DB.
//
// The project does NOT use the supabase CLI / Docker locally; migrations land on
// the live dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require') —
// the same path 0002/0003 used (see those migration headers).
//
//   node scripts/apply-migration.mjs ../../supabase/migrations/0004_login_attempts.sql
//
// Runs the whole file as one statement batch. Idempotency is the migration's job
// (these are forward-only DDL); re-running a CREATE TABLE will error, which is the
// intended signal that it is already applied.
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import postgres from 'postgres';

const arg = process.argv[2];
if (!arg) {
  console.error('usage: node scripts/apply-migration.mjs <path-to-.sql>');
  process.exit(1);
}
const path = resolve(process.cwd(), arg);
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL not set — check services/api/.env');
  process.exit(1);
}

const sql = postgres(url, { ssl: 'require', max: 1 });
try {
  const ddl = await readFile(path, 'utf8');
  await sql.unsafe(ddl);
  console.log(`applied: ${path}`);
} catch (e) {
  console.error(`FAILED: ${e.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
