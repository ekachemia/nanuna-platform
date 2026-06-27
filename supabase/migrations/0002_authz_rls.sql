-- ============================================================================
-- 0002_authz_rls.sql
-- The §3 authz spine (us_role_access_control) — Postgres RLS backstop (D-3).
--
-- Adds the public.app_role() JWT-role accessor, extends public.users RLS to the
-- full role matrix (operator/admin read + admin staff-management), and records
-- the canonical RLS policy templates that data-owning stories attach to their
-- tenant tables (CHILDREN, VISITS, CUSTODY_RECORDS, WALLETS, LINE_ITEMS,
-- BOOKINGS) when those tables are created.
--
-- Maps to stories/us_role_access_control/tech.md §Schema Changes.
-- Applied to the live dev DB via a Node `postgres` runner (no supabase CLI here).
-- ============================================================================

-- Step 1 — public.app_role(): reads the signed JWT app_metadata.role claim. ----
-- STABLE; used by every role-aware RLS policy. Lives in `public` (the `auth`
-- schema is owned by supabase_auth_admin and not writable by the app role).
-- Reversible: drop function.
CREATE OR REPLACE FUNCTION public.app_role()
  RETURNS text
  LANGUAGE sql
  STABLE
AS $$
  SELECT coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '')
$$;

-- Step 2 — extend public.users RLS to the full matrix ------------------------
-- The own-row "users self read"/"users self update" policies from 0001 remain
-- (mother reads/updates her own row). Add operator/admin read and admin
-- staff-management so the matrix matches the guard layer (D-3, NFR-3).
-- Policies are permissive (OR-combined): a row is visible if ANY policy allows.

-- Operator + admin may READ across users for their duties (AC-3/AC-4).
DROP POLICY IF EXISTS "users operator read" ON public.users;
CREATE POLICY "users operator read"
  ON public.users
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- Admin staff management: full read/write on public.users (AC-4 / us_staff_accounts).
DROP POLICY IF EXISTS "users admin manage" ON public.users;
CREATE POLICY "users admin manage"
  ON public.users
  FOR ALL
  USING (public.app_role() = 'admin')
  WITH CHECK (public.app_role() = 'admin');

-- audit_log stays service-role only (no client policies) — unchanged from 0001.

-- ============================================================================
-- Step 3 — Canonical RLS policy templates (the reusable deliverable, D-3).
-- These are NOT installed here (most target tables don't exist yet). The
-- owning story enables RLS and attaches the matching policy when it CREATES
-- the table. Copy verbatim, substituting the table name <T>.
-- ============================================================================
--
-- For EVERY tenant-owned table <T> with a `mother_id` column:
--
--   ALTER TABLE public.<T> ENABLE ROW LEVEL SECURITY;
--
--   -- mother: own rows only (AC-1) --------------------------------------------
--   CREATE POLICY "<T> mother own"
--     ON public.<T> FOR ALL
--     USING      (mother_id = auth.uid())
--     WITH CHECK (mother_id = auth.uid());
--
--   -- reception_admin/admin: operator read across mothers per duties (AC-3) ----
--   CREATE POLICY "<T> operator read"
--     ON public.<T> FOR SELECT
--     USING (public.app_role() IN ('reception_admin', 'admin'));
--
-- For public.children ONLY — nanuna care scope via assigned in_care custody
-- (AC-2 / EDGE-3); access ends at release because the join requires status='in_care':
--
--   CREATE POLICY "children nanuna in_care"
--     ON public.children FOR SELECT
--     USING (exists (select 1 from public.custody_records c
--                    where c.child_id = children.id
--                      and c.nanuna_id = auth.uid()
--                      and c.status = 'in_care'));
--
-- Notes:
--   * Sensitive sub-resources (e.g. a stored card token) get NO operator read
--     policy — reception_admin must never read raw card tokens (EDGE-2).
--   * audit_log: NEVER add a client policy (service-role only).
--   * The service role bypasses RLS; any endpoint using it must be reviewed
--     (tech.md RISK-1 → Security).
-- ============================================================================
