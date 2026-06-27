---
story_id: us_booking_confirmation_email
services: [notifications]
generated_by: "tech-architect 2026-06-26"
source_sections: ["§5 Booking", "§M Entities & schema (NOTIFICATIONS, BOOKINGS)", "§M+2 Audit requirements", "§M+4 External integrations (email-only / Resend)"]
---

# Context Pack — us_booking_confirmation_email

Pre-digested domain slice for build/verify/security. Read this instead of all of `business_logic.md`.

## Service: notifications

### Relevant Entities
- **`public.notifications`** (created by `us_email_verification`) — the §M sent-email ledger; this
  story writes `kind ∈ {booking_confirmation, booking_reminder}` rows. `dedupe_key` unique.
- **`public.scheduled_notifications`** (this story creates it) — durable reminder queue.
  - `id uuid PK`
  - `kind notification_kind` — `booking_reminder` in v1
  - `booking_id uuid` — scheduling-owned id (no cross-service FK; re-validated at fire time)
  - `mother_id uuid`, `to_email citext` — recipient snapshot
  - `fire_at timestamptz` — `start_at − 2h`
  - `status scheduled_status` enum: `pending | sending | fired | suppressed | rescheduled | skipped`
  - `claimed_at timestamptz` — set when a worker claims the row (`sending`); reaper requeues if stuck
  - `dedupe_key text UNIQUE` — `booking_reminder:<booking_id>` (also the Resend idempotency key)
  - `payload jsonb` — rendered-email inputs (service/provider/room/start)
- **`BOOKINGS`** (scheduling, read-only) — `status ∈ {booked, in_progress, done, cancelled, no_show}`,
  `start_at`; re-read at fire time to suppress stale reminders (AC-4).
- **`public.audit_log`** — append `notification.*` entries (recipient + entity, no secrets).

### Relevant Workflows (§5 — Booking)
- On `scheduling.booking.created`: send a **confirmation** via Resend + record `NOTIFICATIONS`;
  if `start_at − now() ≥ 2h`, insert a `SCHEDULED_NOTIFICATIONS` reminder at `start_at − 2h` (else
  none — walk-in/same-day, AC-5).
- A **cron worker** (pg_cron → internal endpoint, or Nest `@Interval` — D-3) fires reminders with
  **claim → commit → send → confirm** (BLOCKING FIX — the send must NOT sit inside the txn):
  1. **Txn 1 (claim):** `status='pending' AND fire_at <= now()` with `FOR UPDATE SKIP LOCKED` →
     `UPDATE … SET status='sending', claimed_at=now() RETURNING …`; insert the `NOTIFICATIONS queued`
     row (`ON CONFLICT (dedupe_key) DO NOTHING`); re-validate the booking; **COMMIT**.
  2. **Send OUTSIDE any txn** via Resend with `Idempotency-Key = dedupe_key` (`booking_reminder:<id>`).
  3. **Txn 2 (confirm):** `NOTIFICATIONS queued → sent` + scheduled row `fired`; on failure → row
     back to `pending` with backoff.
  4. **Reaper:** requeues rows stuck in `sending` past a timeout (`claimed_at` basis) → `pending`.
  - Guarantee: at-least-once transport, **effectively exactly-once to the user** via the persisted
    `dedupe_key` + the Resend idempotency key — closes the crash-after-send-before-commit window.
- On `scheduling.booking.cancelled`/`.updated`: suppress or reschedule the pending reminder (AC-4,
  EDGE-2).

### Invariants That Apply
- At most one confirmation + one reminder per booking — `dedupe_key` unique on `NOTIFICATIONS`
  (AC-6, EDGE-4).
- At most one pending reminder per booking — `dedupe_key` unique on `SCHEDULED_NOTIFICATIONS`.
- Reminder scheduled only if `start_at − now() ≥ 2h` at creation (AC-5).
- Reminder fires only if booking still `booked`/`in_progress`, `start_at` unchanged, start still
  future — **re-validated at fire time** (AC-4, EDGE-2, EDGE-3).
- `NOTIFICATIONS.status` forward-only `queued → sent | failed`; retry transitions, never
  re-inserts (EDGE-1).
- The Resend send is performed **outside** the claiming transaction (claim→commit→send→confirm) with
  a **Resend idempotency key** = `dedupe_key`; a reaper requeues rows stuck in `sending`. Neither
  concurrent workers (`FOR UPDATE SKIP LOCKED` + unique `dedupe_key`) nor a crash-after-send can
  double-fire (BLOCKING FIX).
- `scheduled_notifications` + `notifications` are **service-role only** (no client RLS access).

### Money / formatting notes
- N/A (no money rendered in confirmation/reminder; that is the receipt story).

## Cross-Service Dependencies

| Direction | Other party | Mechanism | Notes |
|---|---|---|---|
| scheduling → notifications | scheduling | in-process events `scheduling.booking.created` / `.cancelled` / `.updated` | payload: booking id, recipient, service/provider/room/start/type (DEP-1) |
| notifications → Resend | email provider | Resend SDK `emails.send` + React Email | **introduced here**; reused by `us_receipt_email` (DEP-3) |
| notifications → scheduling (read) | scheduling | read booking status + start_at at fire time | suppress stale reminders (AC-4) |
| notifications → audit | shared `audit_log` | append `notification.booking_confirmation.sent` / `…reminder.sent` | recipient + entity; no secrets (§M+2) |
| cron → notifications | pg_cron / Nest worker | minute poll of `scheduled_notifications` | `FOR UPDATE SKIP LOCKED`, fire once (D-3) |
