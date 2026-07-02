-- ============================================================================
-- 0009_visits.sql
-- billing — the VISIT spine (us_open_visit).
--
-- Creates public.visits (the §M VISITS spine — the single open container every
-- charge accrues to), the visit_status enum, its indexes, and RLS. This story
-- only OPENS a visit; close/settle (us_close_visit) and line items
-- (us_post_charges) are sibling stories.
--
-- The core correctness boundary is the §M+3.2 golden race: a mother may have AT
-- MOST ONE open visit. That guarantee lives at the DATABASE, not in app logic —
-- the partial-unique index visits_one_open_per_mother on (mother_id) WHERE
-- status='open'. Re-open is idempotent (INSERT ... ON CONFLICT DO NOTHING +
-- read-back), so a double-click or two racing desk sessions resolve to the SAME
-- open visit with no second row (AC-2/AC-3, EDGE-1, D-2/D-3).
--
-- Money: total_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1) —
-- the architecture-wide money model (billing.md). bigint, NOT NULL DEFAULT 0 at
-- open; finalized only at close (D-4). No amount is computed here.
--
-- Maps to stories/us_open_visit/tech.md §Schema Changes. Applied to the live dev
-- DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same path
-- 0002–0007 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — visit_status enum --------------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'visit_status') THEN
    CREATE TYPE public.visit_status AS ENUM ('open', 'payment_pending', 'settled');
  END IF;
END$$;

-- Step 2 — public.visits ------------------------------------------------------
-- mother_id → public.users(id) (role=mother) is the §3 tenancy spine; opened_by
-- → public.users(id) is the operator from the session (never client input).
-- status defaults 'open'. total_gel is a bigint in tetri, NOT NULL DEFAULT 0
-- (D-4), CHECK >= 0. closed_at/closed_by are set at close (us_close_visit).
-- Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.visits (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_id  uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  status     public.visit_status NOT NULL DEFAULT 'open',
  opened_at  timestamptz NOT NULL DEFAULT now(),
  opened_by  uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  closed_at  timestamptz,
  closed_by  uuid REFERENCES public.users (id) ON DELETE RESTRICT,
  total_gel  bigint NOT NULL DEFAULT 0 CHECK (total_gel >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — the §M+3.2 single-open-visit golden-race constraint ----------------
-- Partial-UNIQUE on (mother_id) WHERE status='open': at most one OPEN visit per
-- mother, enforced by the DB (not app logic). settled/payment_pending prior
-- visits do NOT count (the predicate scopes only to 'open'), so a fresh open is
-- always allowed once the previous visit leaves 'open' (EDGE-2). This named
-- index is the ON CONFLICT target the idempotent open infers against (AC-3,
-- EDGE-1). Reversible: DROP INDEX.
CREATE UNIQUE INDEX IF NOT EXISTS visits_one_open_per_mother
  ON public.visits (mother_id)
  WHERE status = 'open';

-- Look up a mother's open/recent visit fast (the reuse read-back, AC-2).
CREATE INDEX IF NOT EXISTS visits_mother_status_idx
  ON public.visits (mother_id, status);

-- Step 4 — RLS on public.visits (D-3 backstop) -------------------------------
-- The guard authorizes OPEN to reception_admin/admin at the app boundary; RLS
-- mirrors the read boundary at the data layer. A mother may READ her OWN visit
-- (mother_id = auth.uid()) but can never open one; operators read across mothers
-- (§3/§7). Writes go through the service role (server-side, bypasses RLS) — the
-- same path the other modules use. public.app_role() (migration 0002) reads the
-- signed JWT app_metadata.role claim. Reversible: disable RLS / drop policies.
ALTER TABLE public.visits ENABLE ROW LEVEL SECURITY;

-- A mother may read ONLY her own visit (§3 tenancy; the tab she is charged on).
DROP POLICY IF EXISTS "visits mother own read" ON public.visits;
CREATE POLICY "visits mother own read"
  ON public.visits
  FOR SELECT
  USING (mother_id = auth.uid());

-- reception_admin/admin: operator read across mothers (§3/§7 desk duties).
DROP POLICY IF EXISTS "visits operator read" ON public.visits;
CREATE POLICY "visits operator read"
  ON public.visits
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- No client INSERT/UPDATE/DELETE policy: opening a visit is a server-side
-- operator action performed as the service role (which bypasses RLS). A leaked
-- mother/anon token therefore cannot create a visit at the data layer either —
-- the guard (app) + absence of a write policy (data) both deny it (AC-4).

-- Step 5 — (no migration) public.audit_log exists (0001 / DEP-1).
-- This story writes a `visit.opened` row (before=none, after=new visit) via the
-- shared audit table, on a genuine create ONLY (never on reuse) (§M+2, AC-2/D-3).
-- ============================================================================
