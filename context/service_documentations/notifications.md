---
service: notifications
title: Notifications
owned_phases:
  - "§4/§5/§10 — transactional email"
status: planned
---

# Notifications

## Summary
Transactional **email** — the **only** notification channel in v1 (§M+4; no SMS / in-app / push).
A **leaf** service: it consumes events from other services and sends/records the resulting email;
nothing depends on it synchronously, and settlement explicitly does not block on it (§10). Covers
account verification (§4), booking confirmations + 2-hour-before reminders (§5), and settlement
receipts (§10). **The email provider is undecided** and will be chosen in `/sdlc-stack` (§M+4).

## Entities owned (this service is source-of-truth)

- `NOTIFICATIONS`

## Entities read from other services

- `USERS` (identity) — for the recipient email address (`to_email`)

## Workflows supported

<!-- auto-managed: append-only -->
- Send account verification email on signup; record NOTIFICATIONS row (kind=email_verification); idempotent, de-duplicated send (us_email_verification)
- Send booking confirmation on create + a reminder 2 hours before the appointment; record NOTIFICATIONS rows (us_booking_confirmation_email)
- Send itemized, VAT-inclusive settlement receipt (service/childcare/café/retail, GEL) on successful settlement; record NOTIFICATIONS row (us_receipt_email)
- (tech 2026-06-26, us_email_verification) **The auth verification email is sent by Supabase Auth via Resend SMTP** (us_mother_signup D-3), not by this service. For `kind=email_verification`, notifications is a **thin recorder**: it consumes `identity.user.signed_up` and records a NOTIFICATIONS row + AUDIT_LOG entry; it does NOT call Resend and never holds the verification token. The other three kinds (booking_confirmation, booking_reminder, settlement_receipt) ARE genuine notifications-owned sends via Resend + React Email.
- (tech 2026-06-26, us_booking_confirmation_email) The **2-hour-before reminder** is scheduled via a durable `SCHEDULED_NOTIFICATIONS` table polled every minute by a cron worker (pg_cron → internal endpoint, or a Nest `@Interval` sweep) using `FOR UPDATE SKIP LOCKED`. Reminders are re-validated against scheduling state at fire time and suppressed/rescheduled on cancel/no-show/time-change; not scheduled for walk-ins/same-day bookings <2h out.
- (tech 2026-06-26, us_receipt_email) The receipt **reads the settled VISITS + non-voided LINE_ITEMS back from billing** to render (money stays authoritative in billing); the event carries `total_gel` for matching. Displayed total is rendered verbatim — never recomputed.

## Related epics

<!-- auto-managed: append-only -->
- epic_notifications
- us_email_verification
- us_booking_confirmation_email
- us_receipt_email

<!-- auto-managed: append-only — tech 2026-06-26 -->
## Entities owned (tech additions)

- `NOTIFICATIONS` — created by us_email_verification: `id`, `mother_id` (FK→users), `kind` (enum: email_verification, booking_confirmation, booking_reminder, settlement_receipt), `to_email` (citext), `status` (enum: queued, sent, failed — forward-only), `dedupe_key` (text UNIQUE — idempotency per (kind, subject)), `sent_at`, `failure_reason`, `created_at`, `updated_at`. Service-role only (no client RLS access).
- `SCHEDULED_NOTIFICATIONS` — created by us_booking_confirmation_email: durable reminder queue. `id`, `kind` (booking_reminder in v1), `booking_id` (scheduling-owned, no cross-service FK), `mother_id`, `to_email`, `fire_at` (= start_at − 2h), `status` (enum: pending, fired, suppressed, rescheduled, skipped), `dedupe_key` (UNIQUE = `booking_reminder:<booking_id>`), `payload` (jsonb), timestamps. Service-role only.

## Idempotency contract (tech 2026-06-26)

All sends de-dupe on `NOTIFICATIONS.dedupe_key` (unique index) via `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING`:
- `email_verification:<user_id>` (first signup) / `email_verification:<user_id>:<resend_seq>` (each genuine resend → new historical row)
- `booking_confirmation:<booking_id>` · `booking_reminder:<booking_id>`
- `settlement_receipt:<visit_id>`
At-least-once event delivery and concurrent processing never double-send (DB-enforced, not app-only).

## Public API surface

```
# Mostly internal / event-driven — no mother-facing synchronous API in v1.
# This service is a leaf consumer; it exposes (at most) internal operational endpoints:
GET  /v1/notifications/:id          # (internal) inspect a single send record / status
```

Brief notes: every send is logged in `NOTIFICATIONS` (`kind`, `to_email`, `status`, `sent_at`);
sends are idempotent and de-duplicated against at-least-once event delivery; failed sends are
recorded `status = failed` (never silently dropped) and surfaced for retry; sends write
`AUDIT_LOG` entries (§M+2) without logging secret token values in cleartext.

## Events published

| Event name | When fired | Payload keys |
|---|---|---|
| _(none significant in v1 — leaf service; nothing depends on it synchronously)_ | | |

## Events consumed

| Event | From | What this service does in response |
|---|---|---|
| `identity.user.signed_up` | identity | Render + send the account verification email; record NOTIFICATIONS (kind=email_verification) |
| `scheduling.booking.created` | scheduling | Send a booking confirmation email and schedule a reminder 2 hours before the appointment; record NOTIFICATIONS (kind=booking_confirmation, then booking_reminder) |
| `payments.visit.settled` | payments / billing | Send the itemized VAT-inclusive settlement receipt; record NOTIFICATIONS (kind=settlement_receipt) |

## Persistence

- Database: Postgres (TBD — confirmed in /sdlc-stack)
- Schema/DB name: notifications
- Note: the **email provider is TBD** and will be chosen in `/sdlc-stack` (§M+4); templating,
  from-address, bounce/webhook handling, and the reminder-scheduling mechanism depend on that choice.

<!-- auto-managed: append-only — tech 2026-06-26 -->
## Resolved by tech design (2026-06-26)

**Provider & templating (resolved):** Email provider = **Resend**; templating = **React Email**;
bilingual (Georgian primary + English) inline + plain-text multipart. The Resend client is
introduced by `us_booking_confirmation_email` and reused by `us_receipt_email`.
(`email_verification` does NOT use the Resend client — Supabase Auth sends that email via Resend
SMTP; see Workflows note above.)

**Consumed-event payload contracts (pinned by tech):**

| Event | From | Payload (pinned) |
|---|---|---|
| `identity.user.signed_up` | identity | `{ user_id, email, resend_seq? }` — `resend_seq` present only on a resend |
| `scheduling.booking.created` | scheduling | `{ booking_id, mother_id, to_email, service_name, provider_name, room_name?, start_at, end_at, type }` |
| `scheduling.booking.cancelled` / `scheduling.booking.updated` | scheduling | `{ booking_id, new_status?, new_start_at? }` — suppress/reschedule the pending reminder |
| `payments.visit.settled` | payments | `{ visit_id, mother_id, to_email, total_gel }` — fires on **successful** settlement only; receipt reads non-voided LINE_ITEMS back from billing |

**Internal API surface (unchanged):** `GET /v1/notifications/:id` remains internal/operational
only (support visibility into a send record). The cron reminder-sweep is an internal endpoint /
worker, not mother-facing.

**Cross-service reads:** notifications reads `users.email` (identity), booking status+`start_at`
(scheduling, at reminder fire time), and settled `VISITS`+non-voided `LINE_ITEMS` (billing). It
owns no money/booking/identity state and writes none of those tables.

<!-- auto-managed: append-only — build 2026-07-02, us_email_verification (be) -->
## email_verification recorder — as built (supersedes the pre-fix event/idempotency notes above)

The `email_verification` recorder was **rebased onto the Supabase Auth Send-Email webhook** (the
real producer), per `us_email_verification/tech.md` D-5 (BLOCKING FIX). The earlier lines above
that reference an `identity.user.signed_up` event and an `email_verification:<user_id>:<resend_seq>`
key describe the pre-review design and are **superseded** — `us_mother_signup` publishes no such
event and no producer emits `resend_seq`.

As implemented:
- **Producer:** `POST /v1/notifications/auth-webhook` — the Supabase Auth Send-Email webhook,
  **HMAC-signature verified** (shared secret `SUPABASE_AUTH_WEBHOOK_SECRET`) before any write.
  Payload `{ user_id, email, email_action_type, sent_at }`. Only `email_action_type = signup` is
  recorded in v1.
- **Dedupe key:** `email_verification:<user_id>:<sent_at>` (keyed off the webhook's per-send
  timestamp), unique index on `public.notifications.dedupe_key`, `INSERT ... ON CONFLICT DO NOTHING`.
  A redelivered webhook (same `sent_at`) is a no-op; a genuine resend (new `sent_at`) is a new
  historical row.
- **Recorder, not sender (D-1):** does NOT call Resend and never holds the token. `status = sent`
  attests *Supabase sent the email* (per the webhook), not a Resend ack. The only in-scope `failed`
  is a DB/recorder write error (swept `queued → failed`); provider bounces are out of scope (Q-2).
- **Storage:** `public.notifications` (migration 0010), **service-role only** (RLS enabled, no
  client policies). The verification token/link is never stored in `notifications`/`audit_log`.
- **Audit:** each recorded send writes `AUDIT_LOG action = notification.email_verification.sent`
  (actor = system/null; recipient + entity id recorded; no token value, §M+2).
