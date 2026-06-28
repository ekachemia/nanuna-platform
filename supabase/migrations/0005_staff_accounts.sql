-- ============================================================================
-- 0005_staff_accounts.sql
-- Maps to stories/us_staff_accounts/tech.md §Schema Changes.
--
-- Staff (reception_admin, nanuna) are PROVISIONED by an admin via the Supabase
-- invite flow (never self-signed-up). This migration:
--   1. mirrors the server-set role from app_metadata into public.users on insert
--      (the original handle_new_user() hardcoded 'mother' — staff need their role);
--   2. adds the partial admin index that backs the cheap last-admin count (EDGE-4);
--   3. adds the RLS admin policy letting role='admin' read/update staff rows, on
--      top of the own-row policy from 0001 (service-role still bypasses RLS).
--
-- The user_role enum already includes 'admin' (0001) — no ADD VALUE needed.
--
-- Applied to the live dev DB via the Node `postgres` runner (sql.unsafe +
-- ssl:'require') — NOT supabase CLI / Docker (same path as 0002/0003/0004).
-- ============================================================================

-- Step 1 — handle_new_user() honors the server-set role -----------------------
-- Supabase's inviteUserByEmail/createUser set app_metadata.role server-side. The
-- trigger now mirrors that role into public.users (falling back to 'mother' for
-- self-signup, which sets no role). role is STILL set server-side only — the
-- client never reaches app_metadata (it is the service-role admin API that does).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta_role text := new.raw_app_meta_data ->> 'role';
BEGIN
  INSERT INTO public.users (id, email, role)
  VALUES (
    new.id,
    new.email,
    CASE
      WHEN meta_role IN ('mother', 'reception_admin', 'nanuna', 'admin')
        THEN meta_role::user_role
      ELSE 'mother'::user_role
    END
  );
  RETURN new;
END;
$$;

-- Step 2 — partial admin index (cheap last-admin count for EDGE-4) ------------
-- reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS users_admin_idx
  ON public.users (role)
  WHERE role = 'admin';

-- Step 3 — RLS: an admin may read + update staff rows -------------------------
-- On top of the own-row policies from 0001/0003. The admin's role is read from
-- the JWT app_metadata (auth.jwt()). UPDATE re-grants are governed by the
-- column grants from 0003 (role is NOT client-writable; only the service role
-- writes role), so this policy widens VISIBILITY for the admin to all rows while
-- the column-level grant still blocks a client-side role rewrite. service_role
-- bypasses RLS entirely for the server-side invite/role-change writes.
-- reversible: drop the added policies.

-- helper: the caller's app role from the JWT (NULL when unauthenticated).
CREATE OR REPLACE FUNCTION public.jwt_app_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT coalesce(
    (current_setting('request.jwt.claims', true)::jsonb -> 'app_metadata' ->> 'role'),
    (current_setting('request.jwt.claims', true)::jsonb ->> 'role')
  );
$$;

DROP POLICY IF EXISTS "admin reads all users" ON public.users;
CREATE POLICY "admin reads all users"
  ON public.users
  FOR SELECT
  USING (public.jwt_app_role() = 'admin');

DROP POLICY IF EXISTS "admin updates staff role" ON public.users;
CREATE POLICY "admin updates staff role"
  ON public.users
  FOR UPDATE
  USING (public.jwt_app_role() = 'admin')
  WITH CHECK (public.jwt_app_role() = 'admin');
