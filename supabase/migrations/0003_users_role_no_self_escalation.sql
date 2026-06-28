-- ============================================================================
-- 0003_users_role_no_self_escalation.sql
-- Security fix for SEC-1 (high, confirmed) — stories/us_mother_signup/security.md.
--
-- SEC-1: a signed-in mother could escalate her own public.users.role to
-- admin / nanuna / reception_admin via an anon-PostgREST PATCH using only the
-- publishable key + her own JWT. Root cause: the "users self update" RLS policy
-- (0001_init_identity.sql) is USING (id = auth.uid()) with NO WITH CHECK and no
-- column restriction, so `role` — the §3 authz claim — is client-rewritable.
-- This violates the tech.md invariant "role is set server-side only".
--
-- Fix (data-layer, robust — does NOT weaken any other policy):
--   1. Make `role` non-writable by the client Postgres roles. Supabase grants a
--      TABLE-wide UPDATE to `authenticated`/`anon` by default (relacl `...w...`);
--      a column-level REVOKE(role) cannot subtract from that table grant, so we
--      must REVOKE the table-wide UPDATE and re-GRANT UPDATE only on the
--      non-privileged columns (email, created_at, updated_at) — `role` (and `id`)
--      are deliberately omitted. After this, a client PostgREST UPDATE that
--      includes `role` is rejected ("permission denied for column role").
--      service_role bypasses RLS and keeps full table rights, so server-side role
--      assignment (handle_new_user() trigger, admin staff-management) is
--      unaffected.
--   2. Add an explicit WITH CHECK (id = auth.uid()) to "users self update"
--      (defense-in-depth): a mother's UPDATE post-image is re-validated to her
--      own row, never just the pre-image.
--
-- Applied to the live dev DB via the Node `postgres` runner (sql.unsafe +
-- ssl:'require') — NOT supabase CLI / Docker.
-- ============================================================================

-- Step 1 — Remove client write access to the privileged `role` column ---------
-- Revoke the table-wide UPDATE (the real source of role-writability), then
-- re-grant UPDATE column-by-column on the non-privileged columns only. `role`
-- and `id` are intentionally excluded — neither is client-mutable. This is what
-- actually blocks SEC-1 self-escalation; the WITH CHECK below is belt-and-braces.
REVOKE UPDATE ON public.users FROM authenticated, anon;
REVOKE UPDATE (role) ON public.users FROM authenticated, anon;
GRANT UPDATE (email, created_at, updated_at) ON public.users TO authenticated, anon;

-- Step 2 — Tighten the self-update policy with an explicit WITH CHECK ----------
-- Without a WITH CHECK, Postgres evaluates only USING (the pre-image), so a row
-- staying owned by the caller was the only constraint. WITH CHECK re-validates
-- the post-image: a self-update can never retarget another mother's row.
DROP POLICY IF EXISTS "users self update" ON public.users;
CREATE POLICY "users self update"
  ON public.users
  FOR UPDATE
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());
