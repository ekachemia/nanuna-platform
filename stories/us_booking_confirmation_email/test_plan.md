---
story_id: us_booking_confirmation_email
status: needs-test
author: verify-engine
created: 2026-07-04
last_run: 2026-07-04
result: pass
layer: be
loop_counter: 0
---

# Test Plan — Booking confirmation & reminder [layer=be]

Event-driven / system story (`side: system`, no interactive UI). The notifications
service consumes scheduling's booking events, sends a confirmation immediately and
schedules a 2h-before reminder in a durable `scheduled_notifications` queue fired by
a claim → commit → send → confirm worker + reaper. Resend is MOCKED in every test
(no real send). Tests run against the LIVE dev DB (migration 0018 applied).

## Coverage Matrix

| ID | Source | Test name | Type | Status |
|---|---|---|---|---|
| AC-1 confirmation on booking.created + reminder scheduled at start−2h | spec.md | test/notifications/booking-confirmation.test.ts:ac1_records one sent NOTIFICATIONS row, an audit entry, and a reminder at start−2h | integration | ✓ passing |
| AC-1 room absent ⇒ confirmation still valid (no room line) | spec.md | booking-confirmation.test.ts:ac1_room absent ⇒ confirmation still sent and valid | integration | ✓ passing |
| AC-2 reminder fired 2h before for a still-valid booking | spec.md | test/notifications/booking-reminder.test.ts:ac2_claims, sends with idempotency key, marks sent + audit + scheduled fired | integration | ✓ passing |
| AC-3 successful send recorded sent + AUDIT_LOG | spec.md | booking-reminder.test.ts:ac2_... (audit assertion) + booking-confirmation.test.ts:ac1_... | integration | ✓ passing |
| AC-3 failure recorded failed + reason (not silently dropped) | spec.md | booking-reminder.test.ts:edge1_... + booking-bounce.test.ts:edge5_... | integration | ✓ passing |
| AC-4 cancelled/no_show ⇒ reminder suppressed (fire-time re-validation) | spec.md | booking-reminder.test.ts:ac4_a due reminder for a cancelled booking is suppressed | integration | ✓ passing |
| AC-4 cancel/no_show EVENT ⇒ pending reminder suppressed | spec.md | test/notifications/booking-changed.test.ts:ac4_event_cancelled / ac4_event_no_show | integration | ✓ added, passing |
| AC-5 walk-in / start <2h ⇒ confirmation, NO reminder scheduled | spec.md | booking-confirmation.test.ts:ac5_no SCHEDULED_NOTIFICATIONS row when start <2h | integration | ✓ passing |
| AC-6 duplicate booking.created ⇒ exactly one confirmation + one reminder | spec.md | booking-confirmation.test.ts:ac6_second identical event ⇒ exactly one confirmation + one reminder | integration | ✓ passing |
| EDGE-1 provider timeout/transient ⇒ failed + requeue w/ backoff; retry ⇒ sent, no dup | spec.md | booking-reminder.test.ts:edge1_a failed send records failed + requeues, then a later poll sends once | integration | ✓ passing |
| EDGE-2 booking moved into 2h window ⇒ not fired for old time (re-validation) | spec.md | booking-reminder.test.ts:edge2_moved into the 2h window ⇒ suppressed | integration | ✓ passing |
| EDGE-2 reschedule EVENT ⇒ fire_at updated (still ≥2h) or suppressed (<2h) | spec.md | booking-changed.test.ts:edge2_event_moved still ≥2h / moved into the 2h window | integration | ✓ added, passing |
| EDGE-3 appointment already started ⇒ skipped, no late force-send | spec.md | booking-reminder.test.ts:edge3_a due reminder whose start is now in the past is skipped | integration | ✓ passing |
| EDGE-4 duplicate event delivery ⇒ exactly one row (dedupe) | spec.md | booking-confirmation.test.ts:ac6_... (dedupe no-op) | integration | ✓ passing |
| EDGE-4 concurrent cron workers ⇒ exactly one claims + sends (REAL parallel txns) | spec.md / tech charter | test/notifications/booking-reminder-race.test.ts:edge4_two workers poll the same due reminder ⇒ exactly one fires | concurrency | ✓ passing |
| EDGE-5 hard bounce / invalid recipient ⇒ failed + reason, not retried indefinitely | spec.md | test/notifications/booking-bounce.test.ts:edge5_confirmation hard bounce records failed + reason / redelivered event does not re-attempt | integration | ✓ added, passing |
| BLOCKING FIX crash-after-send ⇒ reaper requeues, re-claim retries w/ same key, user emailed once | tech.md D-5 / test charter | booking-reminder.test.ts:crash_stuck sending row is reaped, re-claimed, retried with same key, user emailed once | integration | ✓ passing |
| §M+2 no token/PII leak into ledger or audit | spec.md / threat model | booking-confirmation.test.ts:no_pii_persisted rows contain only booking metadata | integration | ✓ passing |
| RISK-1 reminder granularity (≤60s poll) | tech.md | (none) | — | ⚠ deferred — non-functional timing; poll interval is a constant (POLL_INTERVAL_MS=60s), not behaviourally testable without wall-clock |
| RISK-2 cross-service booking_id without FK / orphan | tech.md | booking-reminder.test.ts:ac4_... (reader returns null ⇒ suppressed) | integration | ✓ covered by fire-time re-validation (state=null path) |

## Gap Analysis (filled by verify engine)

- **AC-4 via cancel/reschedule EVENT (`handleBookingChanged`)** — build tested AC-4 only
  via fire-time re-validation; the event-driven suppression/reschedule path (the
  primary, belt-and-braces mechanism) had zero test. Added
  `test/notifications/booking-changed.test.ts` (5 tests): cancelled/no_show suppress,
  moved-≥2h reschedule fire_at, moved-<2h suppress, and a state-transition guard that
  a change event does NOT resurrect an already-`fired` reminder.
- **EDGE-5 hard bounce / invalid recipient** — build covered a transient timeout
  (EDGE-1, which requeues) but not the distinct permanent-failure class. Added
  `test/notifications/booking-bounce.test.ts` (3 tests): confirmation hard bounce ⇒
  `failed` + reason (one attempt, not retried); redelivered event after a bounce is a
  dedupe no-op (address not hammered); the bounced booking still scheduled its reminder.

## Code Review (Phase 3b)

Reviewed the PR #77 diff (services/api/src/modules/notifications/*, scheduled-notifications
schema, migration 0018) against tech.md contract + spec ACs.

- **Contract conformance** — advisory: PASS. `BookingCreatedEvent`/`BookingChangedEvent` Zod
  DTOs, `ScheduledStatus` enum, `dedupe_key` scheme (`booking_confirmation:<id>` /
  `booking_reminder:<id>`), the `scheduled_notifications` Drizzle schema, and migration 0018
  all match the Typed Contract Slot exactly (names, types, nullability, indexes).
- **Concurrency / golden-race fidelity** — PASS. `FOR UPDATE SKIP LOCKED` + `status='pending'`
  predicate for claim; send performed OUTSIDE the claiming txn (claim → commit → send →
  confirm, D-5); Resend idempotency key = dedupe_key; reaper requeues rows stuck in `sending`.
  The persisted `NOTIFICATIONS.dedupe_key` (committed before the send) + the idempotency key
  close the crash-after-send-before-commit window.
- **Security** — PASS. `scheduled_notifications` RLS enabled, no client policies (service-role
  only); audit rows carry recipient + entity only, actor_user_id=null (system), no token/link;
  verified by the no_pii test and the pre-existing notifications-rls tests.
- **Advisory (non-blocking)**: EDGE-5 "not retried indefinitely" — the *reminder* send-failure
  path requeues every failure with backoff (no bounce-vs-timeout distinction); a persistently
  bouncing reminder would retry each poll until fire-time re-validation `skip`s it once the
  appointment starts — bounded, not infinite, and matches the tech.md D-5/EDGE-1 design. The
  *confirmation* path (where a first bounce lands) is terminal `failed`. Matches the contract →
  advisory only, not blocking.

No blocking findings.

## Merge-conflict handling

`git merge origin/main` (030d819..a9cd172) auto-resolved with NO conflicts. Verified the two
files the handoff flagged for a UNION merge landed correctly:
- `services/api/src/db/schema/index.ts` — all exports present incl. `scheduled-notifications.js`
  plus every other merged story's table (bookings, visits, custody-*, catalog-items, line-items…).
- `notifications.module.ts` — registers `NotificationsService` (email_verification recorder, from
  main) UNION the booking providers (`BookingNotificationsService`, `ReminderWorker`, `EMAIL_SENDER`,
  `BOOKING_STATE_READER`, `CLOCK`). No receipt provider exists on main yet (us_receipt_email is a
  separate unmerged branch), so the correct union = recorder + booking providers, which is what the
  merged file has. Nothing dropped.

## Run Results

| Run # | Date | Result | Failures | Notes |
|---|---|---|---|---|
| 1 | 2026-07-04 | pass | 0 | typecheck clean. Full API suite: 73 files / 572 tests all passing (exit 0), no regressions. notifications dir 55/55; 8 new gap tests added. |

## Coverage Summary

- ACs covered: 6/6 (all passing) — coverage gate PASS
- EDGEs covered: 5/5 (all passing)
- RISKs tested: 1/2 (RISK-1 deferred — poll-interval timing, non-behavioural; RISK-2 covered)
- Golden tests: no-double-fire concurrency (EDGE-4) + crash recovery passing
- Code review: 0 blocking, 1 advisory
