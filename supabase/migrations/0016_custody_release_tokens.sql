-- ============================================================================
-- 0016_custody_release_tokens.sql
-- childcare — CUSTODY_RELEASE_TOKENS: the mother app-confirm PIN/QR that is the
-- ONLY authorization to release a child (us_child_release, §M+3.5, D-1).
--
-- Mother-only release (§1 design fact, §M+3.5): a child is released ONLY to the
-- registered mother. The registered mother generates a short-lived confirm token
-- (PIN, or an equivalent QR encoding the same value) in her app and shows it to
-- reception; reception submits it and the server releases ONLY when the token is
--   (a) valid + unexpired + unconsumed, AND
--   (b) bound to THIS child's mother — token.child_id = custody.child_id
--       AND token.mother_id = custody.mother_id.
-- There is no other release path (AC-3) and no operator override in v1 (D-4).
--
-- Token security (threat model — the highest-impact asset in the system is the
-- child):
--   * HASHED AT REST — the raw PIN is NEVER stored; we store code_hash and compare
--     by hash (constant-time in app). A DB leak never yields a usable code.
--   * SINGLE-USE — consumed_at is stamped atomically on a successful release; a
--     replayed/reused token no longer authorizes (EDGE-4).
--   * TTL-BOUNDED — expires_at (env RELEASE_TOKEN_TTL_SEC, default 300s); an
--     expired token is refused (EDGE-4).
--   * BOUND to (child_id, mother_id) — the §M+3.5 binding a wrong-mother/wrong-child
--     token fails on (EDGE-1).
--
-- Issuance is OOS-4 (the mother-app concern); this story validates + consumes.
-- Tests insert token rows directly (DEP-4 / RISK-1).
--
-- All FKs are WITHIN public (no cross-schema JOIN/FK — be mechanical gate).
-- Maps to stories/us_child_release/tech.md §Schema Changes. Applied to the live
-- dev DB via the Node `postgres` runner (scripts/apply-migration.mjs), the same
-- path 0002-0014 used. Forward-only DDL; idempotent where safe.
--
-- NOTE: no new column on public.custody_records — the guarded transition
--   UPDATE custody_records SET status='released', check_out_at=now()
--   WHERE id=$1 AND status='in_care'
-- uses the EXISTING status/check_out_at columns (tech.md §Schema, step 5).
-- ============================================================================

-- Step 1 — public.custody_release_tokens -------------------------------------
-- child_id → public.children(id); mother_id → public.users(id) (the §M+3.5
-- binding). Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.custody_release_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- the child this confirm authorizes releasing.
  child_id    uuid NOT NULL REFERENCES public.children (id) ON DELETE CASCADE,
  -- the registered mother the token is bound to (§M+3.5) — the release only
  -- authorizes when this equals custody_records.mother_id.
  mother_id   uuid NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  -- hash of the raw PIN/QR value; the raw code is NEVER stored (threat model).
  code_hash   text NOT NULL,
  -- TTL — the token is refused at/after this instant (env RELEASE_TOKEN_TTL_SEC).
  expires_at  timestamptz NOT NULL,
  -- single-use marker; NULL while unconsumed, stamped atomically on release.
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Step 2 — token lookup on release -------------------------------------------
-- The release path resolves the presented code by its hash. Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS idx_release_token_hash
  ON public.custody_release_tokens (code_hash);

-- Step 3 — active-token-per-child lookup -------------------------------------
-- Fast "does this child have a live (unconsumed) token?" scan. Partial on
-- consumed_at IS NULL so consumed history never slows it. Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS idx_release_token_active
  ON public.custody_release_tokens (child_id)
  WHERE consumed_at IS NULL;

-- Step 4 — RLS: tokens are SERVICE-ROLE-ONLY (never client-readable) ----------
-- The token is a credential (§4 sensitive). Release runs server-side as the
-- service role (which bypasses RLS); there is deliberately NO client SELECT/INSERT/
-- UPDATE/DELETE policy, so a leaked mother/anon token cannot read or forge a
-- release token at the data layer either. Enabling RLS with zero policies is
-- default-deny for every non-service caller. Reversible: disable RLS.
ALTER TABLE public.custody_release_tokens ENABLE ROW LEVEL SECURITY;
-- (No policies by design — default-deny; the service role bypasses RLS.)
-- ============================================================================
