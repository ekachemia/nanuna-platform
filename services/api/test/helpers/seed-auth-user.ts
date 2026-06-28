import type postgres from 'postgres';

/**
 * Seed a real auth.users row directly via SQL (NOT the GoTrue admin API), so the
 * public.users mirror is minted by the handle_new_user() trigger and we get a
 * real FK target for public.login_attempts / audit_log — with ZERO GoTrue
 * network calls (the source of the 429 rate-limit flakiness). The password/auth
 * behaviour itself is supplied by the in-memory fake; this row exists only to
 * satisfy the schema FKs the lockout + audit logic write against.
 *
 * Returns the user id. Deleting auth.users cascades to public.users,
 * public.login_attempts, and (via app cleanup) audit_log.
 */
export async function seedAuthUser(
  sql: postgres.Sql,
  email: string,
): Promise<string> {
  const id = crypto.randomUUID();
  await sql`
    insert into auth.users
      (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
       created_at, updated_at, raw_app_meta_data, raw_user_meta_data)
    values
      (${id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       ${email.trim().toLowerCase()}, '', now(), now(), now(), '{}'::jsonb, '{}'::jsonb)`;
  return id;
}

/** Delete seeded auth.users rows (cascades to public.users + login_attempts). */
export async function deleteAuthUsers(sql: postgres.Sql, ids: string[]): Promise<void> {
  if (!ids.length) return;
  await sql`delete from auth.users where id in ${sql(ids)}`;
}
