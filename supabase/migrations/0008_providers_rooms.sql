-- ============================================================================
-- 0008_providers_rooms.sql
-- scheduling — bookable resources (us_providers_rooms).
--
-- Creates public.providers (§M PROVIDERS — treatment staff, NO logins in v1, §3)
-- and public.rooms (§M ROOMS — spaces). These are the two resources the
-- no-double-book exclusion constraints (§M+3.1) check against; the availability
-- math itself lives in the booking stories (OOS-4) — this story only maintains the
-- rows + the `active` flag those constraints read.
--
-- RLS: any authenticated user may READ the active set (the booking form source,
-- AC-5 — mothers read it), while only reception_admin/admin may INSERT/UPDATE (the
-- §3 write boundary). The service role bypasses RLS (server-side writes + the test
-- harness run as service role).
--
-- DELETE = DEACTIVATE: there is NO delete policy and the app never issues a
-- physical DELETE — deactivation sets active = false (D-1), so historical
-- BOOKINGS.provider_id / BOOKINGS.room_id never orphan. Deactivation does NOT
-- cascade-cancel future bookings (EDGE-1).
--
-- Duplicate display names are ALLOWED (EDGE-3, D-3): NO unique constraint on
-- `name` — resources are id-distinct and availability math keys on id.
--
-- `category` reuses the service_category enum from 0007 (D-2). Providers carry it;
-- rooms do not (AC-2).
--
-- Maps to stories/us_providers_rooms/tech.md §Schema Changes. Applied to the live
-- dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same path
-- 0002–0007 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — service_category enum (reuse) --------------------------------------
-- Created in 0007. Guarded so this migrates cleanly whether or not 0007 ran
-- first (tech.md migration step 1: create here only if not present, D-2).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'service_category') THEN
    CREATE TYPE public.service_category AS ENUM ('hair', 'nail', 'facial', 'wellness');
  END IF;
END$$;

-- Step 2 — public.providers ---------------------------------------------------
-- name non-blank (trimmed), NOT unique (EDGE-3); category enum (shared, D-2);
-- active soft-delete flag defaulting true (D-1). Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.providers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL CHECK (length(btrim(name)) >= 1 AND length(name) <= 200),
  category   public.service_category NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — public.rooms -------------------------------------------------------
-- name non-blank (trimmed), NOT unique (EDGE-3); NO category (AC-2); active
-- soft-delete flag defaulting true (D-1). Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.rooms (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL CHECK (length(btrim(name)) >= 1 AND length(name) <= 200),
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Step 4 — indexes ------------------------------------------------------------
-- Filter the bookable (active) resource set fast (AC-5).
CREATE INDEX IF NOT EXISTS providers_active_idx ON public.providers (active);
CREATE INDEX IF NOT EXISTS rooms_active_idx     ON public.rooms (active);

-- Step 5 — RLS on public.providers (D-3 backstop) -----------------------------
-- The guard authorizes writes to reception_admin/admin at the app boundary; RLS
-- mirrors it at the data layer so a leaked anon/mother token cannot mutate the
-- resource set. Reads are open to any authenticated user (booking form source,
-- AC-5). public.app_role() (migration 0002) reads the signed JWT app_metadata.role
-- claim. Reversible: disable RLS / drop policies.
ALTER TABLE public.providers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "providers authenticated read" ON public.providers;
CREATE POLICY "providers authenticated read"
  ON public.providers
  FOR SELECT
  USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "providers operator insert" ON public.providers;
CREATE POLICY "providers operator insert"
  ON public.providers
  FOR INSERT
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

DROP POLICY IF EXISTS "providers operator update" ON public.providers;
CREATE POLICY "providers operator update"
  ON public.providers
  FOR UPDATE
  USING      (public.app_role() IN ('reception_admin', 'admin'))
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- No DELETE policy: DELETE = deactivate (active = false); the app never physically
-- deletes a provider (D-1).

-- Step 6 — RLS on public.rooms (D-3 backstop) ---------------------------------
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "rooms authenticated read" ON public.rooms;
CREATE POLICY "rooms authenticated read"
  ON public.rooms
  FOR SELECT
  USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "rooms operator insert" ON public.rooms;
CREATE POLICY "rooms operator insert"
  ON public.rooms
  FOR INSERT
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

DROP POLICY IF EXISTS "rooms operator update" ON public.rooms;
CREATE POLICY "rooms operator update"
  ON public.rooms
  FOR UPDATE
  USING      (public.app_role() IN ('reception_admin', 'admin'))
  WITH CHECK (public.app_role() IN ('reception_admin', 'admin'));

-- No DELETE policy: DELETE = deactivate (active = false); the app never physically
-- deletes a room (D-1).

-- Step 7 — (no migration) public.audit_log exists (0001 / DEP-1).
-- This story writes provider.* / room.* rows via the shared audit table.
-- ============================================================================
