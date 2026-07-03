-- ============================================================================
-- 0020_custody_activity.sql
-- childcare — CUSTODY_ACTIVITY: the caregiver dashboard's care-notes feed
-- (us_nanuna_dashboard). Resolves spec Q-2 (D-3): a dedicated, queryable care
-- feed the Nanuna reads back (the recent-entries list) — NOT public.audit_log,
-- which stays the append-only safety/compliance trail. Each activity entry ALSO
-- writes an audit_log row (childcare.activity_logged, §M+2), in app code, in the
-- SAME transaction as the insert — so the safety trail is unaffected.
--
-- Scoping is the core requirement (§3/§7). Two layers that must AGREE:
--   * app layer — the NestJS service derives the caregiver id from the session
--     JWT (auth.uid()), NEVER client input, and applies the same scoped predicate
--     on the dashboard list, the direct child-fetch, and the activity write, so a
--     path/body id can only filter within her already-scoped set (IDOR-proof,
--     AC-3 / EDGE-3);
--   * data layer (this migration) — RLS on public.custody_activity restricts a
--     nanuna to rows she authored for a child CURRENTLY in her care, and RLS on
--     public.custody_records already restricts a nanuna's read to her own in_care
--     rows (0013). The billing tables (visits/line_items) grant the nanuna role
--     nothing (AC-5) — verified below, not re-created here.
--
-- Maps to stories/us_nanuna_dashboard/tech.md §Schema Changes. Applied to the
-- live dev DB via the Node `postgres` runner (sql.unsafe + ssl:'require'), the
-- same path 0002–0014 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — public.custody_activity -------------------------------------------
-- All FKs are WITHIN public (no cross-schema JOIN/FK). nanuna_id is the AUTHOR,
-- resolved server-side from the session (auth.uid()), never client input (§3).
-- custody_id ties the note to the exact in_care assignment it was logged under.
-- note is non-empty (CHECK). Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.custody_activity (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id   uuid NOT NULL REFERENCES public.children (id) ON DELETE RESTRICT,
  custody_id uuid NOT NULL REFERENCES public.custody_records (id) ON DELETE RESTRICT,
  nanuna_id  uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  note       text NOT NULL CHECK (length(btrim(note)) > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Step 2 — indexes -----------------------------------------------------------
-- recent-entries list per child (newest first). Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS idx_activity_child_recent
  ON public.custody_activity (child_id, created_at DESC);
-- author scoping.
CREATE INDEX IF NOT EXISTS idx_activity_author
  ON public.custody_activity (nanuna_id);

-- Step 3 — RLS on public.custody_activity ------------------------------------
-- Writes go through the SERVICE ROLE (server-side, bypasses RLS), the same path
-- the other modules use, so RLS here is the DATA-LAYER BACKSTOP that mirrors the
-- app scope: a nanuna may SELECT/INSERT ONLY rows she authored (nanuna_id =
-- auth.uid()) for a child she CURRENTLY holds in_care. A leaked nanuna token
-- therefore cannot read another caregiver's care feed, nor write against a child
-- not in her care, at the data layer either. Reversible: disable RLS / drop.
ALTER TABLE public.custody_activity ENABLE ROW LEVEL SECURITY;

-- A nanuna reads ONLY her own entries for a child currently in her care.
DROP POLICY IF EXISTS "activity nanuna own scoped read" ON public.custody_activity;
CREATE POLICY "activity nanuna own scoped read"
  ON public.custody_activity
  FOR SELECT
  USING (
    nanuna_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.custody_records cr
      WHERE cr.child_id = custody_activity.child_id
        AND cr.nanuna_id = auth.uid()
        AND cr.status = 'in_care'
    )
  );

-- A nanuna inserts ONLY as herself, for a child currently in her care.
DROP POLICY IF EXISTS "activity nanuna own scoped write" ON public.custody_activity;
CREATE POLICY "activity nanuna own scoped write"
  ON public.custody_activity
  FOR INSERT
  WITH CHECK (
    nanuna_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.custody_records cr
      WHERE cr.child_id = custody_activity.child_id
        AND cr.nanuna_id = auth.uid()
        AND cr.status = 'in_care'
    )
  );

-- Step 4 — reinforce custody_records nanuna read scope (§3, tech.md step 4) ---
-- Idempotent re-assertion of the 0013 policy: a nanuna reads ONLY her live
-- assignments (own in_care rows). Present already from 0013; re-created here so
-- the dashboard's scoped read is guaranteed regardless of migration interleaving
-- on the shared dev DB. Reversible: drop policy.
DO $$
BEGIN
  IF to_regclass('public.custody_records') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.custody_records ENABLE ROW LEVEL SECURITY';
    EXECUTE 'DROP POLICY IF EXISTS "custody nanuna own in_care read" ON public.custody_records';
    EXECUTE $p$CREATE POLICY "custody nanuna own in_care read"
      ON public.custody_records
      FOR SELECT
      USING (nanuna_id = auth.uid() AND status = 'in_care')$p$;
  END IF;
END$$;

-- Step 5 — AC-5 billing denial is a VERIFICATION step, not a forward migration.
-- The nanuna role holds NO RLS read grant on public.visits / public.line_items
-- (those tables' policies admit mother-own + reception/admin only). No policy is
-- added here; the dashboard-rls test asserts a nanuna read of those tables under
-- her JWT returns zero rows (AC-5).
-- ============================================================================
