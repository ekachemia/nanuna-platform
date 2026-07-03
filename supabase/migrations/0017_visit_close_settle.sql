-- ============================================================================
-- 0017_visit_close_settle.sql
-- billing — close the visit & finalize the tab; desk mark-paid (us_close_visit).
--
-- Drives the §10 spine through open → closed → settled. This story OWNS one
-- additive, forward-only migration on public.visits (visits itself was created in
-- 0009_visits.sql; line_items in 0014; custody_records in 0013). It:
--   (a) extends the visit_status enum with the 'closed' value (the §10 lifecycle
--       is open → closed → settled; 'payment_pending' from 0009 is RESERVED for
--       Wave 2's auto-charge-failed sub-state and is unused in MVP);
--   (b) adds payment_method (text CHECK IN ('desk','wallet'), null until settled;
--       'desk' in MVP, 'wallet' in Wave 2);
--   (c) adds settled_at (timestamptz null) — set at the closed → settled transition;
--   (d) adds settled_by (uuid null → public.users) — whoever marked the visit paid
--       (the mother for her own visit, or an operator).
--
-- At CLOSE (open → closed): status='closed', total_gel finalized from the
-- non-voided line-item sum, closed_at/closed_by set. At MARK-PAID (closed →
-- settled): status='settled', payment_method='desk', settled_at/settled_by set.
-- Close is blocked while any custody_records row on the visit is 'in_care'
-- (the §10 safety gate; enforced in app code inside the close transaction).
--
-- Money: total_gel stays INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1).
--
-- Maps to stories/us_close_visit/tech.md §Schema Changes. Applied to the live dev
-- DB via the Node `postgres` runner (scripts/apply-migration.mjs; sql.unsafe +
-- ssl:'require'), the same path 0002–0014 used. Forward-only; every step is
-- GUARDED so a re-run (or a run against a DB where a prior attempt already applied
-- it) is a clean no-op rather than an error.
-- ============================================================================

-- Step 1 — extend visit_status with 'closed' (the §10 lifecycle value) ---------
-- ADD VALUE IF NOT EXISTS is idempotent: no error if 'closed' already present.
-- Reversible only by recreating the enum; leaving the value unused is harmless.
ALTER TYPE public.visit_status ADD VALUE IF NOT EXISTS 'closed';

-- Step 2 — payment_method (null until settled) --------------------------------
-- text + CHECK IN ('desk','wallet'): 'desk' at MVP mark-paid, 'wallet' in Wave 2.
-- ADD COLUMN IF NOT EXISTS is idempotent. Reversible: DROP COLUMN.
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS payment_method text NULL;

-- Attach the CHECK only if it is not already present (a prior attempt may have
-- created it). Named so the guard is deterministic. Reversible: DROP CONSTRAINT.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.visits'::regclass
      AND conname = 'visits_payment_method_check'
  ) THEN
    ALTER TABLE public.visits
      ADD CONSTRAINT visits_payment_method_check
      CHECK (payment_method IN ('desk', 'wallet'));
  END IF;
END$$;

-- Step 3 — settled_at (set at closed → settled) -------------------------------
-- Reversible: DROP COLUMN.
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS settled_at timestamptz NULL;

-- Step 4 — settled_by (whoever marked it paid — mother or operator) -----------
-- FK → public.users(id); null until settled. Reversible: DROP COLUMN.
ALTER TABLE public.visits
  ADD COLUMN IF NOT EXISTS settled_by uuid NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.visits'::regclass
      AND conname = 'visits_settled_by_fkey'
  ) THEN
    ALTER TABLE public.visits
      ADD CONSTRAINT visits_settled_by_fkey
      FOREIGN KEY (settled_by) REFERENCES public.users (id) ON DELETE RESTRICT;
  END IF;
END$$;

-- Step 5 — (no migration) indexes RELIED ON here, owned elsewhere -------------
--   * line_items (visit_id) WHERE voided_at IS NULL  — non-voided sum at close;
--     created in 0014 (line_items_non_voided_idx).
--   * custody_records (visit_id)                     — the §10 in-care gate lookup;
--     created in 0013 (idx_custody_visit).
--
-- Step 6 — (no migration) public.audit_log exists (0001). Close writes
-- `visit.closed`; mark-paid writes `visit.settled`, each before/after, in the
-- SAME transaction as the state change, on a REAL transition only (never on a
-- block or an idempotent no-op) (§M+2).
-- ============================================================================
