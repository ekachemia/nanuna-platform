---
story_id: us_booking_confirmation_email
status: draft
author: tech-architect
created: 2026-06-26
services:
  - notifications
sensitivity: false
verdict: ready
complexity: small
services_modified: [notifications]
services_read: [scheduling, identity]
service_description_review_needed: yes
---

# Tech Design — Booking confirmation & reminder

## Summary

This is the **first notifications-owned send** — it introduces the **Resend** client + **React
Email** templating that the receipt story reuses. On the in-process `scheduling.booking.created`
event it (1) renders and sends a **confirmation** email immediately, and (2) **schedules a reminder
to fire 2 hours before the appointment start** by inserting a row into a new
**`SCHEDULED_NOTIFICATIONS`** table with `fire_at = start_at − 2h`. A **cron worker** (Supabase
`pg_cron` calling an internal NestJS endpoint, or a Nest `@Interval` sweep — D-3) polls that table
every minute for due, un-fired, still-valid reminders and sends them. Both sends record a
**`NOTIFICATIONS`** row (`kind ∈ {booking_confirmation, booking_reminder}`) and are **idempotent**
via a unique `dedupe_key` per `(kind, booking_id)`. The reminder is **suppressed/rescheduled** when
the booking is cancelled/no-show or its time changes (AC-4), and is **not scheduled** for
walk-ins/same-day bookings whose start is under 2h away (AC-5). Key tradeoff (D-3): a polled
`SCHEDULED_NOTIFICATIONS` table (vs. an external delayed-job queue) keeps the stack to
Postgres+Nest, makes cancellation a simple row update, and is crash-safe (durable in Postgres) at
the cost of up-to-1-minute reminder granularity — acceptable for a 2-hour-ahead reminder.

## Proposed Approach

- **Confirmation (AC-1):** `@OnEvent('scheduling.booking.created')` handler receives
  `{ booking_id, mother_id, to_email, service_name, provider_name, room_name, start_at, end_at,
  type }`. It:
  1. In a short txn: `INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` a `NOTIFICATIONS` row
     `{ kind:'booking_confirmation', dedupe_key:'booking_confirmation:'+booking_id, status:'queued' }`,
     then COMMIT. If no-op ⇒ duplicate event, stop (AC-6 / EDGE-4).
  2. Render the bilingual React Email confirmation template; call **Resend** `emails.send` **outside
     the txn** with `Idempotency-Key: 'booking_confirmation:'+booking_id` (same claim→commit→send
     ordering as the reminder, so a crash-after-send-before-commit cannot double-send — the persisted
     `queued` dedupe row + the Resend idempotency key together close the window).
  3. On accept ⇒ transition `queued → sent`, `sent_at`, write `AUDIT_LOG`; on reject/timeout ⇒
     `status='failed'` + `failure_reason`, eligible for retry (AC-3 / EDGE-1, EDGE-5).
  4. **Schedule the reminder** (same transaction as step 1): if `start_at − now() ≥ 2h` insert a
     `SCHEDULED_NOTIFICATIONS` row `{ kind:'booking_reminder', booking_id, fire_at: start_at − 2h,
     status:'pending', dedupe_key:'booking_reminder:'+booking_id }` (`ON CONFLICT DO NOTHING`). If
     `< 2h` away (walk-in / same-day) ⇒ **no reminder row** (AC-5).
- **Reminder firing (AC-2) — claim → commit → send → confirm (BLOCKING FIX).** The original design
  called Resend **inside** the `FOR UPDATE SKIP LOCKED` transaction; a crash (or commit failure)
  *after* the send was accepted but *before* commit rolled back the `NOTIFICATIONS` dedupe row and
  the `fired` mark, so the next poll re-selected the row and **re-sent** the reminder. The send is
  now split out of the claiming transaction:
  1. **Txn 1 — claim (short, no network call).** A **cron worker** runs every minute (D-3):
     ```sql
     UPDATE scheduled_notifications
        SET status='sending', claimed_at=now()
      WHERE id IN (
        SELECT id FROM scheduled_notifications
         WHERE status='pending' AND fire_at <= now()
         FOR UPDATE SKIP LOCKED
         LIMIT :batch )
     RETURNING id, booking_id, mother_id, to_email, payload;
     ```
     then **COMMIT**. In the same transaction, atomically `INSERT ON CONFLICT (dedupe_key) DO
     NOTHING` the `NOTIFICATIONS` (`kind='booking_reminder'`) row at `status='queued'` so its unique
     `dedupe_key` is already persisted before any send. `FOR UPDATE SKIP LOCKED` + the `status`
     predicate keep concurrent workers from claiming the same row (EDGE-4).
  2. **Re-validate the booking** (cheap read, can be in txn 1) by reading scheduling state (`status`
     still `booked`/`in_progress` and `start_at` unchanged). If cancelled/no_show/moved ⇒ mark the
     scheduled row `status='suppressed'`/`'rescheduled'`, do not claim/send (AC-4). If the
     appointment has **already started** ⇒ `status='skipped'`, no late force-send (EDGE-3).
  3. **Send OUTSIDE any transaction.** Call Resend `emails.send` with a **Resend idempotency key
     derived from the dedupe key** (`Idempotency-Key: 'booking_reminder:'+booking_id`) so a retry
     after an ambiguous response (or a re-claim of a stuck row) **cannot double-send** — Resend
     collapses the duplicate request server-side.
  4. **Txn 2 — confirm.** On success ⇒ transition the `NOTIFICATIONS` row `queued → sent` (`sent_at`),
     write `AUDIT_LOG`, mark the scheduled row `status='fired'`. On failure ⇒ `NOTIFICATIONS`
     `status='failed'` + `failure_reason` and the scheduled row back to `status='pending'` with a
     backoff (`fire_at` bumped) for retry; the persisted `queued` `NOTIFICATIONS` `dedupe_key` row
     blocks a duplicate insert, and the Resend idempotency key blocks a duplicate send.
  5. **Reaper (crash recovery).** A sweep requeues rows stuck in `status='sending'` past a timeout
     (`claimed_at < now() − reaper_timeout`) back to `pending`. A crash between send-accept and
     txn-2-commit therefore leads to a **re-claim and a retry that the Resend idempotency key
     de-duplicates** — the user is never emailed twice.
  - **Guarantee:** delivery is **at-least-once at the transport level, made effectively
    exactly-once to the user** by (a) the persisted `NOTIFICATIONS.dedupe_key` and (b) the Resend
    idempotency key on the send. The crash-after-send-before-commit window is now closed.
- **Cancellation / reschedule (AC-4):** the handler also listens for
  `scheduling.booking.cancelled` / `scheduling.booking.updated`. On cancel/no_show ⇒ set the
  pending `SCHEDULED_NOTIFICATIONS` row `status='suppressed'`. On time change ⇒ update `fire_at =
  new_start − 2h` (or `suppress` if the new start is past/within 2h, EDGE-2). Belt-and-braces: the
  cron worker re-validates at fire time regardless, so a missed cancel event still cannot send a
  stale reminder.
- **Resend + React Email** introduced here: a `ResendModule` wraps the SDK; bilingual (Georgian
  primary + English) templates live under `apps/web` shared email package or
  `services/notifications/emails`. The receipt story reuses this client (DEP shared).
- **Drizzle** models `SCHEDULED_NOTIFICATIONS` and extends `NOTIFICATIONS` usage (table created by
  `us_email_verification`); SQL emitted to `supabase/migrations/`.

## Typed Contract Slot

### Typed contract — Stack set (TypeScript / NestJS DTOs + Zod)

```ts
// Consumed in-process event (published by scheduling)
export const BookingCreatedEvent = z.object({
  booking_id: z.string().uuid(),
  mother_id: z.string().uuid(),
  to_email: z.string().email().transform((e) => e.trim().toLowerCase()),
  service_name: z.string(),
  provider_name: z.string(),
  room_name: z.string().nullable(),       // room may be absent (UX: omit row)
  start_at: z.string().datetime(),        // appointment start (with tz)
  end_at: z.string().datetime(),
  type: z.enum(['appointment', 'walk_in']),
});
export type BookingCreatedEvent = z.infer<typeof BookingCreatedEvent>;

export const BookingChangedEvent = z.object({
  booking_id: z.string().uuid(),
  new_status: z.enum(['booked', 'in_progress', 'done', 'cancelled', 'no_show']).optional(),
  new_start_at: z.string().datetime().optional(),
});
export type BookingChangedEvent = z.infer<typeof BookingChangedEvent>;

export type ScheduledStatus =
  // 'sending' = claimed by a worker, send in flight (out of txn); reaped back to 'pending' if stuck
  | 'pending' | 'sending' | 'fired' | 'suppressed' | 'rescheduled' | 'skipped';

// SCHEDULED_NOTIFICATIONS (this story owns it)
export interface ScheduledNotification {
  id: string;
  kind: 'booking_reminder';     // only reminder is scheduled in v1
  bookingId: string;
  fireAt: string;               // start_at − 2h
  status: ScheduledStatus;
  claimedAt: string | null;     // set when a worker claims the row ('sending'); reaper timeout basis
  dedupeKey: string;            // 'booking_reminder:<booking_id>' (also the Resend idempotency key)
  createdAt: string;
  updatedAt: string;
}

// (NotificationRecord / NotificationKind / NotificationStatus are defined in us_email_verification's contract)
```

### Invariants

- **At most one confirmation and one reminder per booking** — unique `dedupe_key` on `NOTIFICATIONS`
  (`booking_confirmation:<id>`, `booking_reminder:<id>`); duplicate events are no-ops (AC-6, EDGE-4).
- **At most one pending `SCHEDULED_NOTIFICATIONS` row per booking** — unique `dedupe_key`; a reminder
  is scheduled at most once (EDGE-4).
- A reminder is scheduled **only if** `start_at − now() ≥ 2h` at creation (AC-5).
- A reminder **fires only if** the booking is still `booked`/`in_progress`, `start_at` unchanged, and
  the start is still in the future — re-validated at fire time, not just at schedule time (AC-4,
  EDGE-2, EDGE-3).
- `fire_at = start_at − 2h`; a reschedule updates `fire_at` to the new start − 2h, or suppresses
  (EDGE-2).
- `NOTIFICATIONS.status` is forward-only `queued → sent | failed`; never re-inserted on retry
  (EDGE-1).
- **The Resend send is performed OUTSIDE the claiming transaction** (claim→commit→send→confirm); the
  network call never sits inside `FOR UPDATE SKIP LOCKED`. The scheduled-row lifecycle is
  `pending → sending → (fired | back to pending w/ backoff)`; a reaper requeues rows stuck in
  `sending` past a timeout (BLOCKING FIX).
- **Effectively exactly-once delivery to the user** under at-least-once transport: guaranteed by (a)
  the persisted `NOTIFICATIONS.dedupe_key` row written before the send + (b) a **Resend idempotency
  key** derived from the dedupe key on every `emails.send`. A crash after send-accept but before
  commit results only in a re-claim + a retry that Resend de-duplicates — never a second email.
- Concurrent cron workers never double-claim — `FOR UPDATE SKIP LOCKED` + the `status='pending'`
  predicate + the `NOTIFICATIONS`/Resend dedupe keys.

## Schema Changes

### New / modified tables

| Table | Change | Notes |
|---|---|---|
| `public.scheduled_notifications` | add | Durable reminder queue polled by the cron worker; this story creates it. |
| `public.notifications` | (existing) | Created by `us_email_verification`; this story writes `booking_confirmation`/`booking_reminder` rows. |
| `public.audit_log` | (existing) | Append `notification.*` entries. |

### New / modified columns

| Table | Column | Type | Nullable | Default | Notes |
|---|---|---|---|---|---|
| scheduled_notifications | id | uuid | no | gen_random_uuid() | PK |
| scheduled_notifications | kind | notification_kind (enum) | no | — | `booking_reminder` in v1 |
| scheduled_notifications | booking_id | uuid | no | — | subject booking (scheduling-owned id; no cross-service FK) |
| scheduled_notifications | mother_id | uuid | no | — | recipient (denorm for send) |
| scheduled_notifications | to_email | citext | no | — | recipient address snapshot |
| scheduled_notifications | fire_at | timestamptz | no | — | `start_at − 2h` |
| scheduled_notifications | status | scheduled_status (enum) | no | `'pending'` | pending, **sending**, fired, suppressed, rescheduled, skipped |
| scheduled_notifications | claimed_at | timestamptz | yes | — | set when a worker claims the row (`sending`); reaper requeues if `claimed_at < now() − reaper_timeout` (BLOCKING FIX) |
| scheduled_notifications | dedupe_key | text | no | — | unique: `booking_reminder:<booking_id>` |
| scheduled_notifications | payload | jsonb | no | — | rendered-email inputs (service/provider/room/start) |
| scheduled_notifications | created_at | timestamptz | no | now() | |
| scheduled_notifications | updated_at | timestamptz | no | now() | |

### Indexes

| Table | Columns | Type | Reason |
|---|---|---|---|
| scheduled_notifications | dedupe_key | unique | one reminder schedule per booking (EDGE-4) |
| scheduled_notifications | (status, fire_at) | btree | the cron worker's due-row poll: `status='pending' AND fire_at <= now()` |
| scheduled_notifications | (status, claimed_at) | btree | the reaper's stuck-row sweep: `status='sending' AND claimed_at < now() − reaper_timeout` |

### Migration steps

1. `CREATE TYPE scheduled_status AS ENUM ('pending','sending','fired','suppressed','rescheduled','skipped');` — reversible: `DROP TYPE`.
2. `CREATE TABLE public.scheduled_notifications (...)` (incl. `claimed_at timestamptz NULL`) with unique `dedupe_key` + the `(status, fire_at)` and `(status, claimed_at)` indexes — reversible: `DROP TABLE`.
3. (cron) `SELECT cron.schedule('fire-due-reminders', '* * * * *', $$ ... $$);` via **pg_cron** to invoke the internal reminder-sweep (claim→commit→send→confirm), OR register a Nest `@Interval(60000)` worker — D-3. A second sweep is the **reaper** that requeues rows stuck in `sending`. Reversible: `cron.unschedule` / remove the worker. (Not a schema change if Nest-side.)
4. RLS on `public.scheduled_notifications`: **service-role only** (internal queue, no client access) — reversible: disable RLS.

> Depends on `us_email_verification`'s `public.notifications` + `notification_kind`/`notification_status`
> enums and `us_mother_signup`'s `citext` + `audit_log`.

## Test Charter

### Happy path
- `scheduling.booking.created` for an appointment ≥2h out ⇒ confirmation sent
  (`NOTIFICATIONS kind=booking_confirmation status=sent`, `AUDIT_LOG`), **and** one
  `SCHEDULED_NOTIFICATIONS` row at `fire_at = start_at − 2h`. (AC-1)
- Cron worker at `fire_at` for a still-valid booking ⇒ row claimed `pending → sending` (txn 1,
  `claimed_at` set) + `NOTIFICATIONS` `queued` row persisted, send via Resend **outside the txn** with
  the `booking_reminder:<id>` idempotency key, then `NOTIFICATIONS status=sent` + scheduled row
  `status=fired` (txn 2). (AC-2)

### Boundary / edge cases
- **Walk-in / start <2h away:** confirmation sent, **no** `SCHEDULED_NOTIFICATIONS` row created. (AC-5)
- **Booking moved earlier into the 2h window:** scheduled row `fire_at` updated; if new start is
  now <2h/past ⇒ suppressed; reminder never fires for the old time. (EDGE-2)
- **Reminder due during provider outage / appointment already started:** scheduled row `skipped`,
  no late force-send. (EDGE-3)
- Room absent in payload ⇒ confirmation renders without the room row (UX), still valid. (AC-1)

### Failure modes
- Confirmation/reminder send times out or is rejected ⇒ `NOTIFICATIONS status=failed` +
  `failure_reason`; the reminder's scheduled row goes back to `pending` with a backoff (`fire_at`
  bumped); retry transitions the existing `queued/failed` `NOTIFICATIONS` row → `sent`, no duplicate
  insert. (AC-3, EDGE-1)
- Hard bounce / invalid recipient ⇒ `status=failed` with reason; not retried indefinitely. (EDGE-5)
- **Cancelled/no_show booking:** pending scheduled row suppressed; reminder never sent — verified
  both via the cancel event and via fire-time re-validation. (AC-4)
- **Crash-after-send recovery (BLOCKING FIX, required):** simulate the worker accepting a Resend
  send for a claimed (`sending`) reminder, then crashing **before txn 2 commits** (the `fired` mark +
  `NOTIFICATIONS sent` are lost). Assert: (a) the reaper requeues the stuck `sending` row to
  `pending`; (b) the next poll re-claims and retries the send with the **same Resend idempotency
  key**; (c) Resend de-duplicates so the mother receives the reminder **exactly once** (assert the
  send is invoked with an idempotency key, and the user-visible send count is 1); (d) end state is a
  single `NOTIFICATIONS booking_reminder status=sent` row + scheduled row `fired`. This proves the
  send is split out of the claiming txn and the crash window is closed.

### Idempotent de-dupe (required)
- **Duplicate `scheduling.booking.created`:** delivered twice ⇒ exactly one confirmation row and
  exactly one scheduled-reminder row; second event no-ops on both `dedupe_key`s. (AC-6, EDGE-4)
- **Concurrent cron workers:** two workers poll the same due reminder ⇒ exactly one worker claims it
  (`pending → sending` under `FOR UPDATE SKIP LOCKED` + the `status` predicate); exactly one
  `booking_reminder` `NOTIFICATIONS` row and one send result. **Concurrency test with real parallel
  transactions.** (EDGE-4)

### Integration points

| Dependency | Test approach | Notes |
|---|---|---|
| In-process event bus (EventEmitter2) | real | emit booking.created / cancelled / updated |
| Resend SDK | stub / contract | assert `emails.send` called with rendered template **and an `Idempotency-Key` derived from `dedupe_key`** (don't hit Resend; capture via local inbucket if available); simulate accept-then-crash for the recovery test |
| React Email templates | real (snapshot) | render confirmation + reminder; assert bilingual fields + plain-text multipart |
| pg_cron / Nest interval worker | real | `supabase db reset` + advance clock / invoke sweep; assert due rows fire once |
| scheduling state read (re-validation) | stub / contract | booking status + start_at at fire time (AC-4) |

## Threat Model

**Sensitivity flag:** false

Rationale: internal transactional email; no credentials, cards, or tokens handled. Recipient email
+ booking metadata (service/provider/room/time) are non-secret operational data the mother already
owns. The reminder queue and send ledger are service-role-only. No new PII exposure beyond email.

### Assets at risk
- Recipient email (PII); booking details; the `SCHEDULED_NOTIFICATIONS` queue + `NOTIFICATIONS`
  ledger integrity.

### Threat vectors

| Vector | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Stale reminder leaks a cancelled appointment | med | low | Fire-time re-validation against scheduling state + cancel-event suppression (AC-4) |
| Double-send under at-least-once events / concurrent workers / **crash-after-send** | med | low | `dedupe_key` unique index + `FOR UPDATE SKIP LOCKED` for concurrency; **send split out of the claiming txn (claim→commit→send→confirm) + Resend idempotency key + reaper** for crash recovery (EDGE-4, BLOCKING FIX) |
| Email bombing via duplicate booking events | low | low | De-dupe per booking; one confirmation + one reminder max |
| Cross-tenant read of the queue/ledger | low | low | service-role-only RLS (no client access) |

### Controls required
- Service-role-only access to `scheduled_notifications` + `notifications`.
- DB-enforced de-dupe before any send/audit write; the `NOTIFICATIONS.dedupe_key` row is persisted
  (committed) **before** the Resend call.
- Audit entries record recipient + entity, never secrets.
- Cron worker uses `SKIP LOCKED` for concurrency; the Resend call is made **outside** the claiming
  txn (claim→commit→send→confirm) with a **Resend idempotency key**, and a reaper requeues stuck
  `sending` rows — so neither concurrent workers nor a crash-after-send can double-fire.

## Risks

### RISK-1 (low): Reminder granularity vs. delayed-job precision
A 1-minute poll means the reminder may fire up to ~60s after the exact `start_at − 2h` mark. Blast
radius: cosmetic (a reminder ~2h±1min before). Mitigation: acceptable for a 2-hour-ahead reminder;
documented in D-3. A finer external queue is an explicit non-goal for v1.

### RISK-2 (low): Cross-service `booking_id` without FK
`scheduled_notifications.booking_id` references a scheduling-owned id with no DB FK (separate
bounded context). Blast radius: an orphaned reminder row if a booking is hard-deleted. Mitigation:
fire-time re-validation reads scheduling state and suppresses if the booking is gone (AC-4);
soft-cancel is the normal path. Non-blocking.

## Non-Functional Requirements
- **NFR-1**: Confirmation handling is async, off the booking critical path — never blocks
  `scheduling.booking.created`.
- **NFR-2**: Reminder fires within 1 minute of `start_at − 2h` (poll granularity, RISK-1).
- **NFR-3**: De-dupe + no-double-fire correct under at-least-once delivery, concurrent workers, **and
  crash-after-send-before-commit** — DB-enforced dedupe row persisted before the send + Resend
  idempotency key + reaper (claim→commit→send→confirm).

## Dependencies
- **DEP-1**: scheduling publishes `scheduling.booking.created` (+ `cancelled`/`updated`) with the
  contract payload (booking id, recipient, service/provider/room/start/type).
- **DEP-2**: `us_email_verification` created `public.notifications` + the `notification_kind`/
  `notification_status` enums (this story extends their use and adds `scheduled_notifications`).
- **DEP-3**: Resend account + verified sending domain + React Email package (introduced here; reused
  by `us_receipt_email`).
- **DEP-4**: pg_cron extension enabled (if D-3 cron path) or a Nest scheduler worker deployed.

## Decisions Log

### D-1: Confirmation on create + reminder 2h before
**Chosen: send a confirmation immediately on `scheduling.booking.created`; schedule a reminder at `start_at − 2h`.**
Rationale (per locked architecture + spec D-1): the epic concentrates email delivery in
`notifications`; the reminder reduces no-shows (§5). Confirmation is synchronous-to-event; reminder
is durable-scheduled.
Considered and rejected: reminder computed ad-hoc by a query each poll without a queue table (no
clean cancel/suppress story; harder to test).

### D-2: Idempotency keying
**Chosen: unique `dedupe_key` per `(kind, booking_id)` on both `NOTIFICATIONS` and `SCHEDULED_NOTIFICATIONS`.**
Rationale (per locked architecture): de-dupe at-least-once events; one confirmation + one reminder
max. DB-enforced via unique index + `ON CONFLICT`.
Considered and rejected: app-level "already sent?" checks (race under EDGE-4).

### D-3: Reminder scheduling mechanism
**Chosen: durable `SCHEDULED_NOTIFICATIONS` table polled every minute by a cron worker (pg_cron → internal endpoint, or a Nest `@Interval` sweep), with `FOR UPDATE SKIP LOCKED`.**
Rationale (per locked architecture): keeps the stack to Postgres + Nest (no new infra), makes
cancel/reschedule a row update, is crash-safe (durable in Postgres), and is trivially testable.
Trade-off: ~1-minute granularity (RISK-1), acceptable for a 2h-ahead reminder.
Considered and rejected: external delayed-job queue (BullMQ/Redis — new infra for v1); Supabase
Edge scheduled function only (still needs the queue table; logic better co-located with the module).

### D-5: Claim → commit → send → confirm; send is outside the transaction (BLOCKING FIX)
**Chosen: a short txn claims the due row (`pending → sending`, `claimed_at`) and persists the `NOTIFICATIONS queued` dedupe row, then COMMITs; Resend `emails.send` runs OUTSIDE any txn with an idempotency key derived from `dedupe_key`; a second txn confirms `sent`+`fired` (or requeues `pending` with backoff on failure); a reaper requeues rows stuck in `sending`.**
Rationale: the original design called Resend **inside** the `FOR UPDATE SKIP LOCKED` transaction, so
a crash (or commit failure) after send-accept but before commit rolled back the dedupe row and the
`fired` mark, and the next poll re-sent the reminder. `SKIP LOCKED` only covers *simultaneous*
workers, not the *crash-after-send-before-commit* window the at-least-once hazard (EDGE-4 / §M+3.4)
demands be closed. Splitting the send out of the commit, persisting the dedupe key first, and adding
a Resend idempotency key makes delivery **at-least-once at transport, effectively exactly-once to the
user**.
Considered and rejected: send inside the claiming txn (the original defect — double-send on crash);
no idempotency key, relying only on the rolled-back DB row (re-send on crash); a full external outbox
relay (more infra than v1 needs — the claim+reaper pattern is sufficient on Postgres).

### D-4: Sensitivity = false
**Chosen: non-sensitive.**
Rationale (per locked architecture): no tokens/cards/credentials; booking metadata + email only.

## Challenges back to BA
(none — verdict: ready. Carried, non-blocking: Q-UX-2 .ics attachment and per-recipient locale are
deferred; reminder granularity accepted per D-3/RISK-1.)
