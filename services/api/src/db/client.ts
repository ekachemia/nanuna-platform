import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

export type Database = PostgresJsDatabase<typeof schema>;

/** DI token for the Drizzle database instance. */
export const DB = Symbol('DB');

/**
 * Build a Drizzle client over a postgres-js connection.
 *
 * Connects with the SERVICE-ROLE-equivalent DATABASE_URL (server-side only).
 * RLS still applies for any session-scoped queries; service-role usage is
 * deliberate for cross-tenant/admin operations (see tech.md threat model).
 */
export function createDbClient(connectionString = process.env.DATABASE_URL): Database {
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set — see services/api/.env.example');
  }
  // Pool size defaults to 10 in production; DB_POOL_MAX lets the integration
  // suite shrink it so many test files sharing ONE capped Supabase session-mode
  // pooler (15 connections) don't oversubscribe it (EMAXCONNSESSION).
  const max = Number(process.env.DB_POOL_MAX ?? 10);
  const sql = postgres(connectionString, { max });
  return drizzle(sql, { schema });
}
