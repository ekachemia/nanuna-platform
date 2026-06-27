import postgres from 'postgres';

/**
 * postgres-js connection to the live dev Supabase DB.
 * Uses the session pooler URL from .env with ssl:'require'.
 *
 * The DATABASE_URL is the service-role-equivalent connection (bypasses RLS).
 * For RLS-backstop tests we drop into the `authenticated` role + set the
 * request.jwt.claims GUC so the RLS policies evaluate as a real client would.
 */
export function makeSql(max = 4): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set — check services/api/.env');
  return postgres(url, { ssl: 'require', max });
}

class Rollback extends Error {
  constructor(public readonly value: unknown) {
    super('rollback');
  }
}

/**
 * Run `fn` inside a transaction that impersonates the `authenticated` role with
 * the given JWT claims (so auth.uid()/auth.jwt() resolve from request.jwt.claims),
 * then ALWAYS rolls back. This exercises the RLS backstop exactly as a tenant
 * request would, while leaving the DB untouched.
 */
export async function asAuthenticated<T>(
  sql: postgres.Sql,
  claims: Record<string, unknown>,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
): Promise<T> {
  try {
    await sql.begin(async (tx) => {
      await tx`select set_config('role', 'authenticated', true)`;
      await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
      const value = await fn(tx);
      throw new Rollback(value);
    });
    // begin() resolves only on commit; we always throw, so this is unreachable.
    throw new Error('unreachable: transaction committed unexpectedly');
  } catch (err) {
    if (err instanceof Rollback) return err.value as T;
    throw err;
  }
}
