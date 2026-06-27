---
story_id: us_booking_confirmation_email
title: Booking confirmation & reminder
status: needs-design
phase: "§5 — Booking"
side: system
service: notifications
entities_touched: [NOTIFICATIONS, AUDIT_LOG]
state_machines_touched: ["NOTIFICATIONS.status (queued → sent | failed)"]
complexity: small
created_at: 2026-06-26
epic: epic_notifications
derived_from: [C12]
---

# Booking confirmation & reminder

## User Story
As **Nanuna's notification system** (event-driven, no human actor), I want to email a mother a
confirmation when her booking is created and a reminder two hours before the appointment, so that
she has a record of the booking and is prompted in time to show up — reducing late cancellations
and no-shows (§5).

## Context & Business Value
Email is the only notification channel in v1 (§M+4), which explicitly covers "booking
confirmations/reminders." A service is booked by the mother or `reception_admin` as an appointment
(future slot) or a walk-in (§5). A confirmation gives the mother a durable record of *when/who/where*;
a timed reminder reduces no-shows — which matter because §5 charges "a flat fee" on late
cancellation/no-show. This is the *delivery* counterpart of a trigger owned by `scheduling`: this
story consumes scheduling's booking events and a scheduled reminder, and records each send in
`NOTIFICATIONS` (§M). Nothing depends on it synchronously — `notifications` is a leaf service.

## Acceptance Criteria

### AC-1: Booking created triggers a confirmation email
**Given** scheduling has created a booking and published `scheduling.booking.created`
**When** the notification system consumes that event
**Then** it renders a confirmation email (service, provider, room, date/time window) and submits it for delivery to the mother;
**And** a `NOTIFICATIONS` row is created (`kind = booking_confirmation`, `mother_id`, `to_email`, `status`, `sent_at`);
**And** a reminder is scheduled to fire **2 hours before** the appointment start (see AC-2).

### AC-2: Reminder is sent two hours before the appointment
**Given** a confirmed appointment with a known start time and a scheduled reminder
**When** the clock reaches 2 hours before the appointment start
**Then** a reminder email is sent to the mother;
**And** a separate `NOTIFICATIONS` row is created (`kind = booking_reminder`, `status`, `sent_at`).

### AC-3: Successful sends are recorded; failures are not silently dropped
**Given** either email is submitted to the provider
**When** the provider accepts it
**Then** the corresponding `NOTIFICATIONS` row is marked `status = sent` with `sent_at`;
**And** an `AUDIT_LOG` entry is written for the send (actor = system, `entity = NOTIFICATIONS`, §M+2).
**When** the provider rejects/errors instead
**Then** the row is marked `status = failed` and surfaced for retry/operator visibility.

### AC-4: Cancelled/changed bookings do not get a stale reminder
**Given** a scheduled reminder exists for an appointment
**When** that booking transitions to `cancelled` or `no_show`, or its time window changes (§5 booking lifecycle `booked → in_progress → done`, with `cancelled`/`no_show` terminal exits)
**Then** the pending reminder for the old time is **not** sent (or is rescheduled to the new time); a reminder is never sent for a cancelled booking.

### AC-5: Walk-ins get a confirmation but typically no future reminder
**Given** a **walk-in** booking (created already at/near `in_progress`, §5) whose start is now or already past
**When** the booking-created event is consumed
**Then** a confirmation may be sent, but **no 2-hour-before reminder is scheduled** when the appointment start is less than 2 hours away (or already started) — there is no future window to remind for.

### AC-6: Idempotent, de-duplicated sends
**Given** a booking event is delivered more than once (at-least-once delivery)
**When** a `booking_confirmation` (or `booking_reminder`) for that booking has already been sent
**Then** no duplicate email is sent; the redundant trigger is a no-op against the existing `NOTIFICATIONS` row.

## Edge Cases & Negative Scenarios

### EDGE-1: Provider timeout / transient outage
A confirmation or reminder send times out → treated as `status = failed`, eligible for retry; a
later successful retry transitions the existing row `queued → sent` rather than inserting a duplicate.

### EDGE-2: Booking moved earlier, inside the 2-hour window
The appointment is rescheduled so its new start is now under 2 hours away. The reminder either fires
immediately (best effort) or is skipped — never fired for the *old* (now-wrong) time.

### EDGE-3: Reminder due during a provider outage
The reminder's 2-hour mark passes while the provider is down. The reminder is recorded `failed` and
retried; if it can no longer be useful (appointment already started), it is not force-sent late.

### EDGE-4: Duplicate event delivery (at-least-once)
The same `scheduling.booking.created` arrives twice. Per AC-6 exactly one confirmation and one
scheduled reminder result; concurrent duplicate processing must not double-insert `sent` rows.

### EDGE-5: Hard bounce / invalid recipient
Provider reports the address undeliverable. Recorded `status = failed` with bounce reason; not
retried indefinitely.

## Out of Scope

- **OOS-1: Booking creation, the no-double-book rule, and the booking lifecycle** — owned by `scheduling` (§5, §M+3.1); `BOOKINGS` is scheduling's table. This story only reacts to scheduling's events.
- **OOS-2: Cancellation/no-show flat-fee charging** — owned by scheduling/billing (§5); this story only suppresses the reminder, it does not charge fees.
- **OOS-3: Choosing the email provider and the reminder scheduler mechanism** — undecided (§M+4); resolved in `/sdlc-stack` (Q-1, Q-2).
- **OOS-4: SMS / in-app / push reminders** — not in v1; email only (§M+4).

## Flat Screens

This is an event-driven backend story (`side: system`); there is **no interactive UI**. The only
human-visible surfaces are the two rendered emails, plus an internal send-status indicator.

| Screen | Purpose |
|---|---|
| Booking confirmation email (rendered) | The transactional email body: service/provider/room/date-time of the booking |
| Booking reminder email (rendered) | The transactional reminder body sent 2 hours before the appointment |
| Send-status indicator (internal) | The `NOTIFICATIONS` rows' status (`queued`/`sent`/`failed`) for support visibility — not a mother-facing screen |

## Decisions log

### D-1: Confirmation on create + reminder 2 hours before
**Chosen: Send a confirmation when the booking is created, and a reminder exactly 2 hours before the appointment start.**

Rationale (per locked decision): "on booking confirmed, send a confirmation email; ALSO send a
REMINDER 2 HOURS BEFORE the appointment. Consumes scheduling events
(`scheduling.booking.created`, plus a scheduled reminder). Record `NOTIFICATIONS` rows."

### D-2: Delivery owned here; booking lifecycle owned by scheduling
**Chosen: This story owns rendering/delivery/send-logging; scheduling owns the booking and its lifecycle.**

Rationale (per epic): email delivery is concentrated in the `notifications` leaf service; each
notification story is the delivery counterpart of a trigger owned elsewhere — here `scheduling`.

## Open Questions for Product

- **Q-1: Transactional email provider (§M+4).** Undecided; chosen in `/sdlc-stack`. Templating,
  from-address, and bounce handling depend on it.
- **Q-2: Reminder scheduling mechanism.** How the 2-hour-before reminder is scheduled and how it is
  cancelled/rescheduled when a booking changes (delayed job vs. periodic sweep) — deferred to
  tech/stack.
- **Q-3: Reminder behaviour for walk-ins and same-day bookings.** AC-5 proposes "no future
  reminder when start is <2h away" — product to confirm.
