-- ============================================================================
-- 0018_scheduled_notifications.sql
-- notifications — the durable reminder queue (us_booking_confirmation_email).
--
-- Creates the scheduled_status enum + public.scheduled_notifications, the durable
-- queue the cron worker polls to fire the 2-hour-before booking reminder. On
-- scheduling.booking.created the notifications service sends a confirmation
-- (recorded in public.notifications, migration 0010) AND — when start_at is ≥ 2h
-- away — inserts a row here at fire_at = start_at − 2h. A minute-poll worker
-- claims due rows (FOR UPDATE SKIP LOCKED), sends OUTSIDE the claiming txn with a
-- Resend idempotency key = dedupe_key, then confirms; a reaper requeues rows stuck
-- in 'sending' past a timeout (tech.md D-3 / D-5, BLOCKING FIX).
--
-- Idempotency (tech.md D-2): dedupe_key is UNIQUE — 'booking_reminder:<booking_id>'
-- — so at most one pending reminder per booking; ON CONFLICT DO NOTHING makes a
-- duplicate scheduling.booking.created event a no-op (AC-6, EDGE-4). The same key
-- is the Resend Idempotency-Key on the send, so at-least-once transport is made
-- effectively exactly-once to the user.
--
-- booking_id references a SCHEDULING-owned id with NO cross-service FK (separate
-- bounded context, tech.md RISK-2); staleness is handled by fire-time
-- re-validation against scheduling state (AC-4), not a DB FK.
--
-- Security (tech.md threat model, sensitivity=false): SERVICE-ROLE ONLY — RLS is
-- enabled with NO client policies, so no anon/mother/nanuna token can read or
-- write the internal queue (mirrors public.notifications 0010 + public.audit_log
-- 0001). No tokens/cards/credentials are stored here.
--
-- Applied to the live dev DB via scripts/apply-migration.mjs (Node `postgres`
-- runner, sql.unsafe + ssl:'require'), the same path 0002–0014 used. Forward-only
-- DDL; idempotent where safe. Depends on 0010 (notification_kind enum) and 0001
-- (gen_random_uuid + citext extension).
-- ============================================================================

-- Step 1 — scheduled_status enum ---------------------------------------------
-- pending  : queued, not yet due / not yet claimed
-- sending  : claimed by a worker, send in flight OUTSIDE the txn (reaper basis)
-- fired    : confirmed sent
-- suppressed / rescheduled : cancel/no_show or time-change handling (AC-4, EDGE-2)
-- skipped  : due but no longer useful (appointment already started, EDGE-3)
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'scheduled_status') THEN
    CREATE TYPE public.scheduled_status AS ENUM (
      'pending', 'sending', 'fired', 'suppressed', 'rescheduled', 'skipped'
    );
  END IF;
END$$;

-- Step 2 — public.scheduled_notifications ------------------------------------
-- Durable reminder queue. kind reuses public.notification_kind (0010); v1 only
-- schedules 'booking_reminder'. booking_id/mother_id/to_email are the recipient
-- snapshot for the send. fire_at = start_at − 2h. payload holds the rendered-email
-- inputs (service/provider/room/start). claimed_at is set when a worker moves the
-- row to 'sending' and is the reaper's stuck-row basis. dedupe_key UNIQUE is the
-- one-reminder-per-booking guarantee. Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.scheduled_notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        public.notification_kind NOT NULL,
  booking_id  uuid NOT NULL,
  mother_id   uuid NOT NULL,
  to_email    citext NOT NULL,
  fire_at     timestamptz NOT NULL,
  status      public.scheduled_status NOT NULL DEFAULT 'pending',
  claimed_at  timestamptz,
  dedupe_key  text NOT NULL,
  payload     jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Step 3 — indexes -----------------------------------------------------------
-- Unique dedupe_key = one reminder schedule per booking (EDGE-4). (status, fire_at)
-- serves the worker's due-row poll (status='pending' AND fire_at <= now()).
-- (status, claimed_at) serves the reaper's stuck-row sweep
-- (status='sending' AND claimed_at < now() − reaper_timeout).
CREATE UNIQUE INDEX IF NOT EXISTS scheduled_notifications_dedupe_key_uidx
  ON public.scheduled_notifications (dedupe_key);
CREATE INDEX IF NOT EXISTS scheduled_notifications_status_fire_at_idx
  ON public.scheduled_notifications (status, fire_at);
CREATE INDEX IF NOT EXISTS scheduled_notifications_status_claimed_at_idx
  ON public.scheduled_notifications (status, claimed_at);

-- Step 4 — RLS: service-role only (no client policies) -----------------------
-- Internal queue; enabling RLS with NO policies denies every client role
-- (anon / authenticated mother / nanuna / reception_admin) read and write. Only
-- the server (service role, which bypasses RLS) touches it. Mirrors
-- public.notifications (0010). Reversible: disable RLS.
ALTER TABLE public.scheduled_notifications ENABLE ROW LEVEL SECURITY;

-- Step 5 — (no schema) the cron worker + reaper are Nest-side (@Interval, D-3),
-- not pg_cron; nothing to create here. public.audit_log (0001) receives the
-- notification.booking_reminder.sent / .booking_confirmation.sent entries.
-- ============================================================================
