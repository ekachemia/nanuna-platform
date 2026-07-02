-- ============================================================================
-- 0011_bookings.sql
-- scheduling — the BOOKINGS spine (us_book_appointment).
--
-- Creates public.bookings (the §M BOOKINGS spine), the booking_type /
-- booking_status enums, its indexes, the two no-double-book EXCLUDE constraints,
-- and RLS. This story CREATES the appointment (type='appointment', status='booked',
-- visit_id=NULL). walk-in (us_walk_in_booking) and cancel/reschedule/no-show
-- (us_cancel_reschedule) are sibling stories; the `service` LINE_ITEM at render is
-- billing's (OOS-3). This story emits scheduling.booking.created only.
--
-- The core correctness boundary is the §M+3.1 golden race: NO two bookings may
-- overlap on the same provider OR the same room for overlapping time windows.
-- That guarantee lives at the DATABASE, not in app logic (D-2) — two Postgres
-- EXCLUDE constraints (via btree_gist) over (provider_id WITH =, range WITH &&)
-- and (room_id WITH =, range WITH &&), each PARTIAL on
-- status IN ('booked','in_progress','done') so cancelled/no_show never block
-- (AC-2). Ranges are HALF-OPEN tstzrange(start_at, end_at, '[)') so adjacent
-- bookings (one's end = another's start) do NOT overlap (EDGE-4).
--
-- Horizon/lead (≤30d, ≥1h, D-1/AC-4) and end_at>start_at (EDGE-3) are validated
-- app-side; a DB CHECK on end_at>start_at is the backstop.
--
-- Money: no money column lives on a booking — the fee/charge is billing's (§M+1).
--
-- Maps to stories/us_book_appointment/tech.md §Schema Changes. Applied to the live
-- dev DB via a Node `postgres` runner (sql.unsafe + ssl:'require'), the same path
-- 0002–0009 used. Forward-only DDL; idempotent where safe.
-- ============================================================================

-- Step 1 — btree_gist extension ----------------------------------------------
-- Required for EXCLUDE with `=` on a scalar (provider/room id) alongside `&&` on
-- a range. Guarded so a re-run does not error. Reversible: DROP EXTENSION.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Step 2 — booking_type / booking_status enums --------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_type') THEN
    CREATE TYPE public.booking_type AS ENUM ('appointment', 'walk_in');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_status') THEN
    CREATE TYPE public.booking_status AS ENUM
      ('booked', 'in_progress', 'done', 'cancelled', 'no_show');
  END IF;
END$$;

-- Step 3 — public.bookings ----------------------------------------------------
-- mother_id → public.users(id) (role=mother) is the §3 tenancy spine; it is ALWAYS
-- session-derived (never client input, AC-6). service_id/provider_id/room_id →
-- their catalog rows (must be active=true at insert, enforced app-side, EDGE-2).
-- visit_id → public.visits(id) is NULL on create, set at arrival (§6). type default
-- 'appointment', status default 'booked'. cancellation_fee_gel is set only by
-- us_cancel_reschedule. The CHECK end_at>start_at is the EDGE-3 backstop.
-- Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.bookings (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_id            uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  service_id           uuid NOT NULL REFERENCES public.services (id) ON DELETE RESTRICT,
  provider_id          uuid NOT NULL REFERENCES public.providers (id) ON DELETE RESTRICT,
  room_id              uuid NOT NULL REFERENCES public.rooms (id) ON DELETE RESTRICT,
  visit_id             uuid REFERENCES public.visits (id) ON DELETE SET NULL,
  type                 public.booking_type NOT NULL DEFAULT 'appointment',
  start_at             timestamptz NOT NULL,
  end_at               timestamptz NOT NULL,
  status               public.booking_status NOT NULL DEFAULT 'booked',
  cancellation_fee_gel bigint CHECK (cancellation_fee_gel IS NULL OR cancellation_fee_gel >= 0),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_window_valid CHECK (end_at > start_at)  -- EDGE-3 backstop
);

-- Step 4 — the §M+3.1 no-double-book golden-race constraints -------------------
-- Two EXCLUDE constraints (provider + room). "Provider OR room" cannot be a single
-- EXCLUDE, so it needs two (D-2). Each is PARTIAL on the active statuses so a
-- cancelled/no_show booking on the same P/R/W never blocks a fresh booking (AC-2).
-- The '[)' bound makes the range HALF-OPEN, so a booking whose start_at equals
-- another's end_at does NOT overlap at the touch point (EDGE-4). These are the SOLE
-- correctness authority — no app-level check-then-insert (which has a TOCTOU gap).
-- Guarded via a catalog check so a re-run does not error. Reversible: DROP CONSTRAINT.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_provider_overlap'
  ) THEN
    ALTER TABLE public.bookings ADD CONSTRAINT bookings_no_provider_overlap
      EXCLUDE USING gist (
        provider_id WITH =,
        tstzrange(start_at, end_at, '[)') WITH &&
      ) WHERE (status IN ('booked', 'in_progress', 'done'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bookings_no_room_overlap'
  ) THEN
    ALTER TABLE public.bookings ADD CONSTRAINT bookings_no_room_overlap
      EXCLUDE USING gist (
        room_id WITH =,
        tstzrange(start_at, end_at, '[)') WITH &&
      ) WHERE (status IN ('booked', 'in_progress', 'done'));
  END IF;
END$$;

-- Step 5 — supporting btree indexes -------------------------------------------
-- (mother_id, start_at): a mother's own bookings list (AC-6). (status): filter
-- active vs terminal in advisory availability reads. The two gist EXCLUDE indexes
-- (step 4) already cover the overlap/availability lookups. Reversible: DROP INDEX.
CREATE INDEX IF NOT EXISTS bookings_mother_start_idx
  ON public.bookings (mother_id, start_at);
CREATE INDEX IF NOT EXISTS bookings_status_idx
  ON public.bookings (status);

-- Step 6 — RLS on public.bookings (D-3 backstop) ------------------------------
-- The guard authorizes create/own-read to the `mother` at the app boundary; RLS
-- mirrors the boundary at the data layer. A mother may SELECT/INSERT ONLY her own
-- rows (mother_id = auth.uid()); reception_admin/admin read across mothers (for
-- the walk-in / cancel sibling stories + the desk). Server-side writes go through
-- the service role (bypasses RLS) — the same path the other modules use.
-- public.app_role() (migration 0002) reads the signed JWT app_metadata.role claim.
-- Reversible: disable RLS / drop policies.
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- A mother may read ONLY her own bookings (§3 tenancy, AC-6).
DROP POLICY IF EXISTS "bookings mother own read" ON public.bookings;
CREATE POLICY "bookings mother own read"
  ON public.bookings
  FOR SELECT
  USING (mother_id = auth.uid());

-- A mother may insert ONLY a booking for herself (mother_id must be her own uid).
-- The app derives mother_id from the session already; this is the data-layer
-- backstop that a leaked mother token cannot book as someone else (AC-6).
DROP POLICY IF EXISTS "bookings mother own insert" ON public.bookings;
CREATE POLICY "bookings mother own insert"
  ON public.bookings
  FOR INSERT
  WITH CHECK (mother_id = auth.uid());

-- reception_admin/admin: operator read across mothers (§3/§7 desk + sibling stories).
DROP POLICY IF EXISTS "bookings operator read" ON public.bookings;
CREATE POLICY "bookings operator read"
  ON public.bookings
  FOR SELECT
  USING (public.app_role() IN ('reception_admin', 'admin'));

-- Step 7 — (no migration) public.audit_log exists (0001 / DEP-4).
-- This story writes a `booking.created` row (before=null, after=new booking) via
-- the shared audit table, in the SAME transaction as the insert (§M+2, AC-1).
-- ============================================================================
