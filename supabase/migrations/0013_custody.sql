-- ============================================================================
-- 0013_custody.sql
-- childcare — CUSTODY_RECORDS: check-in & Nanuna assignment (us_child_checkin_assign).
--
-- Creates public.custody_records (the §M CUSTODY_RECORDS table), the custody_status
-- enum, its indexes, and RLS. custody_records is BOTH the safety chain of custody
-- AND the childcare billing meter (§1 design fact): this story OPENS the row at
-- check-in; release (us_child_release) closes it and metering (us_childcare_metering)
-- fills metered_minutes/billed_gel.
--
-- The two golden races both live at the DATABASE, not app logic:
--   §M+3.3 custody integrity — the partial-UNIQUE index
--     uniq_custody_in_care_per_child on (child_id) WHERE status='in_care' makes at
--     most one `in_care` row per child, so a concurrent double check-in cannot
--     create a duplicate (AC-4, EDGE-2, D-3). Fully declarative.
--   §M+3.6 ratio cap = 2 — a per-Nanuna COUNT, not row-uniqueness, so it is
--     procedural: the check-in transaction takes pg_advisory_xact_lock over the
--     nanuna id, COUNTs her `in_care` rows, and inserts only if < cap (AC-3,
--     EDGE-1, D-2). The (nanuna_id) WHERE status='in_care' partial index keeps
--     that count fast.
--
-- Cooperating lock with the archive path (us_edit_child_profile / us_reception_
-- manage_child, F-1 fix / D-6): the check-in transaction takes
--   SELECT ... FROM public.children WHERE id=:child FOR UPDATE
-- and asserts archived_at IS NULL before inserting here, on the SAME children row
-- the archive path locks. The two serialize: a child is never both archived and
-- in_care. That lock lives in app code; this migration only creates the table the
-- archive guard's to_regclass check activates against.
--
-- Money: billed_gel is numeric(10,2), GEL (§M+1); set once at release. Null while
-- in care. No amount is computed at check-in (metering is at release — OOS-2).
--
-- Maps to stories/us_child_checkin_assign/tech.md §Schema Changes. Applied to the
-- live dev DB via the Node `postgres` runner (sql.unsafe + ssl:'require'), the
-- same path 0002–0010 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — custody_status enum ------------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'custody_status') THEN
    CREATE TYPE public.custody_status AS ENUM ('in_care', 'released');
  END IF;
END$$;

-- Step 1b — drop a NON-CONFORMING pre-existing custody_records ----------------
-- us_child_checkin_assign is the FIRST and only real owner of this table. Some
-- sibling tests (e.g. the profiles archive ∥ check-in race) stand up a THROWAWAY
-- public.custody_records with just (child_id, status) to exercise the archive
-- guard, then drop it. If such a stub is present when this migration runs, the
-- CREATE TABLE IF NOT EXISTS below would silently keep the stub and the later
-- nanuna_id index would fail. So: if a custody_records exists WITHOUT the real
-- nanuna_id column, it is a stub with no real data — drop it and create fresh.
-- (No-op when the real table is already present.) Reversible by re-running.
DO $$
BEGIN
  IF to_regclass('public.custody_records') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'custody_records'
         AND column_name = 'nanuna_id'
     )
  THEN
    DROP TABLE public.custody_records;
  END IF;
END$$;

-- Step 2 — public.custody_records ---------------------------------------------
-- child_id → public.children(id); mother_id/nanuna_id/visit_id → their owning
-- tables. All FKs are WITHIN public (no cross-schema JOIN/FK). mother_id is
-- denormalized (resolved from children.mother_id) so §3 scoping needs no
-- cross-service join. check_in_at is the authoritative meter start (§8).
-- Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.custody_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id        uuid NOT NULL REFERENCES public.children (id) ON DELETE RESTRICT,
  mother_id       uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  visit_id        uuid NOT NULL REFERENCES public.visits (id) ON DELETE RESTRICT,
  nanuna_id       uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  check_in_at     timestamptz NOT NULL DEFAULT now(),
  check_out_at    timestamptz,
  status          public.custody_status NOT NULL DEFAULT 'in_care',
  metered_minutes integer CHECK (metered_minutes IS NULL OR metered_minutes >= 0),
  billed_gel      numeric(10,2) CHECK (billed_gel IS NULL OR billed_gel >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — §M+3.3 custody-integrity golden-race constraint --------------------
-- Partial-UNIQUE on (child_id) WHERE status='in_care': at most one `in_care` row
-- per child, enforced by the DB (not app logic). A concurrent double check-in
-- raises a unique violation on the loser → app maps it to already_in_care (AC-4,
-- EDGE-2). Released rows do NOT participate, so a fresh check-in after release is
-- always allowed. Reversible: DROP INDEX.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_custody_in_care_per_child
  ON public.custody_records (child_id)
  WHERE status = 'in_care';

-- Step 4 — §M+3.6 ratio-cap count index --------------------------------------
-- Fast COUNT of a Nanuna's `in_care` children under the advisory lock (D-2).
CREATE INDEX IF NOT EXISTS idx_custody_in_care_per_nanuna
  ON public.custody_records (nanuna_id)
  WHERE status = 'in_care';

-- Step 5 — scoping / close-block indexes -------------------------------------
-- visit_id: "any child still in_care on this visit?" for close-block (§10).
CREATE INDEX IF NOT EXISTS idx_custody_visit
  ON public.custody_records (visit_id);
-- mother_id: §3 scoping queries.
CREATE INDEX IF NOT EXISTS idx_custody_mother
  ON public.custody_records (mother_id);

-- Step 6 — RLS on public.custody_records (D-3 backstop) ----------------------
-- The controller RolesGuard ({reception_admin, nanuna}) authorizes check-in at the
-- app boundary; writes go through the SERVICE ROLE (server-side, bypasses RLS) —
-- the same path the other modules use, so there is no client write policy. RLS
-- mirrors the READ boundary at the data layer (§3/§4 — sensitive child data):
--   * a nanuna may READ only rows she currently holds `in_care` (AC-6 — she reads
--     the child's sensitive allergies/medical_notes only while assigned);
--   * reception_admin/admin get operator read across the desk (§3/§7 duties).
-- public.app_role() (migration 0002) reads the signed JWT app_metadata.role claim;
-- auth.uid() is the caller's user id. Reversible: disable RLS / drop policies.
ALTER TABLE public.custody_records ENABLE ROW LEVEL SECURITY;

-- A nanuna reads ONLY her live assignments (own in_care rows) — the AC-6 scope.
DROP POLICY IF EXISTS "custody nanuna own in_care read" ON public.custody_records;
CREATE POLICY "custody nanuna own in_care read"
  ON public.custody_records
  FOR SELECT
  USING (nanuna_id = auth.uid() AND status = 'in_care');

-- reception_admin/admin: operator read across the desk (§3/§7).
DROP POLICY IF EXISTS "custody operator read" ON public.custody_records;
CREATE POLICY "custody operator read"
  ON public.custody_records
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- No client INSERT/UPDATE/DELETE policy: check-in is a server-side operator/nanuna
-- action performed as the service role (which bypasses RLS). A leaked mother/anon
-- token therefore cannot create a custody row at the data layer either — the guard
-- (app) + absence of a write policy (data) both deny it.

-- Step 7 — (no migration) public.children.archived_at + the cooperating FOR UPDATE
-- lock (D-6) live in app code (childcare check-in ∥ profiles archive). Both paths
-- lock the SAME children row so a child is never both archived and in_care.
-- ============================================================================
