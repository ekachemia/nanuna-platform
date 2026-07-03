-- ============================================================================
-- 0023_release_attempts.sql
-- childcare — per-(child, operator) FAILED-RELEASE lockout counter
-- (us_child_release SEC-1, security round 1).
--
-- Threat model (stories/us_child_release/tech.md §Threat Model, "Controls
-- required"): "Rate-limit + lockout on repeated failed tokens per child/operator
-- (brute-force defense)." RISK-2 further cites "per-child rate-limit/lockout" as
-- the mitigation that bounds the guess window for a short desk PIN (min length 4).
-- That control was not implemented in the merged release backend (PR #76); this
-- migration + the ChildcareReleaseService change add it.
--
-- Shape mirrors public.login_attempts (0004_login_attempts.sql): a dedicated
-- counter table updated atomically so the lock engages at EXACTLY the threshold
-- even under concurrent failed attempts. The confirm token is the credential being
-- brute-forced, so the counter is keyed on the (child_id, operator_id) pair the
-- threat model names — an operator's mistakes against one child never lock a
-- DIFFERENT operator, but any single desk is bounded to N guesses per child per
-- window (brute-force defense).
--
-- All FKs are WITHIN public (no cross-schema JOIN/FK — be mechanical gate).
-- Applied to the live dev DB via the Node `postgres` runner
-- (scripts/apply-migration.mjs, sql.unsafe + ssl:'require') — NOT supabase CLI /
-- Docker — same path 0002-0020 used. Idempotent where safe (IF NOT EXISTS).
-- ============================================================================

-- Step 1 — public.release_attempts -------------------------------------------
-- One row per (child, operator) pair. FKs -> public.children / public.users (same
-- schema). ON DELETE CASCADE so removing a child or user also removes the counter.
-- Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.release_attempts (
  -- the child the failed release attempts targeted.
  child_id       uuid NOT NULL REFERENCES public.children (id) ON DELETE CASCADE,
  -- the operator (reception_admin/nanuna) who submitted the attempts; resolved
  -- server-side from the authenticated Principal (§3) — never client input.
  operator_id    uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  -- consecutive failed release attempts since the last success/reset.
  failed_count   int NOT NULL DEFAULT 0,
  -- non-null + future ⇒ locked; auto-unlocks when now() > locked_until.
  locked_until   timestamptz,
  -- diagnostics / future tuning.
  last_failed_at timestamptz,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (child_id, operator_id)
);

-- Step 2 — partial index on locked_until -------------------------------------
-- Cheap "currently locked" scans / future cleanup. Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS release_attempts_locked_until_idx
  ON public.release_attempts (locked_until)
  WHERE locked_until IS NOT NULL;

-- Step 3 — Row Level Security: service-role ONLY ------------------------------
-- The lockout state must never be observable or mutable from a client (it would
-- otherwise be an oracle for how many guesses remain). No client policies ⇒
-- default-deny for anon/authenticated; only the server (service_role, which
-- bypasses RLS) may read or write. Reversible: disable RLS.
ALTER TABLE public.release_attempts ENABLE ROW LEVEL SECURITY;

-- Belt-and-braces: strip the default table grants Supabase hands client roles, so
-- even a mistakenly-added permissive policy could not expose the counter columns.
-- service_role is unaffected by these revokes.
REVOKE ALL ON public.release_attempts FROM authenticated, anon;
-- ============================================================================
