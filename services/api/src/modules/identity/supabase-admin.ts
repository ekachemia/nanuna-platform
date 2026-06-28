import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** DI token for the server-side Supabase admin (service-role) client. */
export const SUPABASE_ADMIN = Symbol('SUPABASE_ADMIN');

/**
 * Server-side Supabase admin client (service-role / secret key).
 *
 * Service-role only — NEVER shipped to the browser (threat model: privilege
 * escalation). Used for the repeatable admin API (admin.createUser,
 * admin.generateLink, admin.deleteUser) which, unlike plain auth.signUp(), is
 * not email-rate-limited and accepts test addresses while keeping verification
 * Supabase-managed (D-3).
 */
export function createSupabaseAdmin(): SupabaseClient {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url) throw new Error('SUPABASE_URL is not set — see services/api/.env.example');
  if (!key) throw new Error('SUPABASE_SECRET_KEY is not set — see services/api/.env.example');
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
