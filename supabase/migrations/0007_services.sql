-- ============================================================================
-- 0007_services.sql
-- scheduling — service catalog (us_service_catalog).
--
-- Creates public.services (the §M SERVICES treatment catalog), the
-- service_category enum, its indexes, and RLS: any authenticated user may READ
-- the catalog (the booking form's source — mothers + reception), while only
-- reception_admin/admin may INSERT/UPDATE (the §3 write boundary). The service
-- role bypasses RLS (server-side writes + the test harness run as service role).
--
-- DELETE = DEACTIVATE: there is NO delete policy and the app never issues a
-- physical DELETE — deactivation sets active = false (D-1, EDGE-3), so historical
-- BOOKINGS.service_id never orphans.
--
-- Money: price_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1) —
-- the architecture-wide money model (billing.md, us_cafe_retail_catalog D-4).
-- bigint, CHECK > 0.
--
-- Maps to stories/us_service_catalog/tech.md §Schema Changes. Applied to the live
-- dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same path
-- 0002–0006 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — service_category enum ---------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'service_category') THEN
    CREATE TYPE public.service_category AS ENUM ('hair', 'nail', 'facial', 'wellness');
  END IF;
END$$;

-- Step 2 — public.services ----------------------------------------------------
-- name non-blank (trimmed); category enum; default_duration_min a positive int
-- (hint only, §5); price_gel a positive bigint in tetri (VAT-inclusive, §M+1);
-- active soft-delete flag defaulting true (D-1). Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.services (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                 text NOT NULL CHECK (length(btrim(name)) >= 1 AND length(name) <= 200),
  category             public.service_category NOT NULL,
  default_duration_min integer NOT NULL CHECK (default_duration_min > 0),
  price_gel            bigint  NOT NULL CHECK (price_gel > 0),
  active               boolean NOT NULL DEFAULT true,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — indexes ------------------------------------------------------------
-- Filter the bookable (active) set fast (AC-4); category filtering in the UI.
CREATE INDEX IF NOT EXISTS services_active_idx   ON public.services (active);
CREATE INDEX IF NOT EXISTS services_category_idx ON public.services (category);

-- Step 4 — RLS on public.services (D-3 backstop) ------------------------------
-- The guard authorizes writes to reception_admin/admin at the app boundary; RLS
-- mirrors it at the data layer so a leaked anon/mother token cannot mutate the
-- catalog. Reads are open to any authenticated user (the active set is the
-- booking form's source — mothers read it). public.app_role() (migration 0002)
-- reads the signed JWT app_metadata.role claim. Reversible: disable RLS / drop
-- policies.
ALTER TABLE public.services ENABLE ROW LEVEL SECURITY;

-- Any authenticated user may READ the catalog (booking form source, AC-4).
DROP POLICY IF EXISTS "services authenticated read" ON public.services;
CREATE POLICY "services authenticated read"
  ON public.services
  FOR SELECT
  USING (auth.role() = 'authenticated');

-- Only reception_admin/admin may INSERT (AC-1, §3).
DROP POLICY IF EXISTS "services operator insert" ON public.services;
CREATE POLICY "services operator insert"
  ON public.services
  FOR INSERT
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- Only reception_admin/admin may UPDATE — edit + (de)activate (AC-2/AC-3/AC-5, §3).
DROP POLICY IF EXISTS "services operator update" ON public.services;
CREATE POLICY "services operator update"
  ON public.services
  FOR UPDATE
  USING      (public.app_role() IN ('reception_admin', 'admin'))
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- No DELETE policy: DELETE = deactivate (active = false). The app never physically
-- deletes a service (D-1), so no client (or operator) can hard-delete one.

-- Step 5 — (no migration) public.audit_log exists (0001 / DEP-1).
-- This story writes service.created / service.updated / service.deactivated /
-- service.reactivated rows via the shared audit table.
-- ============================================================================
