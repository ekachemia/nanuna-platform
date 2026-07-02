-- ============================================================================
-- 0012_cafe_retail.sql
-- billing — café & retail catalog (us_cafe_retail_catalog).
--
-- Creates public.catalog_items (the §M CATALOG_ITEMS café/retail SKU price list),
-- the catalog_kind enum, its (active, kind) index, and RLS: any authenticated user
-- may READ the catalog, while only reception_admin/admin may INSERT/UPDATE (the §3
-- write boundary, AC-4). The service role bypasses RLS (server-side writes + the
-- test harness run as service role).
--
-- DELETE = DEACTIVATE: there is NO delete policy and the app never issues a
-- physical DELETE — deactivation sets active = false (D-2, EDGE-1), so historical
-- LINE_ITEMS.source_ref never orphans.
--
-- Money: price_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1, D-4) —
-- the architecture-wide money model. bigint, CHECK > 0.
--
-- Maps to stories/us_cafe_retail_catalog/tech.md §Schema Changes. Applied to the
-- live dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same
-- path 0002–0009 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — catalog_kind enum --------------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'catalog_kind') THEN
    CREATE TYPE public.catalog_kind AS ENUM ('cafe', 'retail');
  END IF;
END$$;

-- Step 2 — public.catalog_items -----------------------------------------------
-- name non-blank (trimmed); kind enum cafe|retail; price_gel a positive bigint in
-- tetri (VAT-inclusive, §M+1); active soft-delete flag defaulting true (D-2).
-- Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.catalog_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       public.catalog_kind NOT NULL,
  name       text NOT NULL CHECK (length(btrim(name)) >= 1 AND length(name) <= 200),
  price_gel  bigint NOT NULL CHECK (price_gel > 0),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — index --------------------------------------------------------------
-- The us_post_charges picker filters active items by kind (AC-4).
CREATE INDEX IF NOT EXISTS catalog_items_active_kind_idx
  ON public.catalog_items (active, kind);

-- Step 4 — RLS on public.catalog_items (operator-only writes, §3) -------------
-- The guard authorizes writes to reception_admin/admin at the app boundary; RLS
-- mirrors it at the data layer so a leaked anon/mother token cannot mutate the
-- catalog (threat model: price tampering). Reads are open to any authenticated
-- user. public.app_role() (migration 0002) reads the signed JWT app_metadata.role
-- claim. Reversible: disable RLS / drop policies.
ALTER TABLE public.catalog_items ENABLE ROW LEVEL SECURITY;

-- Any authenticated user may READ the catalog.
DROP POLICY IF EXISTS "catalog_items authenticated read" ON public.catalog_items;
CREATE POLICY "catalog_items authenticated read"
  ON public.catalog_items
  FOR SELECT
  USING (auth.role() = 'authenticated');

-- Only reception_admin/admin may INSERT (AC-1, §3).
DROP POLICY IF EXISTS "catalog_items operator insert" ON public.catalog_items;
CREATE POLICY "catalog_items operator insert"
  ON public.catalog_items
  FOR INSERT
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- Only reception_admin/admin may UPDATE — edit + (de)activate (AC-2/AC-3, §3).
DROP POLICY IF EXISTS "catalog_items operator update" ON public.catalog_items;
CREATE POLICY "catalog_items operator update"
  ON public.catalog_items
  FOR UPDATE
  USING      (public.app_role() IN ('reception_admin', 'admin'))
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- No DELETE policy: DELETE = deactivate (active = false). The app never physically
-- deletes a catalog item (D-2), so no client (or operator) can hard-delete one and
-- orphan historical LINE_ITEMS.source_ref (EDGE-1).

-- Step 5 — (no migration) public.audit_log exists (0001 / DEP-1).
-- This story writes catalog_item.created / .updated / .deactivated / .reactivated
-- rows via the shared audit table (§M+2).
-- ============================================================================
