-- ============================================================================
-- 0010_notifications.sql
-- notifications — the §M NOTIFICATIONS sent-email ledger (us_email_verification).
--
-- Creates the notification_kind + notification_status enums and
-- public.notifications, the operational ledger of every transactional-email send.
-- This story records the account-verification send driven by the SUPABASE AUTH
-- SEND-EMAIL WEBHOOK (the real producer) — the email itself is sent by Supabase
-- Auth via Resend SMTP (us_mother_signup D-3), NOT by this service. So for
-- kind = email_verification this table is a RECORDER, not evidence of a Resend ack
-- (tech.md D-1). The other three kinds (booking_confirmation, booking_reminder,
-- settlement_receipt) will be genuine notifications-owned sends in later stories.
--
-- Idempotency (tech.md D-2, BLOCKING FIX): dedupe_key is UNIQUE and keyed off
-- values the webhook actually carries —
--   email_verification:<user_id>:<sent_at>
-- A redelivered webhook for the SAME send repeats sent_at ⇒ ON CONFLICT DO NOTHING
-- (AC-4, EDGE-3); a genuine resend carries a NEW sent_at ⇒ a new historical row
-- (AC-5). NOT a fabricated resend_seq — no producer emits one.
--
-- Security (tech.md threat model): notifications is SERVICE-ROLE ONLY — RLS is
-- enabled with NO client policies, so no anon/mother/nanuna token can read or
-- write the ledger (internal operational data). The verification TOKEN/LINK is
-- never stored here (it is Supabase-managed and not in the webhook payload, §M+2).
--
-- Maps to stories/us_email_verification/tech.md §Schema Changes. Applied to the
-- live dev DB via scripts/apply-migration.mjs (Node `postgres` runner, sql.unsafe
-- + ssl:'require'), the same path 0002–0007 used. Forward-only DDL; idempotent
-- where safe. Depends on 0001 (citext extension + public.users + public.audit_log).
-- ============================================================================

-- Step 1 — notification_kind enum --------------------------------------------
-- Reversible: DROP TYPE. Guarded so a re-run does not error on an existing type.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_kind') THEN
    CREATE TYPE public.notification_kind AS ENUM (
      'email_verification', 'booking_confirmation', 'booking_reminder', 'settlement_receipt'
    );
  END IF;
END$$;

-- Step 2 — notification_status enum ------------------------------------------
-- Forward-only lifecycle queued → sent | failed. Reversible: DROP TYPE.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_status') THEN
    CREATE TYPE public.notification_status AS ENUM ('queued', 'sent', 'failed');
  END IF;
END$$;

-- Step 3 — public.notifications ----------------------------------------------
-- mother_id FK → public.users.id (ON DELETE RESTRICT — a send record outlives
-- nothing silently; identity rows are not hard-deleted in v1). to_email is citext
-- (normalized recipient, matching the identity email spine). dedupe_key UNIQUE is
-- the idempotency guarantee. Reversible: DROP TABLE.
CREATE TABLE IF NOT EXISTS public.notifications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mother_id      uuid NOT NULL REFERENCES public.users (id) ON DELETE RESTRICT,
  kind           public.notification_kind NOT NULL,
  to_email       citext NOT NULL,
  status         public.notification_status NOT NULL DEFAULT 'queued',
  dedupe_key     text NOT NULL,
  sent_at        timestamptz,
  failure_reason text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- Step 4 — indexes -----------------------------------------------------------
-- Unique dedupe_key = the at-most-one-send-per-subject idempotency guarantee
-- (AC-4, EDGE-3). (mother_id, kind) supports support lookup "did mother X get her
-- verification email?". (status, created_at) supports the operator sweep of
-- `failed` rows for retry visibility (AC-3).
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_uidx
  ON public.notifications (dedupe_key);
CREATE INDEX IF NOT EXISTS notifications_mother_kind_idx
  ON public.notifications (mother_id, kind);
CREATE INDEX IF NOT EXISTS notifications_status_created_idx
  ON public.notifications (status, created_at);

-- Step 5 — RLS: service-role only (no client policies) -----------------------
-- The ledger is internal operational data. Enabling RLS with NO policies means
-- every client role (anon / authenticated mother / nanuna / reception_admin) is
-- denied read and write; only the server (service role, which bypasses RLS) may
-- touch it. Mirrors public.audit_log (0001). Reversible: disable RLS.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Step 6 — (no migration) public.audit_log exists (0001 / DEP-2).
-- This story appends notification.email_verification.sent rows via the shared
-- audit table; the verification token is NEVER written there (§M+2, D-1).
-- ============================================================================
