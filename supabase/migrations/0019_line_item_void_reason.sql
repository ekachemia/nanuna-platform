-- ============================================================================
-- 0019_line_item_void_reason.sql
-- billing — void a line item pre-settlement (us_void_line_item).
--
-- Adds the void REASON to public.line_items. voided_at / voided_by already exist
-- (0014_line_items.sql, us_post_charges); this story only adds the required
-- reason so a void carries the audit "why" (§10, §M+2, D-2).
--
-- A void is the pre-settlement correction (D-1): reception_admin removes a
-- mistaken/cancelled charge from an OPEN visit's tab by setting
-- voided_at / voided_by / void_reason — a SOFT MARK, never a delete (D-2). The
-- excluded-from-total guarantee is already wired: us_close_visit sums only rows
-- WHERE voided_at IS NULL, so voiding here removes the item from that sum (AC-1).
-- No new index is needed — this story reuses line_items_non_voided_idx (0014).
--
-- Applied to the live dev DB via the Node `postgres` runner
-- (scripts/apply-migration.mjs — sql.unsafe + ssl:'require'), the same path
-- 0002–0014 used. Forward-only DDL; idempotent where safe.
--
-- Maps to stories/us_void_line_item/tech.md §Schema Changes.
-- ============================================================================

-- Step 1 — void_reason column -------------------------------------------------
-- text, NULL while the row is a live charge; REQUIRED once voided (enforced by
-- the CHECK below + Zod at the app layer). Reversible: DROP COLUMN void_reason.
ALTER TABLE public.line_items
  ADD COLUMN IF NOT EXISTS void_reason text;

-- Step 2 — integrity: a voided row MUST carry a reason -----------------------
-- CHECK (voided_at IS NULL OR void_reason IS NOT NULL): a live (non-voided) row
-- has no reason; a voided row always does (AC-2, D-2, §M+2). Data-layer backstop
-- to the Zod non-empty-reason gate at the service boundary. Guarded so a re-run
-- does not error on an existing constraint. Reversible: DROP CONSTRAINT.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'line_items_void_reason_ck'
  ) THEN
    ALTER TABLE public.line_items
      ADD CONSTRAINT line_items_void_reason_ck
      CHECK (voided_at IS NULL OR void_reason IS NOT NULL);
  END IF;
END$$;
