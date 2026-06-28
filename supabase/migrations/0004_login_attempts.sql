-- ============================================================================
-- 0004_login_attempts.sql
-- Per-account login lockout counter for us_mother_login (AC-4 / EDGE-5).
--
-- GoTrue's built-in throttle is per-IP; the spec (D-1) requires a per-ACCOUNT
-- lockout (5 consecutive failures -> 15-min auto-unlock) that engages at EXACTLY
-- 5 even under concurrent failed attempts (EDGE-5). We realize that as a
-- dedicated counter table updated atomically under SELECT ... FOR UPDATE, rather
-- than a column on public.users (keeps auth-failure write churn off the profile
-- row and isolates RLS). See stories/us_mother_login/tech.md §Schema Changes / D-2.
--
-- Applied to the live dev DB via the Node `postgres` runner (sql.unsafe +
-- ssl:'require') — NOT supabase CLI / Docker — same path as 0002/0003.
-- ============================================================================

-- Step 1 — public.login_attempts ---------------------------------------------
-- One row per user. FK -> public.users (same schema; no cross-schema FK).
-- ON DELETE CASCADE so deleting a user (which cascades from auth.users) also
-- removes the counter. Reversible: DROP TABLE.
CREATE TABLE public.login_attempts (
  user_id        uuid PRIMARY KEY REFERENCES public.users (id) ON DELETE CASCADE,
  failed_count   int NOT NULL DEFAULT 0,        -- consecutive failures since last success/reset
  locked_until   timestamptz,                   -- non-null + future ⇒ locked (AC-4); auto-unlocks when now() > locked_until
  last_failed_at timestamptz,                   -- diagnostics / future per-IP tuning (Q-2)
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Step 2 — partial index on locked_until -------------------------------------
-- Cheap "currently locked" scans / future cleanup. Reversible: DROP INDEX.
CREATE INDEX login_attempts_locked_until_idx
  ON public.login_attempts (locked_until)
  WHERE locked_until IS NOT NULL;

-- Step 3 — Row Level Security: service-role ONLY ------------------------------
-- No client policies => clients (anon/authenticated) cannot read or write the
-- counter; only the server (service_role, which bypasses RLS) may. Lockout state
-- must never be observable or mutable from the browser. Reversible: disable RLS.
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;

-- Belt-and-braces: revoke the default table grants Supabase hands client roles,
-- so even if a permissive policy were ever added by mistake, the column grants
-- are gone. service_role retains full rights (it is not affected by these revokes).
REVOKE ALL ON public.login_attempts FROM authenticated, anon;
