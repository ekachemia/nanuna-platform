-- ============================================================================
-- 0001_init_identity.sql
-- First migration. Establishes the identity foundation: public.users mirror,
-- the shared audit_log, the auth.users -> public.users trigger, and RLS.
--
-- Maps to stories/us_mother_signup/tech.md §Schema Changes (steps 1-6).
-- Applied by `supabase db reset` (NOT drizzle-kit migrate) so the auth.users
-- trigger + RLS land in the correct order against Supabase-managed schemas.
-- ============================================================================

-- Step 1 — extensions ---------------------------------------------------------
-- citext: case-insensitive email uniqueness (normalized email; EDGE-5).
CREATE EXTENSION IF NOT EXISTS citext;
-- btree_gist: needed by later golden-race exclusion constraints (§M+3); enabled now.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Step 2 — role enum ----------------------------------------------------------
-- Mirrors UserRole in @nanuna/types and user_role in services/api drizzle schema.
-- Includes 'admin' (carried forward from us_staff_accounts / us_role_access_control).
CREATE TYPE user_role AS ENUM ('mother', 'reception_admin', 'nanuna', 'admin');

-- Step 3 — public.users -------------------------------------------------------
-- Thin app mirror of auth.users. id === auth.users.id (FK, cascade delete).
-- role is set SERVER-SIDE ONLY (trigger / service role), never from client input.
CREATE TABLE public.users (
  id         uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email      citext NOT NULL UNIQUE,            -- normalized (trim + lowercase); EDGE-1/EDGE-5
  role       user_role NOT NULL DEFAULT 'mother',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Step 4 — public.audit_log ---------------------------------------------------
-- Shared cross-cutting audit table (§M+2). before/after are REDACTED snapshots
-- (never store passwords or tokens). Service-role only (no client RLS policies).
CREATE TABLE public.audit_log (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id  uuid,                           -- nullable: pre-auth events (e.g. signup)
  action         text NOT NULL,                  -- e.g. 'user.signup', 'user.email_verified'
  entity         text NOT NULL,                  -- e.g. 'users'
  entity_id      uuid,
  before         jsonb,                          -- redacted
  after          jsonb,                          -- redacted
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_log_entity_idx     ON public.audit_log (entity, entity_id);
CREATE INDEX audit_log_created_at_idx ON public.audit_log (created_at);

-- Step 5 — handle_new_user() trigger ------------------------------------------
-- Atomically creates the public.users mirror row when Supabase Auth inserts an
-- auth.users row. SECURITY DEFINER so it can write public.users regardless of
-- the caller. No app-side second write => no orphan/race window (D-2).
CREATE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.users (id, email, role)
  VALUES (new.id, new.email, 'mother');
  RETURN new;
END;
$$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- Step 6 — Row Level Security -------------------------------------------------
-- public.users: own-row read/update (id = auth.uid()). The service role bypasses
-- RLS, so server-side writes (trigger, admin client) are unaffected.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users self read"
  ON public.users
  FOR SELECT
  USING (id = auth.uid());

CREATE POLICY "users self update"
  ON public.users
  FOR UPDATE
  USING (id = auth.uid());

-- public.audit_log: NO client policies => service-role only (clients cannot read
-- or write audit rows; only the server, which bypasses RLS, may).
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

-- NOTE (DEP-1, not a migration): Supabase project config must also set
--   email confirmation required, password min length 8, verification token TTL 24h,
--   and custom SMTP = Resend. See supabase/config.toml + the dashboard for prod.
