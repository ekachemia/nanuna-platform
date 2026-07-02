-- ============================================================================
-- 0014_line_items.sql
-- billing — post charges to the tab (us_post_charges).
--
-- Creates public.line_items (the §M LINE_ITEMS table — every charge on a visit,
-- all four types), the line_item_type enum, its indexes, and RLS. This is the
-- single attach point where all four LINE_ITEMS.type values land on the one open
-- VISIT (§1, §9): reception-posted cafe/retail plus event-driven service
-- (scheduling.booking.done) and childcare (childcare.custody.released).
--
-- Two design rules carry the weight:
--   - amount_gel is SNAPSHOTTED at posting time (D-3) — captured tetri never
--     re-priced by a later catalog edit (RISK-1, non-retroactive pricing). The
--     app never joins live catalog price at read.
--   - event-driven charges are DE-DUPED on (visit_id, source_ref) via a
--     partial-UNIQUE index (types service/childcare only), so a redelivered event
--     creates no second row and no second audit (EDGE-2, §M+3.4 exactly-once).
--     Cafe/retail posts are explicit operator actions and are NOT de-duped (two
--     coffees are two rows).
--
-- Money: amount_gel is INTEGER MINOR UNITS (tetri), GEL, VAT-inclusive (§M+1) —
-- bigint, matches visits.total_gel / catalog_items.price_gel / services.price_gel
-- across the money path. Every charge attaches only to a status='open' visit
-- (AC-4, EDGE-3) and is audited line_item.posted (§M+2).
--
-- Maps to stories/us_post_charges/tech.md §Schema Changes. Applied to the live
-- dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same path
-- 0002–0012 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — line_item_type enum ------------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'line_item_type') THEN
    CREATE TYPE public.line_item_type AS ENUM ('service', 'childcare', 'cafe', 'retail');
  END IF;
END$$;

-- Step 2 — public.line_items --------------------------------------------------
-- visit_id → public.visits(id) is the §1 spine every charge accrues to.
-- source_ref is a plain uuid (booking_id / custody_id / catalog_item_id) — NOT a
-- FK, since it references rows in several producer domains (bookings land later)
-- and cafe/retail rows point at a soft-deletable catalog item (tech.md schema).
-- quantity defaults 1 (event-driven rows are always 1; cafe/retail carry the
-- operator qty, D-5). amount_gel is the per-row total (price * quantity),
-- SNAPSHOTTED at post (D-3), tetri, VAT-inclusive, CHECK > 0.
-- voided_at/voided_by are set by us_void_line_item (sibling story). Reversible:
-- DROP TABLE.
CREATE TABLE IF NOT EXISTS public.line_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  visit_id    uuid NOT NULL REFERENCES public.visits (id) ON DELETE RESTRICT,
  type        public.line_item_type NOT NULL,
  source_ref  uuid,
  description text NOT NULL CHECK (length(btrim(description)) >= 1 AND length(description) <= 300),
  quantity    integer NOT NULL DEFAULT 1 CHECK (quantity > 0),
  amount_gel  bigint NOT NULL CHECK (amount_gel > 0),
  voided_at   timestamptz,
  voided_by   uuid REFERENCES public.users (id) ON DELETE RESTRICT,
  created_by  uuid REFERENCES public.users (id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — the exactly-once de-dupe (EDGE-2, §M+3.4) --------------------------
-- Partial-UNIQUE on (visit_id, source_ref) WHERE type IN ('service','childcare'):
-- a redelivered booking.done / custody.released for the same source_ref conflicts
-- and the handler's ON CONFLICT DO NOTHING makes it a clean no-op — no second row,
-- no second audit. Cafe/retail rows are EXCLUDED from the predicate, so two
-- coffees (same catalog_item_id) are both allowed (D-3/EDGE-2). This named index
-- is the ON CONFLICT target the idempotent event insert infers against.
-- Reversible: DROP INDEX.
CREATE UNIQUE INDEX IF NOT EXISTS line_items_event_dedupe
  ON public.line_items (visit_id, source_ref)
  WHERE type IN ('service', 'childcare');

-- Step 4 — non-voided partial index -------------------------------------------
-- The non-voided sum at close (us_close_visit AC-1) and the live tab display read
-- only rows WHERE voided_at IS NULL. Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS line_items_non_voided_idx
  ON public.line_items (visit_id)
  WHERE voided_at IS NULL;

-- Step 5 — list-by-visit index ------------------------------------------------
-- List all line items on a visit (the tab). Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS line_items_visit_idx
  ON public.line_items (visit_id);

-- Step 6 — RLS on public.line_items (threat model backstop) -------------------
-- The guard authorizes the reception POST to reception_admin/admin at the app
-- boundary; RLS mirrors the READ boundary at the data layer. A mother may READ
-- line items of HER OWN visits (visit_id → visits.mother_id = auth.uid()); a
-- leaked mother token can never read another mother's tab (IDOR, threat model).
-- Operators read across mothers (§3/§7). Writes go through the service role
-- (server-side, bypasses RLS) — the same path the sibling billing tables use, so
-- there is no client INSERT/UPDATE/DELETE policy. public.app_role() (migration
-- 0002) reads the signed JWT app_metadata.role claim. Reversible: disable RLS /
-- drop policies.
ALTER TABLE public.line_items ENABLE ROW LEVEL SECURITY;

-- A mother may read ONLY line items on her own visits (§3 tenancy).
DROP POLICY IF EXISTS "line_items mother own read" ON public.line_items;
CREATE POLICY "line_items mother own read"
  ON public.line_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.visits v
      WHERE v.id = line_items.visit_id
        AND v.mother_id = auth.uid()
    )
  );

-- reception_admin/admin: operator read across mothers (§3/§7 desk duties).
DROP POLICY IF EXISTS "line_items operator read" ON public.line_items;
CREATE POLICY "line_items operator read"
  ON public.line_items
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- No client INSERT/UPDATE/DELETE policy: posting a charge is a server-side
-- operator action performed as the service role (which bypasses RLS). A leaked
-- mother/anon token therefore cannot post a charge at the data layer either — the
-- guard (app) + absence of a write policy (data) both deny it (AC-4).

-- Step 7 — (no migration) public.audit_log exists (0001 / DEP-3).
-- This story writes a `line_item.posted` row (before=none, after=new row) via the
-- shared audit table, per posted/consumed charge; NONE on a de-dupe no-op (§M+2,
-- EDGE-2).
-- ============================================================================
